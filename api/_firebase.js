import admin from 'firebase-admin';

const credentials = {
  projectId: process.env.FIREBASE_PROJECT_ID,
  clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
  privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
};

export const db = admin.apps.length
  ? admin.firestore()
  : admin.initializeApp({ credential: admin.credential.cert(credentials) }).firestore();

export const now = () => Math.floor(Date.now() / 1000);
