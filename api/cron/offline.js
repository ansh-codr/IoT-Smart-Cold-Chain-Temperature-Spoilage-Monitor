import { db, now } from '../_firebase.js';
import { notifyAlert } from '../_lib/telegram.js';

const OFFLINE_ALERT_S = parseInt(process.env.OFFLINE_ALERT_S ?? '120', 10);

export async function runOfflineCheck(firestore, currentTime = now()) {
  const cutoff = currentTime - OFFLINE_ALERT_S;
  const staleSnap = await firestore.collection('devices').where('last_ts', '<', cutoff).get();
  let alerted = 0;

  for (const doc of staleSnap.docs) {
    const data = doc.data();
    const deviceId = data.device_id || doc.id;
    const lastTs = Number(data.last_ts || 0);
    if (!lastTs) continue;

    const existingOpen = await doc.ref.collection('alerts')
      .where('type', '==', 'DEVICE_OFFLINE')
      .where('ended_at', '==', null)
      .limit(1)
      .get();

    if (existingOpen.empty) {
      const startedAt = lastTs + OFFLINE_ALERT_S;
      const alertData = {
        device_id: deviceId,
        type: 'DEVICE_OFFLINE',
        severity: 'critical',
        started_at: startedAt,
        ended_at: null,
        peak_value: currentTime - lastTs,
        message: `Node ${deviceId} offline for more than ${OFFLINE_ALERT_S}s`,
      };
      const alertRef = await doc.ref.collection('alerts').add(alertData);
      await doc.ref.set({ active_alert: { id: alertRef.id, ...alertData }, updated_at: currentTime }, { merge: true });
      await notifyAlert(deviceId, { ...alertData, alert_id: alertRef.id, action: 'opened' });
      alerted++;
    }
  }

  return { checked: staleSnap.size, alerted };
}

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED' } });
  }
  const result = await runOfflineCheck(db);
  return res.json(result);
}
