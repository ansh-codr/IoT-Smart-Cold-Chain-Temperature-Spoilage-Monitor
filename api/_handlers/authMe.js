import { verifyRequestUser } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
  const user = await verifyRequestUser(req);
  const org = { org_id: 1, org_name: 'Apex Pharma & Cold Logistics', role: 'platform_admin' };
  return res.json({
    user,
    organizations: [org],
    active_organization: org,
  });
}
