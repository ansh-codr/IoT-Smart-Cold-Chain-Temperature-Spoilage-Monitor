import { db, now } from '../../_firebase.js';

export default async function handler(req, res) {
  const { device_id } = req.query;
  if (!device_id) {
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'device_id is required' } });
  }

  const deviceRef = db.collection('devices').doc(device_id);
  const currentTime = now();

  if (req.method === 'GET') {
    const snap = await deviceRef.get();
    const buzzer = snap.exists ? snap.data()?.buzzer : null;
    const active = Boolean(buzzer?.active && Number(buzzer.expires_at || 0) > currentTime);
    return res.json({
      device_id,
      active,
      expiresInS: active ? Math.max(0, Number(buzzer.expires_at) - currentTime) : 0,
      triggeredBy: buzzer?.triggered_by || null,
    });
  }

  if (req.method === 'DELETE') {
    await deviceRef.set(
      {
        buzzer: { active: false, expires_at: 0, triggered_by: null, cleared_at: currentTime },
        updated_at: currentTime,
      },
      { merge: true },
    );
    return res.json({
      success: true,
      device_id,
      buzzer_active: false,
      message: 'Cabin alarm stopped immediately',
    });
  }

  if (req.method === 'POST') {
    const action = req.body?.action || 'start';
    const duration = Number(req.body?.duration_s ?? 30);
    const triggeredBy = req.body?.triggered_by || 'dashboard';

    if (action === 'stop' || duration <= 0) {
      await deviceRef.set(
        {
          buzzer: { active: false, expires_at: 0, triggered_by: null, cleared_at: currentTime },
          updated_at: currentTime,
        },
        { merge: true },
      );
      return res.json({
        success: true,
        device_id,
        buzzer_active: false,
        message: 'Cabin alarm stopped immediately',
      });
    }

    await deviceRef.set(
      {
        device_id,
        buzzer: {
          active: true,
          expires_at: currentTime + duration,
          triggered_by: triggeredBy,
          triggered_at: currentTime,
        },
        updated_at: currentTime,
      },
      { merge: true },
    );
    return res.json({
      success: true,
      device_id,
      buzzer_active: true,
      message: 'Cabin alarm command queued for delivery to ESP32 node',
    });
  }

  return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
}
