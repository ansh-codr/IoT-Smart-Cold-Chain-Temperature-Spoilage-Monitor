import { db } from '../_firebase.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
  const deviceId = req.query.device_id;
  if (!deviceId) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'device_id is required' } });

  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit || '50', 10)));
  const snap = await db.collection('devices').doc(deviceId).collection('alerts')
    .orderBy('started_at', 'desc')
    .limit(limit)
    .get();

  const alerts = snap.docs.map(doc => {
    const a = doc.data();
    const duration_s = a.ended_at != null && a.started_at != null
      ? Math.max(0, Number(a.ended_at) - Number(a.started_at))
      : null;
    return {
      id: doc.id,
      ...a,
      duration_s,
      peak_value: a.peak_value != null ? Number(a.peak_value) : null,
    };
  });

  return res.json({
    device_id: deviceId,
    count: alerts.length,
    alerts,
  });
}
