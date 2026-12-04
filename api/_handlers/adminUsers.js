import { verifyRequestUser } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
  const user = await verifyRequestUser(req);
  return res.json({
    users: [
      {
        id: user.id,
        email: user.email,
        display_name: user.display_name,
        system_role: user.system_role,
        is_active: true,
        organizations_list: 'Apex Pharma & Cold Logistics (platform_admin)',
      },
    ],
  });
}
