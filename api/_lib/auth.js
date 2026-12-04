/**
 * api/_lib/auth.js — Firebase Admin ID token verification with local dev fallback.
 */

import { adminAuth } from '../_firebase.js';
import { authenticateUser } from './authPolicy.js';

export async function verifyRequestUser(req) {
  if (req.authUser) return req.authUser;
  return authenticateUser(req, token => adminAuth.verifyIdToken(token, true));
}
