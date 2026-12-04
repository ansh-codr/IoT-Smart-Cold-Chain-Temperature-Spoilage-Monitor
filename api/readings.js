import { db, now } from './_firebase.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
  const batch = Array.isArray(req.body) ? req.body : [req.body];
  if (!batch.length || batch.length > 200) return res.status(422).json({ error: { code: 'VALIDATION_ERROR' } });
  const deviceId = batch[0]?.device_id;
  if (!deviceId || batch.some(r => r.device_id !== deviceId || !Number.isInteger(r.ts) || !Number.isFinite(r.temp_c))) {
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR' } });
  }
  const deviceRef = db.collection('devices').doc(deviceId);
  let accepted = 0;
  await db.runTransaction(async tx => {
    const device = await tx.get(deviceRef);
    if (!device.exists) tx.set(deviceRef, { device_id: deviceId, profile_id: 'dairy', created_at: now() });
    for (const reading of batch) {
      const ref = deviceRef.collection('readings').doc(String(reading.seq));
      if (!(await tx.get(ref)).exists) { tx.set(ref, { ...reading, received_at: now() }); accepted += 1; }
    }
    if (accepted) tx.set(deviceRef, { last_ts: batch.at(-1).ts, latest_reading: batch.at(-1), updated_at: now() }, { merge: true });
  });
  return res.status(accepted ? 201 : 200).json({ accepted, duplicates: batch.length - accepted });
}
