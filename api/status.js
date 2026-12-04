import { db, now } from './_firebase.js';
import { computeSpoilageRiskIndex } from './_lib/decayModel.js';
import { getProfileById } from './_lib/profiles.js';
import { verifyRequestUser } from './_lib/auth.js';

export default async function handler(req, res) {
  try { await verifyRequestUser(req); } catch { return res.status(401).json({ error: { code: 'UNAUTHORIZED' } }); }
  if (req.method !== 'GET') return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
  const deviceId = req.query.device_id;
  if (!deviceId) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'device_id is required' } });

  const doc = await db.collection('devices').doc(deviceId).get();
  if (!doc.exists) return res.status(404).json({ error: { code: 'NOT_FOUND', message: `Device '${deviceId}' not found` } });

  const data = doc.data();
  const profile = data.product_profile || (await getProfileById(db, data.profile_id || 'dairy'));
  const latestReading = data.latest_reading || null;
  const shelfLife = data.shelf_life || null;
  const spoilageRisk = data.spoilage_risk || (profile && latestReading ? computeSpoilageRiskIndex(latestReading, profile, shelfLife) : null);

  const lastSeen = Math.max(Number(data.last_received_at || 0), Number(data.last_ts || 0));

  return res.json({
    device_id: deviceId,
    online: lastSeen > 0 && now() - lastSeen <= 30,
    last_seen_ts: lastSeen,
    latest_reading: latestReading,
    shelf_life: shelfLife,
    spoilage_risk: spoilageRisk,
    active_alert: data.active_alert || null,
    product_profile: profile,
    buffered_recovered_count: data.buffered_recovered_count || 0,
  });
}
