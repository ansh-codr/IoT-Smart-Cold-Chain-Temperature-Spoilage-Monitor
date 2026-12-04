import { describe, it, expect, vi } from 'vitest';
vi.mock('../../api/_firebase.js', () => ({
  adminAuth: { verifyIdToken: vi.fn(async token => {
    if (token === 'valid-user') return { uid: 'user' };
    if (token === 'valid-admin') return { uid: 'admin', role: 'admin' };
    throw new Error('invalid');
  }) },
  db: {}, firebaseInitError: null,
}));
import handler from '../../api/router.js';

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}
const paths = ['/api/alerts','/api/profiles','/api/overview','/api/inventory','/api/warehouses','/api/shipments','/api/replacements','/api/report','/api/auth/me','/api/admin/overview','/api/admin/users','/api/devices/node-03/profile','/api/devices/node-03/buzzer','/api/replacements/id/allocate','/api/health','/api/ping'];
describe('router rejects unauthenticated requests', () => {
  it.each(paths)('%s rejects missing and invalid tokens', async url => {
    for (const authorization of ['', 'Bearer bad']) {
      const res = response();
      await handler({ url, method: 'GET', headers: { authorization }, query: {} }, res);
      expect(res.statusCode).toBe(401);
    }
  });
  it.each(['/api/admin/overview','/api/admin/users'])('%s rejects non-admin users', async url => {
    const res = response();
    await handler({ url, method: 'GET', headers: { authorization: 'Bearer valid-user' }, query: {} }, res);
    expect(res.statusCode).toBe(403);
  });
  it('allows a verified user to access ping', async () => {
    const res = response();
    await handler({ url: '/api/ping', method: 'GET', headers: { authorization: 'Bearer valid-user' }, query: {} }, res);
    expect(res.statusCode).toBe(200);
  });
});
