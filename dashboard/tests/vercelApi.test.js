import { describe, it, expect, vi, beforeEach } from 'vitest';
import { validateReadingsBatch, ingestReadings } from '../../api/readings.js';
import offlineHandler from '../../api/cron/offline.js';
import webhookHandler, { verifyTelegramSecret } from '../../api/telegram/webhook.js';

function createMockFirestore(initialDevices = {}) {
  const store = {
    devices: new Map(),
    product_profiles: new Map([
      ['dairy', {
        id: 'dairy',
        name: 'dairy',
        t_ref_c: 4,
        t_min_c: 2,
        t_max_c: 6,
        shelf_life_hours_at_ref: 168,
        q10: 2,
        ea_kj_per_mol: 50,
        voc_baseline: 600,
        voc_spoil_delta: 400,
      }],
    ]),
  };

  for (const [id, data] of Object.entries(initialDevices)) {
    store.devices.set(id, { ...data, _readings: new Map(), _alerts: new Map() });
  }

  const makeDeviceRef = (deviceId) => ({
    id: deviceId,
    collection: (sub) => {
      if (sub === 'readings') {
        return {
          doc: (seqId) => ({
            id: seqId,
            _type: 'reading',
            _deviceId: deviceId,
            _seqId: seqId,
          }),
          orderBy: () => ({
            limit: () => ({
              get: async () => {
                const dev = store.devices.get(deviceId);
                const docs = dev ? Array.from(dev._readings.values()).map(d => ({ data: () => d })) : [];
                return { docs };
              },
            }),
          }),
        };
      }
      if (sub === 'alerts') {
        return {
          doc: () => ({
            id: `alert-${Math.random().toString(36).slice(2, 8)}`,
            set: async () => {},
          }),
          where: () => ({
            where: () => ({
              limit: () => ({
                get: async () => ({ empty: true, docs: [] }),
              }),
            }),
          }),
        };
      }
      return {};
    },
    set: async (data, opts) => {
      const existing = store.devices.get(deviceId) || { _readings: new Map(), _alerts: new Map() };
      store.devices.set(deviceId, opts?.merge ? { ...existing, ...data } : { ...data, _readings: existing._readings, _alerts: existing._alerts });
    },
  });

  return {
    _store: store,
    collection: (name) => {
      if (name === 'devices') {
        return {
          doc: (id) => makeDeviceRef(id),
        };
      }
      if (name === 'product_profiles') {
        return {
          doc: (id) => ({
            get: async () => ({
              exists: store.product_profiles.has(id),
              id,
              data: () => store.product_profiles.get(id),
            }),
          }),
        };
      }
      return {};
    },
    runTransaction: async (fn) => {
      const tx = {
        get: async (ref) => {
          if (ref._type === 'reading') {
            const dev = store.devices.get(ref._deviceId);
            const exists = dev ? dev._readings.has(ref._seqId) : false;
            return { exists, data: () => dev?._readings.get(ref._seqId) };
          }
          const exists = store.devices.has(ref.id);
          return { exists, id: ref.id, data: () => store.devices.get(ref.id) };
        },
        set: (ref, data, opts) => {
          if (ref._type === 'reading') {
            const dev = store.devices.get(ref._deviceId) || { _readings: new Map(), _alerts: new Map() };
            dev._readings.set(ref._seqId, data);
            store.devices.set(ref._deviceId, dev);
            return;
          }
          const existing = store.devices.get(ref.id) || { _readings: new Map(), _alerts: new Map() };
          store.devices.set(ref.id, opts?.merge ? { ...existing, ...data } : { ...data, _readings: existing._readings, _alerts: existing._alerts });
        },
      };
      return fn(tx);
    },
  };
}

function mockRes() {
  const res = { statusCode: 200, body: null, ended: false };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (data) => { res.body = data; return res; };
  res.end = () => { res.ended = true; return res; };
  return res;
}

describe('Vercel Firestore API — Validation, Deduplication, Cron & Webhook Auth', () => {
  beforeEach(() => {
    process.env.CRON_SECRET = 'test-cron-secret';
    process.env.TELEGRAM_WEBHOOK_SECRET = 'test-tg-secret';
    process.env.TELEGRAM_ENABLED = 'false';
  });

  it('rejects invalid reading payloads in validateReadingsBatch', () => {
    expect(validateReadingsBatch([]).valid).toBe(false);
    expect(validateReadingsBatch({ device_id: 'node-03', ts: 'bad', seq: 1, temp_c: 4.0 }).valid).toBe(false);
    expect(validateReadingsBatch([
      { device_id: 'node-03', ts: 1700000000, seq: 1, temp_c: 4.0 },
      { device_id: 'node-04', ts: 1700000005, seq: 2, temp_c: 4.5 },
    ]).valid).toBe(false);

    const ok = validateReadingsBatch({
      device_id: 'node-03',
      ts: 1700000000,
      seq: 1,
      temp_c: 4.2,
      humidity: 60.0,
      voc_raw: 500,
      buffered: false,
    });
    expect(ok.valid).toBe(true);
    expect(ok.deviceId).toBe('node-03');
  });

  it('deduplicates readings with the same seq inside a Firestore transaction', async () => {
    const mockDb = createMockFirestore();
    const reading = {
      device_id: 'node-03',
      seq: 42,
      ts: 1700000100,
      temp_c: 4.5,
      humidity: 62.0,
      voc_raw: 510,
      buffered: false,
    };

    const first = await ingestReadings(mockDb, [reading], 'node-03', 1700000105);
    expect(first.accepted).toBe(1);
    expect(first.duplicates).toBe(0);

    const second = await ingestReadings(mockDb, [reading], 'node-03', 1700000110);
    expect(second.accepted).toBe(0);
    expect(second.duplicates).toBe(1);
  });

  it('rejects unauthorized requests to /api/cron/offline', async () => {
    const req = { headers: { authorization: 'Bearer wrong-secret' } };
    const res = mockRes();
    await offlineHandler(req, res);
    expect(res.statusCode).toBe(401);
  });

  it('rejects requests with invalid Telegram webhook secret token', async () => {
    const req = {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': 'invalid-token' },
      body: {},
    };
    const res = mockRes();
    await webhookHandler(req, res);
    expect(res.statusCode).toBe(401);
    expect(verifyTelegramSecret({ headers: { 'x-telegram-bot-api-secret-token': 'test-tg-secret' } })).toBe(true);
  });
});
