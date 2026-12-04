/**
 * api/_lib/alerts.js — Stateful Firestore Alert Evaluation & Telegram Escalation
 */

import { notifyAlert } from './telegram.js';

const VOC_CONSECUTIVE_N = parseInt(process.env.VOC_CONSECUTIVE_N ?? '3', 10);

async function processAlertCondition(db, deviceId, type, conditionMet, severity, ts, value, message, notifications) {
  const alertsCol = db.collection('devices').doc(deviceId).collection('alerts');
  const openSnap = await alertsCol.where('type', '==', type).where('ended_at', '==', null).limit(1).get();
  const openDoc = openSnap.empty ? null : openSnap.docs[0];
  const openAlert = openDoc ? { id: openDoc.id, ...openDoc.data() } : null;

  if (conditionMet) {
    if (!openAlert) {
      const newRef = alertsCol.doc();
      const alertData = {
        device_id: deviceId,
        type,
        severity,
        started_at: ts,
        ended_at: null,
        peak_value: value ?? null,
        message: message || null,
      };
      await newRef.set(alertData);
      const payload = {
        device_id: deviceId,
        alert_id: newRef.id,
        type,
        severity,
        action: 'opened',
        started_at: ts,
        peak_value: value,
        message,
      };
      notifications.push(payload);
      return { ...alertData, id: newRef.id };
    }

    let newSeverity = openAlert.severity;
    if (openAlert.severity === 'warning' && severity === 'critical') {
      newSeverity = 'critical';
    }

    let newPeak = openAlert.peak_value;
    if (type === 'TEMP_HIGH' || type === 'SPOILAGE_SUSPECTED') {
      if (value > (openAlert.peak_value ?? -Infinity)) newPeak = value;
    } else if (type === 'TEMP_LOW' || type === 'SHELF_LIFE_LOW') {
      if (value < (openAlert.peak_value ?? Infinity)) newPeak = value;
    }

    if (newSeverity !== openAlert.severity || newPeak !== openAlert.peak_value) {
      await openDoc.ref.update({
        severity: newSeverity,
        peak_value: newPeak,
        message: message || openAlert.message,
      });
      if (newSeverity !== openAlert.severity) {
        notifications.push({
          device_id: deviceId,
          alert_id: openDoc.id,
          type,
          severity: newSeverity,
          action: 'escalated',
          started_at: openAlert.started_at,
          peak_value: newPeak,
          message,
        });
      }
    }
    return { ...openAlert, severity: newSeverity, peak_value: newPeak };
  }

  if (openAlert) {
    await openDoc.ref.update({ ended_at: ts });
  }
  return null;
}

export async function evaluateDeviceAlerts(db, deviceId, latestReading, shelfLife, profile, recentReadings = []) {
  if (!profile || !latestReading) return null;

  const { ts, temp_c, voc_raw } = latestReading;
  const notifications = [];
  const openAlerts = [];

  // 1. TEMP_HIGH
  let tempHighMet = false;
  let tempHighSev = 'warning';
  let tempHighMsg = '';
  if (temp_c > profile.t_max_c) {
    tempHighMet = true;
    if (temp_c > Number(profile.t_max_c) + 3) tempHighSev = 'critical';
    tempHighMsg = `Temperature exceeded upper limit of ${profile.t_max_c}°C`;
  }
  const aHigh = await processAlertCondition(db, deviceId, 'TEMP_HIGH', tempHighMet, tempHighSev, ts, temp_c, tempHighMsg, notifications);
  if (aHigh) openAlerts.push(aHigh);

  // 2. TEMP_LOW
  let tempLowMet = false;
  let tempLowSev = 'warning';
  let tempLowMsg = '';
  if (temp_c < profile.t_min_c) {
    tempLowMet = true;
    if (temp_c < Number(profile.t_min_c) - 3) tempLowSev = 'critical';
    tempLowMsg = `Temperature dropped below lower limit of ${profile.t_min_c}°C`;
  }
  const aLow = await processAlertCondition(db, deviceId, 'TEMP_LOW', tempLowMet, tempLowSev, ts, temp_c, tempLowMsg, notifications);
  if (aLow) openAlerts.push(aLow);

  // 3. SHELF_LIFE_LOW
  const remainingPct = shelfLife?.remaining_life_percent ?? 100;
  let shelfLowMet = false;
  let shelfLowSev = 'warning';
  let shelfLowMsg = '';
  if (remainingPct < 20) {
    shelfLowMet = true;
    if (remainingPct < 10) {
      shelfLowSev = 'critical';
      shelfLowMsg = 'Remaining shelf life below 10%';
    } else {
      shelfLowMsg = 'Remaining shelf life below 20%';
    }
  }
  const aShelf = await processAlertCondition(db, deviceId, 'SHELF_LIFE_LOW', shelfLowMet, shelfLowSev, ts, remainingPct, shelfLowMsg, notifications);
  if (aShelf) openAlerts.push(aShelf);

  // 4. SPOILAGE_SUSPECTED
  const vocThreshold = Number(profile.voc_baseline ?? 600) + Number(profile.voc_spoil_delta ?? 400);
  let spoilageMet = false;
  if (recentReadings.length >= VOC_CONSECUTIVE_N) {
    spoilageMet = recentReadings.slice(-VOC_CONSECUTIVE_N).every(r => Number(r.voc_raw ?? 0) > vocThreshold);
  }
  const aSpoil = await processAlertCondition(
    db,
    deviceId,
    'SPOILAGE_SUSPECTED',
    spoilageMet,
    'critical',
    ts,
    voc_raw,
    'VOC exceeded baseline (indicative)',
    notifications,
  );
  if (aSpoil) openAlerts.push(aSpoil);

  // Close DEVICE_OFFLINE if open
  const offlineSnap = await db.collection('devices').doc(deviceId).collection('alerts')
    .where('type', '==', 'DEVICE_OFFLINE')
    .where('ended_at', '==', null)
    .limit(1)
    .get();
  if (!offlineSnap.empty) {
    await offlineSnap.docs[0].ref.update({ ended_at: ts });
  }

  // Dispatch Telegram notifications for any opened/escalated alerts
  if (notifications.length > 0) {
    await Promise.allSettled(notifications.map(n => notifyAlert(deviceId, n)));
  }

  // Pick primary active alert (critical first, then most recent)
  openAlerts.sort((a, b) => {
    if (a.severity === 'critical' && b.severity !== 'critical') return -1;
    if (b.severity === 'critical' && a.severity !== 'critical') return 1;
    return (b.started_at || 0) - (a.started_at || 0);
  });

  return openAlerts[0] || null;
}
