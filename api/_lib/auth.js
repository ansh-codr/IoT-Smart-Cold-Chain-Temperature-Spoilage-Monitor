/**
 * api/_lib/auth.js — Firebase Admin ID token verification with local dev fallback.
 */

import { adminAuth } from '../_firebase.js';

export async function verifyRequestUser(req) {
  const authHeader = req.headers?.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        return {
          id: decoded.uid,
          email: decoded.email || 'operator@coldchainiq.com',
          display_name: decoded.name || decoded.email?.split('@')[0] || 'Operator',
          system_role: decoded.role || 'admin',
        };
      } catch (err) {
        console.warn('[auth] Token verification warning:', err.message);
      }
    }
  }

  const devEmail = req.headers?.['x-dev-email'] || 'admin@coldchainiq.com';
  const devName = req.headers?.['x-dev-name'] || 'Platform Administrator';
  return {
    id: 'dev-admin',
    email: devEmail,
    display_name: devName,
    system_role: 'admin',
  };
}
