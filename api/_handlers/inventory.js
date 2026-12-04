import { db, now } from '../_firebase.js';
import { ensureProfilesSeeded, ensureWarehousesSeeded } from '../_lib/profiles.js';
import { verifyRequestUser } from '../_lib/auth.js';

export default async function handler(req, res) {
  const user = await verifyRequestUser(req);

  if (req.method === 'GET') {
    const { warehouse_id, status } = req.query;
    const [itemsSnap, profiles, warehouses] = await Promise.all([
      db.collection('inventory_items').get(),
      ensureProfilesSeeded(db),
      ensureWarehousesSeeded(db),
    ]);

    const profileMap = new Map(profiles.map(p => [String(p.id), p]));
    const warehouseMap = new Map(warehouses.map(w => [String(w.id), w]));

    let items = itemsSnap.docs.map(doc => {
      const item = doc.data();
      const prof = profileMap.get(String(item.profile_id));
      const wh = warehouseMap.get(String(item.warehouse_id));
      return {
        id: doc.id,
        ...item,
        product_name: prof?.name || item.profile_id,
        t_min_c: prof?.t_min_c ?? null,
        t_max_c: prof?.t_max_c ?? null,
        shelf_life_hours_at_ref: prof?.shelf_life_hours_at_ref ?? null,
        warehouse_name: wh?.name || item.warehouse_id,
        warehouse_location: wh?.location || '',
      };
    });

    if (warehouse_id) items = items.filter(i => String(i.warehouse_id) === String(warehouse_id));
    if (status) items = items.filter(i => i.status === status);
    items.sort((a, b) => (Number(a.expiry_date || Infinity) - Number(b.expiry_date || Infinity)));

    return res.json({ items });
  }

  if (req.method === 'POST') {
    const { warehouse_id, profile_id, batch_number, quantity, unit, mfg_date, expiry_date } = req.body || {};
    if (!warehouse_id || !profile_id || !batch_number || quantity === undefined) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Missing required inventory fields' } });
    }

    const currentTime = now();
    const docId = `${warehouse_id}__${batch_number}`;
    const itemRef = db.collection('inventory_items').doc(docId);

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(itemRef);
      const prevQty = snap.exists ? Number(snap.data().quantity || 0) : 0;
      const newQty = prevQty + Number(quantity);

      tx.set(
        itemRef,
        {
          warehouse_id: String(warehouse_id),
          profile_id: String(profile_id),
          batch_number: String(batch_number),
          quantity: newQty,
          unit: unit || 'units',
          mfg_date: mfg_date || null,
          expiry_date: expiry_date || null,
          status: 'available',
          created_at: snap.exists ? snap.data().created_at : currentTime,
          updated_at: currentTime,
        },
        { merge: true },
      );

      const moveRef = db.collection('stock_movements').doc();
      tx.set(moveRef, {
        inventory_id: docId,
        movement_type: 'receive',
        quantity_delta: Number(quantity),
        balance_after: newQty,
        reference_id: 'MANUAL-RECEIVE',
        notes: 'Stock receive',
        created_by_user_id: user.id,
        created_at: currentTime,
      });
    });

    return res.status(201).json({ success: true, inventory_id: docId });
  }

  return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
}
