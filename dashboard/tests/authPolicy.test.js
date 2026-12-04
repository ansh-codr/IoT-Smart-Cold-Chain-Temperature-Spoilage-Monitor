import { describe, expect, it, vi } from 'vitest';
import { authenticateUser, requireAdmin } from '../../api/_lib/authPolicy.js';

describe('authentication policy', () => {
  it('rejects missing credentials in production even with bypass configured', async () => {
    await expect(authenticateUser({ headers: {} }, vi.fn(), { NODE_ENV: 'production', ALLOW_DEV_AUTH_BYPASS: 'true' })).rejects.toMatchObject({ status: 401 });
  });
  it('rejects invalid credentials instead of falling back to admin', async () => {
    await expect(authenticateUser({ headers: { authorization: 'Bearer bad' } }, vi.fn().mockRejectedValue(new Error()), { NODE_ENV: 'development', ALLOW_DEV_AUTH_BYPASS: 'true' })).rejects.toMatchObject({ status: 401 });
  });
  it('defaults verified users to user and requires an explicit admin claim', async () => {
    const user = await authenticateUser({ headers: { authorization: 'Bearer valid' } }, vi.fn().mockResolvedValue({ uid: 'u' }), {});
    expect(user.system_role).toBe('user');
    expect(() => requireAdmin(user)).toThrowError(expect.objectContaining({ status: 403 }));
  });
});
