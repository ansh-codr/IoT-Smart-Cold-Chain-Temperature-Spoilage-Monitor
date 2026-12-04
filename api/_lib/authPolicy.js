export class AuthError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function authenticateUser(req, verifyToken, env = process.env) {
  const header = req.headers?.authorization || '';
  if (header.startsWith('Bearer ')) {
    try {
      const claims = await verifyToken(header.slice(7).trim());
      return { id: claims.uid, email: claims.email || '', display_name: claims.name || claims.email || 'Operator', system_role: claims.role === 'admin' ? 'admin' : 'user' };
    } catch {
      throw new AuthError(401, 'Invalid authentication token');
    }
  }
  if (env.NODE_ENV !== 'production' && env.ALLOW_DEV_AUTH_BYPASS === 'true') {
    return { id: 'dev-admin', email: 'admin@coldchainiq.com', display_name: 'Local administrator', system_role: 'admin' };
  }
  throw new AuthError(401, 'Authentication required');
}

export function requireAdmin(user) {
  if (user.system_role !== 'admin') throw new AuthError(403, 'Administrator access required');
}
