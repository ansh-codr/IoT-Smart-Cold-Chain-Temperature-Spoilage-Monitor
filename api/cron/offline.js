import { db, now } from '../_firebase.js';

export default async function handler(req, res) {
  if (req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).end();
  const stale = await db.collection('devices').where('last_ts', '<', now() - 120).get();
  const batch = db.batch();
  stale.docs.forEach(doc => batch.set(doc.ref, { active_alert: { type: 'DEVICE_OFFLINE', severity: 'critical', started_at: doc.data().last_ts + 120 }, updated_at: now() }, { merge: true }));
  await batch.commit();
  res.json({ checked: stale.size });
}
