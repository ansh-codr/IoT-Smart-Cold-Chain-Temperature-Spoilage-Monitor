import { db, now } from './_firebase.js';

export default async function handler(req, res) {
  const deviceId = req.query.device_id;
  if (!deviceId) return res.status(422).json({ error: { code: 'VALIDATION_ERROR' } });
  const doc = await db.collection('devices').doc(deviceId).get();
  if (!doc.exists) return res.status(404).json({ error: { code: 'NOT_FOUND' } });
  const data = doc.data();
  return res.json({ device_id: deviceId, online: now() - (data.last_ts || 0) <= 30, last_seen_ts: data.last_ts || 0, latest_reading: data.latest_reading || null, shelf_life: data.shelf_life || null, active_alert: data.active_alert || null, product_profile: data.product_profile || null, buffered_recovered_count: data.buffered_recovered_count || 0 });
}
