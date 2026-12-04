import { describe, it, expect } from 'vitest';
import { verifyDeviceKey } from '../../api/_lib/deviceAuth.js';

describe('device ingestion authentication', () => {
  it('rejects missing configuration, missing keys, and invalid keys', () => {
    expect(verifyDeviceKey({ headers: {} }, {})).toBe(false);
    expect(verifyDeviceKey({ headers: {} }, { ESP32_DEVICE_KEY: 'secret' })).toBe(false);
    expect(verifyDeviceKey({ headers: { 'x-device-key': 'wrong' } }, { ESP32_DEVICE_KEY: 'secret' })).toBe(false);
  });
  it('accepts a matching configured device key', () => {
    expect(verifyDeviceKey({ headers: { 'x-device-key': 'secret' } }, { ESP32_DEVICE_KEY: 'secret' })).toBe(true);
  });
});
