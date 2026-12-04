import { db, now } from '../_firebase.js';
import { ensureProfilesSeeded } from '../_lib/profiles.js';
import { verifyRequestUser } from '../_lib/auth.js';

export default async function handler(req, res) {
  const user = await verifyRequestUser(req);

  if (req.method === 'GET') {
    const { status } = req.query;
    const [repSnap, profiles] = await Promise.all([
      db.collection('replacement_requests').orderBy('created_at', 'desc').get(),
      ensureProfilesSeeded(db),
    ]);
    const profileMap = new Map(profiles.map(p => [String(p.id), p]));

    let requests = repSnap.docs.map(doc => {
      const r = doc.data();
      const prof = profileMap.get(String(r.profile_id));
      return {
        id: doc.id,
        ...r,
        product_name: prof?.name || r.profile_id,
        t_min_c: prof?.t_min_c ?? null,
        t_max_c: prof?.t_max_c ?? null,
        allocations: r.allocations || [],
      };
    });

    if (status) requests = requests.filter(r => r.status === status);
    return res.json({ requests });
  }

  if (req.method === 'POST') {
    const { shipment_id, profile_id, required_quantity, unit, destination, required_by_ts, priority, reason } = req.body || {};
    if (!profile_id || !required_quantity || !destination || !required_by_ts || !reason) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Missing required replacement request fields' } });
    }

    const currentTime = now();
    const requestCode = `REP-${Date.now().toString().slice(-6)}`;
    const ref = db.collection('replacement_requests').doc();

    await ref.set({
      request_code: requestCode,
      shipment_id: shipment_id || null,
      profile_id: String(profile_id),
      required_quantity: Number(required_quantity),
      unit: unit || 'units',
      destination,
      required_by_ts: Number(required_by_ts),
      priority: priority || 'normal',
      reason,
      status: 'pending_approval',
      requested_by_user_id: user.id,
      requester_name: user.display_name,
      allocations: [],
      created_at: currentTime,
      updated_at: currentTime,
    });

    return res.status(201).json({ success: true, request_id: ref.id, request_code: requestCode });
  }

  return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
}
