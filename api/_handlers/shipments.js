import { db, now } from '../_firebase.js';
import { ensureProfilesSeeded, ensureWarehousesSeeded } from '../_lib/profiles.js';
import { verifyRequestUser } from '../_lib/auth.js';

export default async function handler(req, res) {
  const user = await verifyRequestUser(req);

  if (req.method === 'GET') {
    const { status } = req.query;
    const [shipSnap, warehouses, profiles, devicesSnap] = await Promise.all([
      db.collection('shipments').orderBy('created_at', 'desc').get(),
      ensureWarehousesSeeded(db),
      ensureProfilesSeeded(db),
      db.collection('devices').get(),
    ]);

    const warehouseMap = new Map(warehouses.map(w => [String(w.id), w]));
    const profileMap = new Map(profiles.map(p => [String(p.id), p]));
    const deviceMap = new Map(devicesSnap.docs.map(d => [d.id, d.data()]));

    let shipments = shipSnap.docs.map(doc => {
      const s = doc.data();
      const wh = warehouseMap.get(String(s.source_warehouse_id));
      const dev = s.assigned_device_id ? deviceMap.get(String(s.assigned_device_id)) : null;
      return {
        id: doc.id,
        ...s,
        source_warehouse_name: wh?.name || s.source_warehouse_id,
        device_name: dev?.name || s.assigned_device_id || null,
        device_last_ts: dev?.last_ts || null,
        last_rate_factor: dev?.last_rate_factor || null,
        items: (s.items || []).map(item => {
          const prof = profileMap.get(String(item.profile_id));
          return {
            ...item,
            product_name: prof?.name || item.profile_id,
            t_min_c: prof?.t_min_c ?? null,
            t_max_c: prof?.t_max_c ?? null,
          };
        }),
      };
    });

    if (status) shipments = shipments.filter(s => s.status === status);
    return res.json({ shipments });
  }

  if (req.method === 'POST') {
    const {
      shipment_code,
      source_warehouse_id,
      destination_name,
      destination_address,
      assigned_device_id,
      departure_time,
      expected_arrival_time,
      items,
      notes,
    } = req.body || {};

    if (!shipment_code || !source_warehouse_id || !destination_name || !Array.isArray(items) || !items.length) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Missing required shipment parameters or items' } });
    }

    const currentTime = now();
    const shipRef = db.collection('shipments').doc();

    try {
      await db.runTransaction(async (tx) => {
        const invUpdates = [];
        for (const item of items) {
          if (item.inventory_id) {
            const invRef = db.collection('inventory_items').doc(String(item.inventory_id));
            const invSnap = await tx.get(invRef);
            if (!invSnap.exists || Number(invSnap.data().quantity || 0) < Number(item.quantity)) {
              throw new Error(`Insufficient stock for inventory item ID ${item.inventory_id}`);
            }
            const newBalance = Number(invSnap.data().quantity) - Number(item.quantity);
            invUpdates.push({ invRef, newBalance, item });
          }
        }

        for (const u of invUpdates) {
          tx.update(u.invRef, { quantity: u.newBalance, updated_at: currentTime });
          const moveRef = db.collection('stock_movements').doc();
          tx.set(moveRef, {
            inventory_id: u.item.inventory_id,
            movement_type: 'dispatch',
            quantity_delta: -Number(u.item.quantity),
            balance_after: u.newBalance,
            reference_id: shipment_code,
            notes: 'Shipment dispatch',
            created_by_user_id: user.id,
            created_at: currentTime,
          });
        }

        tx.set(shipRef, {
          shipment_code,
          source_warehouse_id: String(source_warehouse_id),
          destination_name,
          destination_address: destination_address || null,
          assigned_device_id: assigned_device_id || null,
          status: 'in_transit',
          departure_time: departure_time || currentTime,
          expected_arrival_time: expected_arrival_time || currentTime + 86400 * 2,
          risk_level: 'low',
          notes: notes || null,
          items: items.map(i => ({
            inventory_id: i.inventory_id || null,
            profile_id: String(i.profile_id),
            quantity: Number(i.quantity),
            unit: i.unit || 'units',
          })),
          created_at: currentTime,
          updated_at: currentTime,
        });
      });

      return res.status(201).json({ success: true, shipment_id: shipRef.id, shipment_code });
    } catch (err) {
      return res.status(400).json({ error: { code: 'INSUFFICIENT_STOCK', message: err.message } });
    }
  }

  return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
}
