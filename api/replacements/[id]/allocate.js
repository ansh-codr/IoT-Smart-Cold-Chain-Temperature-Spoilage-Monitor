import { db, now } from '../../_firebase.js';
import { verifyRequestUser } from '../../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
  const user = await verifyRequestUser(req);

  const { id } = req.query;
  const { allocations } = req.body || {};
  if (!id || !Array.isArray(allocations) || !allocations.length) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Allocations list cannot be empty' } });
  }

  const currentTime = now();
  const reqRef = db.collection('replacement_requests').doc(String(id));

  try {
    let totalAllocated = 0;
    await db.runTransaction(async (tx) => {
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists) throw new Error('Replacement request not found');

      const invReads = [];
      for (const alloc of allocations) {
        const invRef = db.collection('inventory_items').doc(String(alloc.inventory_id));
        const invSnap = await tx.get(invRef);
        if (!invSnap.exists || Number(invSnap.data().quantity || 0) < Number(alloc.quantity)) {
          throw new Error(`Insufficient stock in batch ID ${alloc.inventory_id}`);
        }
        invReads.push({ alloc, invRef, invData: invSnap.data() });
      }

      const newAllocations = [...(reqSnap.data().allocations || [])];

      for (const { alloc, invRef, invData } of invReads) {
        const qty = Number(alloc.quantity);
        const newBal = Number(invData.quantity) - qty;
        tx.update(invRef, { quantity: newBal, updated_at: currentTime });

        const moveRef = db.collection('stock_movements').doc();
        tx.set(moveRef, {
          inventory_id: String(alloc.inventory_id),
          movement_type: 'dispatch',
          quantity_delta: -qty,
          balance_after: newBal,
          reference_id: reqSnap.data().request_code || id,
          notes: 'Emergency replacement allocation',
          created_by_user_id: user.id,
          created_at: currentTime,
        });

        newAllocations.push({
          warehouse_id: String(alloc.warehouse_id),
          inventory_id: String(alloc.inventory_id),
          allocated_quantity: qty,
          batch_number: invData.batch_number || alloc.inventory_id,
          allocated_at: currentTime,
        });
        totalAllocated += qty;
      }

      tx.update(reqRef, {
        status: 'allocated',
        allocations: newAllocations,
        updated_at: currentTime,
      });
    });

    return res.json({ success: true, allocated: totalAllocated, status: 'allocated' });
  } catch (err) {
    return res.status(400).json({ error: { code: 'ALLOCATION_FAILED', message: err.message } });
  }
}
