import { timingSafeEqual } from 'node:crypto';

export function verifyDeviceKey(req, env = process.env) {
  const expected = env.ESP32_DEVICE_KEY;
  const provided = req.headers?.['x-device-key'];
  if (typeof expected !== 'string' || !expected || typeof provided !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}
