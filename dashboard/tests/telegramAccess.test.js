import { describe, expect, it, vi } from 'vitest';

vi.mock('../../api/_firebase.js', () => ({ db: {}, now: () => 0 }));
import handler, { isAuthorizedTelegramChat } from '../../api/telegram/webhook.js';

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

describe('Telegram webhook access', () => {
  it('only permits the configured chat', () => {
    expect(isAuthorizedTelegramChat(123, { TELEGRAM_CHAT_ID: '123' })).toBe(true);
    expect(isAuthorizedTelegramChat(456, { TELEGRAM_CHAT_ID: '123' })).toBe(false);
    expect(isAuthorizedTelegramChat(123, {})).toBe(false);
  });

  it('rejects unauthorized chats even when the webhook secret is valid', async () => {
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'test-secret');
    vi.stubEnv('TELEGRAM_CHAT_ID', '123');
    const res = response();
    await handler({ method: 'POST', headers: { 'x-telegram-bot-api-secret-token': 'test-secret' }, body: { message: { chat: { id: 456 }, text: '/buzz' } } }, res);
    expect(res.statusCode).toBe(403);
    vi.unstubAllEnvs();
  });
});
