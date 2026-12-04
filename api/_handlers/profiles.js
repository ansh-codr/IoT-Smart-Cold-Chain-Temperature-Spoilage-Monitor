import { db } from '../_firebase.js';
import { ensureProfilesSeeded } from '../_lib/profiles.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
  const profiles = await ensureProfilesSeeded(db);
  return res.json({ profiles });
}
