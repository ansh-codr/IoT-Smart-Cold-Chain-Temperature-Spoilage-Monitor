import { db } from '../_firebase.js';
import { ensureWarehousesSeeded } from '../_lib/profiles.js';
import { verifyRequestUser } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
  await verifyRequestUser(req);

  const [warehouses, invSnap] = await Promise.all([
    ensureWarehousesSeeded(db),
    db.collection('inventory_items').get(),
  ]);

  const enriched = warehouses.map(w => {
    const items = invSnap.docs.filter(d => String(d.data().warehouse_id) === String(w.id));
    const totalStock = items.reduce((acc, d) => acc + Number(d.data().quantity || 0), 0);
    return {
      ...w,
      total_batches: items.length,
      total_stock: totalStock,
    };
  });

  return res.json({ warehouses: enriched });
}
