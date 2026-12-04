/**
 * api/_lib/profiles.js — Canonical product profiles & default warehouses for Firestore.
 */

export const DEFAULT_PROFILES = [
  {
    id: 'dairy',
    name: 'dairy',
    t_ref_c: 4.0,
    t_min_c: 2.0,
    t_max_c: 6.0,
    shelf_life_hours_at_ref: 168.0,
    q10: 2.0,
    ea_kj_per_mol: 50.0,
    voc_baseline: 600,
    voc_spoil_delta: 400,
  },
  {
    id: 'pharma',
    name: 'pharma',
    t_ref_c: 5.0,
    t_min_c: 2.0,
    t_max_c: 8.0,
    shelf_life_hours_at_ref: 720.0,
    q10: 2.5,
    ea_kj_per_mol: 60.0,
    voc_baseline: 300,
    voc_spoil_delta: 200,
  },
  {
    id: 'produce',
    name: 'produce',
    t_ref_c: 4.0,
    t_min_c: 1.0,
    t_max_c: 8.0,
    shelf_life_hours_at_ref: 240.0,
    q10: 2.0,
    ea_kj_per_mol: 55.0,
    voc_baseline: 800,
    voc_spoil_delta: 500,
  },
];

export const DEFAULT_WAREHOUSES = [
  {
    id: 'wh-delhi-hub',
    name: 'Delhi NCR Cold Hub',
    location: 'Okhla Industrial Phase III, New Delhi',
    capacity_units: 50000,
  },
  {
    id: 'wh-mumbai-port',
    name: 'Mumbai Pharma Vault',
    location: 'Navi Mumbai Logistics Park, MH',
    capacity_units: 35000,
  },
];

export async function ensureProfilesSeeded(db) {
  const snap = await db.collection('product_profiles').get();
  if (!snap.empty) {
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }
  const batch = db.batch();
  for (const p of DEFAULT_PROFILES) {
    batch.set(db.collection('product_profiles').doc(p.id), p);
  }
  await batch.commit();
  return DEFAULT_PROFILES;
}

export async function getProfileById(db, profileId) {
  const key = String(profileId || 'dairy').toLowerCase();
  const doc = await db.collection('product_profiles').doc(key).get();
  if (doc.exists) return { id: doc.id, ...doc.data() };

  // Fallback check by numeric legacy id (1 -> dairy, 2 -> pharma, 3 -> produce)
  const legacyMap = { '1': 'dairy', '2': 'pharma', '3': 'produce' };
  const mappedKey = legacyMap[key] || 'dairy';
  const fallback = DEFAULT_PROFILES.find(p => p.id === mappedKey) || DEFAULT_PROFILES[0];
  await db.collection('product_profiles').doc(fallback.id).set(fallback, { merge: true });
  return fallback;
}

export async function ensureWarehousesSeeded(db) {
  const snap = await db.collection('warehouses').get();
  if (!snap.empty) {
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }
  const batch = db.batch();
  for (const w of DEFAULT_WAREHOUSES) {
    batch.set(db.collection('warehouses').doc(w.id), w);
  }
  await batch.commit();
  return DEFAULT_WAREHOUSES;
}
