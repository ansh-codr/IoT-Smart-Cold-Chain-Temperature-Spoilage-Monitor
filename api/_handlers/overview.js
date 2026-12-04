import { db, now } from '../_firebase.js';
import { computeSpoilageRiskIndex, computeRemaining } from '../_lib/decayModel.js';
import { getProfileById } from '../_lib/profiles.js';
import { verifyRequestUser } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
  await verifyRequestUser(req);

  const currentTime = now();
  const [devicesSnap, invSnap, shipSnap, repSnap] = await Promise.all([
    db.collection('devices').get(),
    db.collection('inventory_items').where('status', '==', 'available').get(),
    db.collection('shipments').where('status', 'in', ['planned', 'in_transit', 'inspection']).get(),
    db.collection('replacement_requests').where('status', 'in', ['pending_approval', 'approved']).get(),
  ]);

  const devices = devicesSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  let onlineDevices = 0;
  let offlineDevices = 0;
  let criticalAlerts = 0;

  for (const d of devices) {
    const lastSeen = Math.max(Number(d.last_received_at || 0), Number(d.last_ts || 0));
    if (lastSeen > 0 && currentTime - lastSeen <= 30) {
      onlineDevices++;
    } else {
      offlineDevices++;
    }
    if (d.active_alert && d.active_alert.severity === 'critical' && !d.active_alert.ended_at) {
      criticalAlerts++;
    }
  }

  const sevenDaysLater = currentTime + 86400 * 7;
  let inventoryQuantity = 0;
  let nearExpiryBatches = 0;
  for (const doc of invSnap.docs) {
    const item = doc.data();
    inventoryQuantity += Number(item.quantity || 0);
    if (item.expiry_date != null && Number(item.expiry_date) <= sevenDaysLater) {
      nearExpiryBatches++;
    }
  }

  const reqDeviceId = req.query.device_id;
  const primaryDevice = (reqDeviceId ? devices.find(d => (d.device_id || d.id) === reqDeviceId) : null) || devices[0] || null;
  let telemetrySnapshot = null;

  if (primaryDevice) {
    const devId = primaryDevice.device_id || primaryDevice.id;
    const profile = primaryDevice.product_profile || (await getProfileById(db, primaryDevice.profile_id || 'dairy'));
    const latestReading = primaryDevice.latest_reading || null;
    const consumedHours = Number(primaryDevice.consumed_life_hours || 0);
    const rateFactor = Number(primaryDevice.last_rate_factor || 1.0);
    const rem = computeRemaining(consumedHours, profile);

    const lastSeen = Math.max(Number(primaryDevice.last_received_at || 0), Number(primaryDevice.last_ts || 0));
    telemetrySnapshot = {
      device_id: devId,
      device_name: primaryDevice.name || devId,
      online: lastSeen > 0 ? currentTime - lastSeen <= 30 : false,
      last_seen_ts: lastSeen || null,
      latest_reading: latestReading,
      active_alert: primaryDevice.active_alert || null,
      profile,
      rate_factor: rateFactor,
      consumed_life_hours: consumedHours,
      spoilage_risk: primaryDevice.spoilage_risk || (latestReading ? computeSpoilageRiskIndex(latestReading, profile, {
        remaining_life_percent: rem.remaining_life_percent,
        rate_factor: rateFactor,
      }) : null),
    };
  }

  return res.json({
    stats: {
      active_shipments: shipSnap.size,
      inventory_batches: invSnap.size,
      inventory_quantity: inventoryQuantity,
      online_devices: onlineDevices,
      offline_devices: offlineDevices,
      critical_alerts: criticalAlerts,
      near_expiry_batches: nearExpiryBatches,
      pending_replacements: repSnap.size,
    },
    telemetry: telemetrySnapshot,
    devices: devices.map(d => ({ device_id: d.device_id || d.id, name: d.name || d.device_id || d.id })),
    server_time: currentTime,
  });
}
