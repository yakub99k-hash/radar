'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createApp } = require('../src/app');
const { AppError } = require('../src/errors');

const KEY_HEADERS = { 'x-provider': 'hunter', 'x-api-key': 'user-key-9' };
const AUTH_HEADERS = { ...KEY_HEADERS, authorization: 'Bearer test-token' };

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(done))
      });
    });
  });
}

function makeConfig({ requireAuth = true, firestoreConfigured = true } = {}) {
  return {
    trustProxy: true,
    cors: { allowedOrigins: ['https://radar.yaqubu.com'] },
    apollo: { apiKey: 'a' },
    auth: { requireAuth },
    firestore: { serviceAccount: firestoreConfigured ? { type: 'service_account', project_id: 'test' } : '' }
  };
}

function makeFirestore(overrides = {}) {
  const methods = {
    configured: true,
    listBrands: async () => [],
    getBrand: async () => null,
    createBrand: async (input) => ({ id: 'brand-1', ...input }),
    updateBrand: async (input) => ({ id: 'brand-1', ...input }),
    deleteBrand: async () => true,
    listCreators: async () => [],
    getCreator: async () => null,
    createCreator: async (input) => ({ id: 'creator-1', ...input }),
    updateCreator: async (input) => ({ id: 'creator-1', ...input }),
    deleteCreator: async () => true,
    ...overrides
  };
  return methods;
}

test('GET /api/brands requires authentication', async () => {
  const firestore = makeFirestore({ configured: true });
  const server = await listen(createApp({
    config: makeConfig({ requireAuth: true }),
    pipeline: { findContact: async () => ({}) },
    authMiddleware: (req, res, next) => {
      throw new AppError('Unauthenticated', { status: 401, code: 'UNAUTHENTICATED' });
    },
    firestore
  }));
  try {
    const res = await fetch(`${server.url}/api/brands`, { headers: KEY_HEADERS });
    assert.equal(res.status, 401);
  } finally { await server.close(); }
});

test('GET /api/brands returns 503 when Firestore is not configured', async () => {
  const firestore = makeFirestore({ configured: false });
  const server = await listen(createApp({
    config: makeConfig({ requireAuth: true }),
    pipeline: { findContact: async () => ({}) },
    authMiddleware: (req, res, next) => { req.user = { uid: 'uid-1' }; next(); },
    firestore
  }));
  try {
    const res = await fetch(`${server.url}/api/brands`, { headers: AUTH_HEADERS });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.code, 'FIRESTORE_NOT_CONFIGURED');
  } finally { await server.close(); }
});

test('GET /api/brands lists brands for the authenticated user', async () => {
  const brands = [
    { id: 'b1', userId: 'uid-1', brandName: 'Brand One', tier: 'prospect', status: 'pending' },
    { id: 'b2', userId: 'uid-1', brandName: 'Brand Two', tier: 'client', status: 'active' }
  ];
  const firestore = makeFirestore({ listBrands: async (uid) => brands.filter(b => b.userId === uid) });
  const server = await listen(createApp({
    config: makeConfig({ requireAuth: true }),
    pipeline: { findContact: async () => ({}) },
    authMiddleware: (req, res, next) => { req.user = { uid: 'uid-1' }; next(); },
    firestore
  }));
  try {
    const res = await fetch(`${server.url}/api/brands`, { headers: AUTH_HEADERS });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.items.length, 2);
    assert.equal(body.items[0].brandName, 'Brand One');
  } finally { await server.close(); }
});

