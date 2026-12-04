import { db, now } from '../_firebase.js';
import { computeRemaining, computeSpoilageRiskIndex } from '../_lib/decayModel.js';
import { getProfileById } from '../_lib/profiles.js';
import {
  sendMessage,
  sendDocument,
  answerCallbackQuery,
  formatStatusMessage,
  formatReportSummary,
  generateReadingsCsv,
} from '../_lib/telegram.js';

const ONLINE_THRESHOLD_S = parseInt(process.env.ONLINE_THRESHOLD_S ?? '30', 10);

export function verifyTelegramSecret(req) {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected) return false;
  const provided = req.headers?.['x-telegram-bot-api-secret-token'];
  return typeof provided === 'string' && provided === expected;
}

export function isAuthorizedTelegramChat(chatId, env = process.env) {
  return Boolean(env.TELEGRAM_CHAT_ID) && chatId != null && String(chatId) === String(env.TELEGRAM_CHAT_ID).trim();
}

async function resolveDeviceId(arg) {
  if (arg) {
    const clean = arg.trim().toLowerCase();
    if (/^\d+$/.test(clean)) return `node-${clean.padStart(2, '0')}`;
    return clean;
  }
  const snap = await db.collection('devices').orderBy('last_received_at', 'desc').limit(1).get();
  if (!snap.empty) return snap.docs[0].data().device_id || snap.docs[0].id;
  return 'node-03';
}

async function getDeviceButtons(prefix = 'status', devId = 'node-03') {
  const snap = await db.collection('devices').get();
  const deviceIds = snap.docs.map(d => d.data().device_id || d.id).sort();
  if (deviceIds.length <= 1) {
    const target = deviceIds[0] || devId;
    return {
      inline_keyboard: [
        [
          { text: '🔄 Refresh Status', callback_data: `status:${target}` },
          { text: '📄 Get Report', callback_data: `report:${target}` },
        ],
        [
          { text: '🚨 Sound Alarm', callback_data: `buzz:${target}` },
          { text: '🔕 Silence Alarm', callback_data: `silence:${target}` },
        ],
      ],
    };
  }
  const buttons = deviceIds.map(id => ({ text: `📦 ${id}`, callback_data: `${prefix}:${id}` }));
  const rows = [];
  for (let i = 0; i < buttons.length; i += 3) rows.push(buttons.slice(i, i + 3));
  return { inline_keyboard: rows };
}

async function executeStatus(chatId, devId) {
  const doc = await db.collection('devices').doc(devId).get();
  if (!doc.exists) return sendMessage(chatId, `❌ Node \`${devId}\` not registered.`);

  const data = doc.data();
  const profile = data.product_profile || (await getProfileById(db, data.profile_id || 'dairy'));
  const latestReading = data.latest_reading || null;
  const lastSeen = Math.max(Number(data.last_received_at || 0), Number(data.last_ts || 0));
  const online = lastSeen > 0 ? now() - lastSeen <= ONLINE_THRESHOLD_S : false;

  let shelfLife = data.shelf_life || null;
  if (!shelfLife && profile && data.consumed_life_hours != null) {
    shelfLife = computeRemaining(data.consumed_life_hours, profile);
    shelfLife.rate_factor = data.last_rate_factor ?? 1.0;
  }

  const spoilageRisk = data.spoilage_risk || (profile && latestReading
    ? computeSpoilageRiskIndex(latestReading, profile, shelfLife)
    : null);

  const msg = formatStatusMessage(devId, {
    online,
    latest_reading: latestReading,
    product_profile: profile,
    shelf_life: shelfLife,
    spoilage_risk: spoilageRisk,
    active_alert: data.active_alert || null,
  });
  const keyboard = await getDeviceButtons('status', devId);
  return sendMessage(chatId, msg, 'Markdown', keyboard);
}

async function executeReport(chatId, devId) {
  const doc = await db.collection('devices').doc(devId).get();
  if (!doc.exists) return sendMessage(chatId, `❌ Node \`${devId}\` not registered.`);

  const data = doc.data();
  const profile = data.product_profile || (await getProfileById(db, data.profile_id || 'dairy'));
  const snap = await doc.ref.collection('readings').orderBy('ts', 'desc').limit(200).get();
  const readings = snap.docs.map(d => d.data()).reverse();
  if (!readings.length) return sendMessage(chatId, `No readings found for \`${devId}\` to generate report.`);

  let minT = Infinity;
  let maxT = -Infinity;
  let sumT = 0;
  let sumH = 0;
  let excursions = 0;

  for (const r of readings) {
    const t = Number(r.temp_c);
    if (t < minT) minT = t;
    if (t > maxT) maxT = t;
    sumT += t;
    if (r.humidity != null) sumH += Number(r.humidity);
    if (profile && (t < profile.t_min_c || t > profile.t_max_c)) excursions++;
  }

  const stats = {
    minTemp: minT,
    maxTemp: maxT,
    avgTemp: sumT / readings.length,
    avgHumidity: sumH / readings.length,
    excursions,
  };
  const summary = formatReportSummary(devId, { profile, stats, count: readings.length });
  const keyboard = await getDeviceButtons('report', devId);

  await sendMessage(chatId, summary, 'Markdown', keyboard);
  const csvContent = generateReadingsCsv(readings);
  return sendDocument(chatId, `${devId}_audit_${Date.now()}.csv`, csvContent, `📊 Audit log export for ${devId}`);
}

