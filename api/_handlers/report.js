import { db, now } from '../_firebase.js';
import { getProfileById } from '../_lib/profiles.js';
import { generateReadingsCsv } from '../_lib/telegram.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });

  const { device_id, from, to, format } = req.query;
  if (!device_id) {
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'device_id is required' } });
  }

  const deviceDoc = await db.collection('devices').doc(String(device_id)).get();
  if (!deviceDoc.exists) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: `Device '${device_id}' not found` } });
  }

  const deviceData = deviceDoc.data();
  const profile = deviceData.product_profile || (await getProfileById(db, deviceData.profile_id || 'dairy'));
  const fromTs = from != null ? Number(from) : 0;
  const toTs = to != null ? Number(to) : now();

  const snap = await db.collection('devices').doc(String(device_id)).collection('readings')
    .where('ts', '>=', fromTs)
    .where('ts', '<=', toTs)
    .orderBy('ts', 'desc')
    .limit(1000)
    .get();

  const readings = snap.docs.map(d => d.data()).reverse();

  if (format === 'csv') {
    const csvData = generateReadingsCsv(readings);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${device_id}_compliance_audit_${Date.now()}.csv"`);
    return res.status(200).send(csvData);
  }

  return res.json({
    device_id,
    profile,
    from: fromTs,
    to: toTs,
    record_count: readings.length,
    readings,
  });
}
