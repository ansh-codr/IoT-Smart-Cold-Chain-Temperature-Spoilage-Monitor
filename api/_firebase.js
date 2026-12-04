import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

function normalizePrivateKey(raw) {
  if (!raw) return undefined;
  let key = String(raw).trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1);
  }
  key = key.replace(/\\n/g, '\n');
  // If user pasted with spaces instead of newlines inside PEM header/footer, reconstruct lines
  if (!key.includes('\n') && key.includes('-----BEGIN PRIVATE KEY-----')) {
    key = key
      .replace('-----BEGIN PRIVATE KEY-----', '-----BEGIN PRIVATE KEY-----\n')
      .replace('-----END PRIVATE KEY-----', '\n-----END PRIVATE KEY-----\n')
      .replace(/ +/g, '\n');
  }
  return key;
}

export let firebaseInitError = null;
let dbInstance = null;
let authInstance = null;

try {
  const existing = getApps();
  let app;
  if (existing.length > 0) {
    app = existing[0];
  } else {
    const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
    const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);

    if (projectId && clientEmail && privateKey) {
      app = initializeApp({
        credential: cert({ projectId, clientEmail, privateKey }),
      });
    } else {
      app = initializeApp({ projectId: projectId || 'coldchain-iq-test' });
    }
  }
  dbInstance = getFirestore(app);
  authInstance = getAuth(app);
} catch (err) {
  firebaseInitError = err;
  console.error('[firebase] Init error:', err);
}

export const db = dbInstance;
export const adminAuth = authInstance;
export const now = () => Math.floor(Date.now() / 1000);
