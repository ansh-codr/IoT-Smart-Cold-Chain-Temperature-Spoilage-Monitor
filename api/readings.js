import { db, now } from './_firebase.js';
import { applyReading, computeRemaining, computeSpoilageRiskIndex } from './_lib/decayModel.js';
import { getProfileById } from './_lib/profiles.js';
import { evaluateDeviceAlerts } from './_lib/alerts.js';
import { verifyDeviceKey } from './_lib/deviceAuth.js';
import { verifyRequestUser } from './_lib/auth.js';

export function validateReadingsBatch(body) {
  const batch = Array.isArray(body) ? body : [body];
  if (!batch.length || batch.length > 200) {
    return { valid: false, error: 'Batch must contain 1 to 200 readings' };
  }
  const deviceId = batch[0]?.device_id;
  if (!deviceId || typeof deviceId !== 'string') {
    return { valid: false, error: 'device_id is required' };
  }
  for (const r of batch) {
    if (
      !r ||
      r.device_id !== deviceId ||
      !Number.isInteger(r.ts) ||
      !Number.isFinite(Number(r.temp_c)) ||
      !Number.isInteger(r.seq)
    ) {
      return { valid: false, error: 'Each reading must have matching device_id, integer ts, integer seq, and finite temp_c' };
    }
  }
  return { valid: true, deviceId, batch };
}

export async function ingestReadings(firestore, batch, deviceId, currentTime = now()) {
  const deviceRef = firestore.collection('devices').doc(deviceId);
  const sortedBatch = [...batch].sort((a, b) => a.ts - b.ts || a.seq - b.seq);

  let accepted = 0;
  let latestReading = null;
  let shelfLife = null;
  let spoilageRisk = null;
  let profile = null;
  let buzzerActive = false;
  const acceptedReadings = [];

  await firestore.runTransaction(async (tx) => {
    const deviceSnap = await tx.get(deviceRef);
    const deviceData = deviceSnap.exists ? deviceSnap.data() : null;

    const profileId = deviceData?.profile_id || 'dairy';
    profile = deviceData?.product_profile || (await getProfileById(firestore, profileId));

    // Read all seq docs first (Firestore transactions require all reads before writes)
    const seqChecks = [];
    for (const reading of sortedBatch) {
      const ref = deviceRef.collection('readings').doc(String(reading.seq));
      const snap = await tx.get(ref);
      seqChecks.push({ reading, ref, exists: snap.exists });
    }

    if (!deviceSnap.exists) {
      tx.set(deviceRef, {
        device_id: deviceId,
        name: deviceId,
        profile_id: profile.id || 'dairy',
        product_profile: profile,
        consumed_life_hours: 0,
        last_ts: 0,
        last_rate_factor: 1.0,
        buffered_recovered_count: 0,
        created_at: currentTime,
      });
    }

    let state = {
      consumed_life_hours: Number(deviceData?.consumed_life_hours ?? 0),
      last_ts: Number(deviceData?.last_ts ?? 0),
      last_rate_factor: Number(deviceData?.last_rate_factor ?? 1.0),
    };
    let bufferedCount = Number(deviceData?.buffered_recovered_count ?? 0);

    for (const item of seqChecks) {
      if (!item.exists) {
        const cleanReading = {
          device_id: deviceId,
          seq: Number(item.reading.seq),
          ts: Number(item.reading.ts),
          temp_c: Number(item.reading.temp_c),
          ds18b20_temp_c: item.reading.ds18b20_temp_c != null ? Number(item.reading.ds18b20_temp_c) : null,
          dht22_temp_c: item.reading.dht22_temp_c != null ? Number(item.reading.dht22_temp_c) : null,
          humidity: item.reading.humidity != null ? Number(item.reading.humidity) : null,
          voc_raw: item.reading.voc_raw != null ? Number(item.reading.voc_raw) : 0,
          buffered: Boolean(item.reading.buffered),
          received_at: currentTime,
        };
        tx.set(item.ref, cleanReading);
        accepted += 1;
        acceptedReadings.push(cleanReading);
        if (cleanReading.buffered) bufferedCount += 1;

        state = applyReading(state, cleanReading, profile);
        latestReading = cleanReading;
      }
    }

    const buzzer = deviceData?.buzzer;
    buzzerActive = Boolean(buzzer?.active && Number(buzzer.expires_at || 0) > currentTime);

    if (accepted > 0 && latestReading) {
      const rem = computeRemaining(state.consumed_life_hours, profile);
      shelfLife = {
        remaining_life_hours: rem.remaining_life_hours,
        remaining_life_percent: rem.remaining_life_percent,
        rate_factor: Number(state.last_rate_factor),
        consumed_life_hours: Number(state.consumed_life_hours),
      };
      spoilageRisk = computeSpoilageRiskIndex(latestReading, profile, shelfLife);

      tx.set(
        deviceRef,
        {
          device_id: deviceId,
          profile_id: profile.id || profileId,
          product_profile: profile,
          last_ts: state.last_ts,
          last_received_at: currentTime,
          consumed_life_hours: state.consumed_life_hours,
          last_rate_factor: state.last_rate_factor,
          buffered_recovered_count: bufferedCount,
          latest_reading: latestReading,
          shelf_life: shelfLife,
          spoilage_risk: spoilageRisk,
          updated_at: currentTime,
        },
        { merge: true },
      );
    }
  });

  if (accepted > 0 && latestReading && profile) {
    const recentSnap = await deviceRef.collection('readings').orderBy('ts', 'desc').limit(5).get();
    const recentReadings = recentSnap.docs.map(d => d.data()).reverse();
    const activeAlert = await evaluateDeviceAlerts(firestore, deviceId, latestReading, shelfLife, profile, recentReadings);
    await deviceRef.set({ active_alert: activeAlert }, { merge: true });
  }

  return {
    accepted,
    duplicates: batch.length - accepted,
    buzzer_active: buzzerActive,
  };
}

export default async function handler(req, res) {
  if (req.method === 'POST') {
    if (!verifyDeviceKey(req)) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid device key' } });
  } else {
    try { await verifyRequestUser(req); } catch { return res.status(401).json({ error: { code: 'UNAUTHORIZED' } }); }
  }
  if (req.method === 'GET') {
    const deviceId = req.query.device_id;
    if (!deviceId) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'device_id is required' } });
    const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit || '100', 10)));
    const snap = await db.collection('devices').doc(deviceId).collection('readings')
      .orderBy('ts', 'desc')
      .limit(limit)
      .get();
    const readings = snap.docs.map(d => d.data()).reverse();
    return res.json({ device_id: deviceId, count: readings.length, readings });
  }

  if (req.method === 'POST') {
    const validation = validateReadingsBatch(req.body);
    if (!validation.valid) {
      return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: validation.error } });
    }
    const result = await ingestReadings(db, validation.batch, validation.deviceId);
    return res.status(result.accepted ? 201 : 200).json(result);
  }

  return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
}