async function executeAlerts(chatId, devId) {
  const snap = await db.collection('devices').doc(devId).collection('alerts')
    .where('ended_at', '==', null)
    .get();

  if (snap.empty) {
    return sendMessage(chatId, `✅ No active excursions for \`${devId}\`. All parameters normal.`);
  }
  const lines = snap.docs.map(d => {
    const a = d.data();
    return `• *${a.type}* (${a.severity}): ${a.message || 'Breached'} (Peak: ${a.peak_value ?? 'N/A'})`;
  }).join('\n');
  return sendMessage(chatId, `⚠️ *Active Alerts for \`${devId}\`*:\n${lines}`);
}

async function triggerDeviceBuzzer(devId, durationS = 30, triggeredBy = 'telegram_owner') {
  const currentTime = now();
  await db.collection('devices').doc(devId).set(
    {
      device_id: devId,
      buzzer: {
        active: true,
        expires_at: currentTime + durationS,
        triggered_by: triggeredBy,
        triggered_at: currentTime,
      },
      updated_at: currentTime,
    },
    { merge: true },
  );
}

async function clearDeviceBuzzer(devId) {
  const currentTime = now();
  await db.collection('devices').doc(devId).set(
    {
      buzzer: { active: false, expires_at: 0, triggered_by: null, cleared_at: currentTime },
      updated_at: currentTime,
    },
    { merge: true },
  );
}

async function handleCommand(chatId, text) {
  const parts = text.trim().split(/\s+/);
  const cmd = parts[0]?.toLowerCase().replace(/@\w+$/, '');
  const arg = parts[1];

  if (cmd === '/start' || cmd === '/help') {
    const helpMsg = `❄️ *ColdChain IQ Telegram Bot*\n\nTap any command or use the / menu:\n• /status — Live sensor telemetry & shelf life\n• /report — Audit summary & CSV readings export\n• /alerts — Active excursions & risk register\n• /devices — List all registered cold-chain nodes\n• /buzz — Trigger emergency cabin buzzer\n• /help — Show this guide\n\n_Tip: You can specify nodes like \`/status node-03\`, \`/status 4\`, or \`/report 05\`!_`;
    const keyboard = await getDeviceButtons('status');
    return sendMessage(chatId, helpMsg, 'Markdown', keyboard);
  }

  if (cmd === '/devices') {
    const snap = await db.collection('devices').get();
    if (snap.empty) return sendMessage(chatId, 'No devices registered yet.');
    const deviceIds = snap.docs.map(d => d.data().device_id || d.id).sort();
    const lines = deviceIds.map(id => `• \`${id}\``).join('\n');
    const keyboard = await getDeviceButtons('status');
    return sendMessage(chatId, `📦 *Monitored Cold-Chain Nodes*:\n${lines}\n\nTap a node below to view its live status:`, 'Markdown', keyboard);
  }

  if (cmd === '/status') {
    const devId = await resolveDeviceId(arg);
    return executeStatus(chatId, devId);
  }

  if (cmd === '/report') {
    const devId = await resolveDeviceId(arg);
    return executeReport(chatId, devId);
  }

  if (cmd === '/alerts') {
    const devId = await resolveDeviceId(arg);
    return executeAlerts(chatId, devId);
  }

  if (cmd === '/buzz' || cmd === '/alarm') {
    const devId = await resolveDeviceId(arg);
    await triggerDeviceBuzzer(devId, 30, 'telegram_owner');
    const keyboard = {
      inline_keyboard: [
        [
          { text: '🔕 Silence Buzzer', callback_data: `silence:${devId}` },
          { text: '📊 Check Status', callback_data: `status:${devId}` },
        ],
      ],
    };
    return sendMessage(
      chatId,
      `🚨 *EMERGENCY CABIN ALARM TRIGGERED!*\n\nRemote buzzer signal dispatched to \`${devId}\`.\nHardware audio alarm active on driver unit.`,
      'Markdown',
      keyboard,
    );
  }
}

async function handleCallbackQuery(cb) {
  await answerCallbackQuery(cb.id);
  const data = cb.data || '';
  const [action, devId] = data.split(':');
  const chatId = cb.message?.chat?.id;
  if (!chatId || !devId) return;

  if (action === 'status') return executeStatus(chatId, devId);
  if (action === 'report') return executeReport(chatId, devId);
  if (action === 'buzz') {
    await triggerDeviceBuzzer(devId, 30, 'telegram_button');
    return sendMessage(chatId, `🚨 Remote cabin buzzer triggered for \`${devId}\`! Driver is being alerted.`);
  }
  if (action === 'silence') {
    await clearDeviceBuzzer(devId);
    return sendMessage(chatId, `🔕 Cabin alarm silenced for \`${devId}\`.`);
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
  }

  if (!verifyTelegramSecret(req)) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid Telegram webhook secret token' } });
  }

  const update = req.body || {};
  const chatId = update.message?.chat?.id ?? update.callback_query?.message?.chat?.id;
  if (!isAuthorizedTelegramChat(chatId)) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Telegram chat is not authorized' } });
  }
  try {
    if (update.message?.text && update.message?.chat?.id) {
      await handleCommand(update.message.chat.id, update.message.text);
    }
    if (update.callback_query) {
      await handleCallbackQuery(update.callback_query);
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('[telegram/webhook] Error handling update:', err);
    return res.status(200).json({ ok: false, error: err.message });
  }
}
