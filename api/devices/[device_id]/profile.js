import { db, now } from '../../_firebase.js';
import { recomputeFromReadings, computeRemaining, computeSpoilageRiskIndex } from '../../_lib/decayModel.js';
import { getProfileById } from '../../_lib/profiles.js';

export default async function handler(req, res) {
  if (req.method !== 'PUT') return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
  const { device_id } = req.query;
  const { profile_id } = req.body || {};

  if (!device_id || !profile_id) {
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'device_id and profile_id are required' } });
  }

  const deviceRef = db.collection('devices').doc(device_id);
  const deviceSnap = await deviceRef.get();
  if (!deviceSnap.exists) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: `Device '${device_id}' not found` } });
  }

  const profile = await getProfileById(db, profile_id);
  const readingsSnap = await deviceRef.collection('readings').orderBy('ts', 'asc').get();
  const readings = readingsSnap.docs.map(d => d.data());

  let newState = { consumed_life_hours: 0, last_ts: 0, last_rate_factor: 1.0 };
  if (readings.length > 0) {
    newState = recomputeFromReadings(readings, profile, { sortFirst: false });
  }

  const rem = computeRemaining(newState.consumed_life_hours, profile);
  const shelfLife = {
    remaining_life_hours: rem.remaining_life_hours,
    remaining_life_percent: rem.remaining_life_percent,
    rate_factor: Number(newState.last_rate_factor),
    consumed_life_hours: Number(newState.consumed_life_hours),
  };
  const latestReading = readings[readings.length - 1] || deviceSnap.data().latest_reading || null;
  const spoilageRisk = latestReading ? computeSpoilageRiskIndex(latestReading, profile, shelfLife) : null;

  await deviceRef.set(
    {
      profile_id: profile.id,
      product_profile: profile,
      consumed_life_hours: newState.consumed_life_hours,
      last_ts: newState.last_ts,
      last_rate_factor: newState.last_rate_factor,
      shelf_life: shelfLife,
      spoilage_risk: spoilageRisk,
      updated_at: now(),
    },
    { merge: true },
  );

  return res.json({
    device_id,
    profile_id: profile.id,
    message: 'Profile updated successfully',
  });
}
