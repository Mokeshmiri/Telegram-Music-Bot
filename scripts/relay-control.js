// Sent only in a private CLI run. No public handler can configure the relay.
import { api, db, kv, tasks } from 'sdk';
import { sql } from 'sdk/db';
import { direct, tokenKey } from '../lib/telegram.js';

const fresh = { consistent: true };
const health = 'music.relay.status';

export default async function control({ action, bot, app, token }) {
  if (action === 'status') {
    const status = await kv.get(health, fresh);
    if (!await kv.get(tokenKey, fresh)) return status === 'conflict' || status === 'unauthorized' ? status : 'off';
    if (await kv.get('music.relay.failure')) return 'handler_error';
    return status || 'waiting';
  }
  if (action === 'stop') {
    await kv.delete(tokenKey);
    await kv.delete(health);
    return 'off';
  }

  const owner = await db.get(sql`SELECT 1 AS ok FROM members m JOIN settings s ON s.owner=m.id
    WHERE s.id=1 AND m.role='owner' AND s.destination<0 AND EXISTS(SELECT 1 FROM genres WHERE enabled=1)`);
  if (!owner?.ok) return 'setup_incomplete';
  const matches = me => me?.is_bot && String(me.id) === app && me.username?.toLowerCase() === bot;

  try {
    return matches(await api.getMe()) ? 'native' : 'mismatch';
  } catch (error) {
    if (error.code !== 401) return 'sdk_error';
  }
  if (action === 'check') return '401';
  if (!['verify', 'enable'].includes(action) || !/^\d+:[\w-]+$/.test(token || '') ||
      token.split(':')[0] !== app) return 'mismatch';
  try {
    if (!matches(await direct(token, 'getMe'))) return 'mismatch';
    if ((await direct(token, 'getWebhookInfo')).url !== '') return 'webhook_set';
    if (action === 'verify') {
      // Renewing an active relay must not interrupt its pending getUpdates call.
      if (await kv.get(tokenKey, fresh) === token) return 'verified';
      // No offset or side effects. Leave any pending updates unconfirmed.
      const updates = await direct(token, 'getUpdates', { limit: 1, timeout: 1 });
      return Array.isArray(updates) ? 'verified' : 'poll_error';
    }
  } catch (error) {
    return error.code === 409 ? 'conflict' : 'api_error';
  }

  await kv.delete(health);
  await kv.delete('music.relay.failure');
  await kv.set(tokenKey, token, { ttl: 7 * 86400 });
  try {
    await tasks.enqueue('relay', {});
  } catch {
    // The deployed schedule will start the worker on the next minute.
  }
  return 'waiting';
}
