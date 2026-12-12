'use strict';

const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

/**
 * Creates a Firestore service backed by Firebase Admin SDK.
 *
 * The Admin SDK uses a service account (full admin privileges). Per-user
 * isolation is enforced by this module: every query is filtered by the
 * authenticated user's uid, and every write stamps userId from the auth
 * context — never trusted from the client.
 *
 * If no service account is provided, the service is disabled and every
 * data method returns a clear "not configured" error. This keeps the
 * existing scanner/email-finder routes fully operational without Firestore.
 */
function createFirestoreService(options = {}) {
  const serviceAccount = options.serviceAccount || null;
  const logger = options.logger || { info() {}, warn() {}, error() {} };

  let db = null;
  let configured = false;

  if (serviceAccount) {
    try {
      const app =
        getApps().length === 0
          ? initializeApp({ credential: cert(serviceAccount) })
          : getApps()[0];
      db = getFirestore(app);
      configured = true;
      logger.info('firestore service initialized');
    } catch (err) {
      logger.warn('firestore service failed to initialize', {
        error: err.message,
      });
    }
  } else {
    logger.warn(
      'firestore service not configured: set FIREBASE_SERVICE_ACCOUNT to enable brand/creator persistence'
    );
  }

  function requireDb() {
    if (!configured || !db) {
      const err = new Error('Firestore is not configured on the server.');
      err.status = 503;
      err.code = 'FIRESTORE_NOT_CONFIGURED';
      throw err;
    }
  }
  // ---- brands ----

  async function listBrands(userId, { status, tier, limit = 50, offset = 0 } = {}) {
    requireDb();
    let q = db.collection('brands').where('userId', '==', userId);
    if (status) q = q.where('status', '==', status);
    if (tier) q = q.where('tier', '==', tier);
    q = q.orderBy('updatedAt', 'desc').limit(limit).offset(offset);
    const snap = await q.get();
    return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  }

  async function getBrand(userId, brandId) {
    requireDb();
    const doc = await db.collection('brands').doc(brandId).get();
    if (!doc.exists) return null;
    const data = doc.data();
    if (data.userId !== userId) return null;
    return { id: doc.id, ...data };
  }

  async function createBrand(userId, input) {
    requireDb();
    const now = new Date().toISOString();
    const doc = {
      userId,
      brandName: String(input.brandName || '').trim(),
      domain: String(input.domain || '').trim().toLowerCase(),
      niche: String(input.niche || '').trim(),
      tier: String(input.tier || 'prospect').trim(),
      status: String(input.status || 'pending').trim(),
      contacts: Array.isArray(input.contacts) ? input.contacts : [],
      communicationLog: Array.isArray(input.communicationLog)
        ? input.communicationLog
        : [],
      createdAt: now,
      updatedAt: now,
    };
    if (!doc.brandName) {
      const err = new Error('brandName is required.');
      err.status = 400;
      err.code = 'BRAND_NAME_REQUIRED';
      throw err;
    }
    const ref = await db.collection('brands').add(doc);
    const created = await ref.get();
    return { id: created.id, ...created.data() };
  }

  async function updateBrand(userId, brandId, input) {
    requireDb();
    const ref = db.collection('brands').doc(brandId);
    const doc = await ref.get();
    if (!doc.exists) return null;
    if (doc.data().userId !== userId) return null;

    const update = { updatedAt: new Date().toISOString() };
    const allowed = [
      'brandName', 'domain', 'niche', 'tier', 'status',
      'contacts', 'communicationLog',
    ];
    for (const key of allowed) {
      if (key in input) update[key] = input[key];
    }
    if (update.domain) update.domain = String(update.domain).trim().toLowerCase();

    await ref.update(update);
    const updated = await ref.get();
    return { id: updated.id, ...updated.data() };
  }

  async function deleteBrand(userId, brandId) {
    requireDb();
    const ref = db.collection('brands').doc(brandId);
    const doc = await ref.get();
    if (!doc.exists) return false;
    if (doc.data().userId !== userId) return false;
    await ref.delete();
    return true;
  }

  // ---- creators ----

  async function listCreators(userId, { status, niche, limit = 50, offset = 0 } = {}) {
    requireDb();
    let q = db.collection('creators').where('userId', '==', userId);
    if (status) q = q.where('status', '==', status);
    if (niche) q = q.where('niche', '==', niche);
    q = q.orderBy('updatedAt', 'desc').limit(limit).offset(offset);
    const snap = await q.get();
    return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  }

  async function getCreator(userId, creatorId) {
    requireDb();
    const doc = await db.collection('creators').doc(creatorId).get();
    if (!doc.exists) return null;
    const data = doc.data();
    if (data.userId !== userId) return null;
    return { id: doc.id, ...data };
  }

  async function createCreator(userId, input) {
    requireDb();
    const now = new Date().toISOString();
    const doc = {
      userId,
      name: String(input.name || '').trim(),
      handle: String(input.handle || '').trim(),
      platform: String(input.platform || 'youtube').trim(),
      niche: String(input.niche || '').trim(),
      subscriberCount: Number(input.subscriberCount || 0),
      rate: Number(input.rate || 0),
      status: String(input.status || 'prospect').trim(),
      lastScannedAt: input.lastScannedAt || null,
      createdAt: now,
      updatedAt: now,
    };
    if (!doc.name) {
      const err = new Error('name is required.');
      err.status = 400;
      err.code = 'CREATOR_NAME_REQUIRED';
      throw err;
    }
    const ref = await db.collection('creators').add(doc);
    const created = await ref.get();
    return { id: created.id, ...created.data() };
  }

  async function updateCreator(userId, creatorId, input) {
    requireDb();
    const ref = db.collection('creators').doc(creatorId);
    const doc = await ref.get();
    if (!doc.exists) return null;
    if (doc.data().userId !== userId) return null;

    const update = { updatedAt: new Date().toISOString() };
    const allowed = [
      'name', 'handle', 'platform', 'niche',
      'subscriberCount', 'rate', 'status', 'lastScannedAt',
    ];
    for (const key of allowed) {
      if (key in input) update[key] = input[key];
    }

    await ref.update(update);
    const updated = await ref.get();
    return { id: updated.id, ...updated.data() };
  }

  async function deleteCreator(userId, creatorId) {
    requireDb();
    const ref = db.collection('creators').doc(creatorId);
    const doc = await ref.get();
    if (!doc.exists) return false;
    if (doc.data().userId !== userId) return false;
    await ref.delete();
    return true;
  }

  return {
    configured,
    listBrands,
    getBrand,
    createBrand,
    updateBrand,
    deleteBrand,
    listCreators,
    getCreator,
    createCreator,
    updateCreator,
    deleteCreator,
  };
}

module.exports = { createFirestoreService };
