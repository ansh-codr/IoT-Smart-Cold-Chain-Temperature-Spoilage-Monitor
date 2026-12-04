import { db } from '../_firebase.js';
import { verifyRequestUser } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
  await verifyRequestUser(req);

  const [devSnap, shipSnap] = await Promise.all([
    db.collection('devices').get(),
    db.collection('shipments').get(),
  ]);

  return res.json({
    platform: {
      total_organizations: 1,
      total_users: 1,
      total_devices: devSnap.size,
      total_shipments: shipSnap.size,
      recent_audit_logs: [],
    },
  });
}