test('POST /api/brands creates a brand for the authenticated user', async () => {
  const created = { id: 'b-new', userId: 'uid-1', brandName: 'New Brand', tier: 'prospect', status: 'pending' };
  const firestore = makeFirestore({ createBrand: async (uid, input) => ({ ...created, ...input }) });
  const server = await listen(createApp({
    config: makeConfig({ requireAuth: true }),
    pipeline: { findContact: async () => ({}) },
    authMiddleware: (req, res, next) => { req.user = { uid: 'uid-1' }; next(); },
    firestore
  }));
  try {
    const res = await fetch(`${server.url}/api/brands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...AUTH_HEADERS },
      body: JSON.stringify({ brandName: 'New Brand', domain: 'newbrand.com', tier: 'prospect' })
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.brandName, 'New Brand');
  } finally { await server.close(); }
});

test('GET /api/brands/:id returns 404 when not found', async () => {
  const firestore = makeFirestore({ getBrand: async () => null });
  const server = await listen(createApp({
    config: makeConfig({ requireAuth: true }),
    pipeline: { findContact: async () => ({}) },
    authMiddleware: (req, res, next) => { req.user = { uid: 'uid-1' }; next(); },
    firestore
  }));
  try {
    const res = await fetch(`${server.url}/api/brands/missing`, { headers: AUTH_HEADERS });
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.code, 'BRAND_NOT_FOUND');
  } finally { await server.close(); }
});

test('DELETE /api/brands/:id returns 204 on success', async () => {
  const firestore = makeFirestore({ deleteBrand: async () => true });
  const server = await listen(createApp({
    config: makeConfig({ requireAuth: true }),
    pipeline: { findContact: async () => ({}) },
    authMiddleware: (req, res, next) => { req.user = { uid: 'uid-1' }; next(); },
    firestore
  }));
  try {
    const res = await fetch(`${server.url}/api/brands/b1`, { method: 'DELETE', headers: AUTH_HEADERS });
    assert.equal(res.status, 204);
  } finally { await server.close(); }
});

test('GET /api/creators lists creators for the authenticated user', async () => {
  const creators = [
    { id: 'c1', userId: 'uid-1', name: 'Creator One', status: 'prospect' },
    { id: 'c2', userId: 'uid-1', name: 'Creator Two', status: 'approved' }
  ];
  const firestore = makeFirestore({ listCreators: async (uid) => creators.filter(c => c.userId === uid) });
  const server = await listen(createApp({
    config: makeConfig({ requireAuth: true }),
    pipeline: { findContact: async () => ({}) },
    authMiddleware: (req, res, next) => { req.user = { uid: 'uid-1' }; next(); },
    firestore
  }));
  try {
    const res = await fetch(`${server.url}/api/creators`, { headers: AUTH_HEADERS });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.items.length, 2);
    assert.equal(body.items[1].status, 'approved');
  } finally { await server.close(); }
});

test('POST /api/creators creates a creator for the authenticated user', async () => {
  const firestore = makeFirestore({ createCreator: async (uid, input) => ({ id: 'c-new', ...input }) });
  const server = await listen(createApp({
    config: makeConfig({ requireAuth: true }),
    pipeline: { findContact: async () => ({}) },
    authMiddleware: (req, res, next) => { req.user = { uid: 'uid-1' }; next(); },
    firestore
  }));
  try {
    const res = await fetch(`${server.url}/api/creators`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...AUTH_HEADERS },
      body: JSON.stringify({ name: 'New Creator', handle: '@new', niche: 'Beauty', status: 'prospect' })
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.name, 'New Creator');
  } finally { await server.close(); }
});

test('GET /api/creators/:id returns 404 when not found', async () => {
  const firestore = makeFirestore({ getCreator: async () => null });
  const server = await listen(createApp({
    config: makeConfig({ requireAuth: true }),
    pipeline: { findContact: async () => ({}) },
    authMiddleware: (req, res, next) => { req.user = { uid: 'uid-1' }; next(); },
    firestore
  }));
  try {
    const res = await fetch(`${server.url}/api/creators/missing`, { headers: AUTH_HEADERS });
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.code, 'CREATOR_NOT_FOUND');
  } finally { await server.close(); }
});

test('Health endpoint reports firestore configuration status', async () => {
  const firestore = makeFirestore({ configured: true });
  const server = await listen(createApp({
    config: makeConfig({ requireAuth: false }),
    pipeline: { findContact: async () => ({}) },
    authMiddleware: (req, res, next) => { req.user = null; next(); },
    firestore
  }));
  try {
    const res = await fetch(`${server.url}/healthz`);
    const body = await res.json();
    assert.equal(body.firestore, true);
  } finally { await server.close(); }
});