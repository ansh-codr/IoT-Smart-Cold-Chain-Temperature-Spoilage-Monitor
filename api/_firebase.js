import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

function getAppInstance() {
  const existing = getApps();
  if (existing.length > 0) {
    return existing[0];
  }
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

  if (projectId && clientEmail && privateKey) {
    return initializeApp({
      credential: cert({ projectId, clientEmail, privateKey }),
    });
  }
  return initializeApp({ projectId: projectId || 'coldchain-iq-test' });
}

const app = getAppInstance();
export const db = getFirestore(app);
export const adminAuth = getAuth(app);
export const now = () => Math.floor(Date.now() / 1000);
