// Optional Telegram-hosted long polling while the managed webhook is unavailable.
// A minute schedule restarts a broken chain. Only one task can own a poll.
import { kv, tasks } from 'sdk';
import { direct, tokenKey } from '../lib/telegram.js';
import message from '../handlers/message.js';
import callback from '../handlers/callback_query.js';

const lease = 'music.relay.lease';
const offsetKey = 'music.relay.offset';
const statusKey = 'music.relay.status';
const fresh = { consistent: true };
const day = 86400;

export default async function relay({ resume = false } = {}) {
  const token = await kv.get(tokenKey, fresh);
  if (!token) return;
  const busy = Date.now();
  const acquired = resume
    ? (await kv.compareAndSwap(lease, 'next', busy, { ttl: 60 })).ok
    : await kv.add(lease, busy, { ttl: 60 });
  if (!acquired) return;

  let state = 'polling';
  let delay = 1;
  try {
    const offset = await kv.get(offsetKey, fresh);
    const updates = await direct(token, 'getUpdates', {
      offset: offset ?? 0, timeout: 4, limit: 3, allowed_updates: ['message', 'callback_query'],
    });
    state = 'ready';
    for (const update of updates) {
      const id = update.update_id;
      if (!Number.isSafeInteger(id) || id < (offset ?? 0)) continue;
      if (await kv.get(tokenKey, fresh) !== token) return;
      // Claim before side effects so a crash cannot replay a channel post.
      if (await kv.add('music.relay.seen.' + id, true, { ttl: day + 300 })) {
        try {
          if (update.message) await message(update.message);
          else if (update.callback_query) await callback(update.callback_query);
        } catch {
          // A failed handler may already have sent something. Never replay it blindly.
          state = 'handler_error';
          await kv.set('music.relay.failure', true, { ttl: 300 });
        }
      }
      await kv.set(offsetKey, id + 1, { ttl: day + 300 });
    }
  } catch (error) {
    state = error.code === 409 ? 'conflict' : error.code === 401 ? 'unauthorized' : 'poll_error';
    delay = Math.max(5, Math.min(3600, Number(error.parameters?.retry_after) || 5));
  }
  await kv.set(statusKey, state, { ttl: 90 });
  if (state === 'conflict' || state === 'unauthorized') {
    // A webhook, another receiver or a revoked token must stop this chain.
    if (await kv.get(tokenKey, fresh) === token) await kv.delete(tokenKey);
    return;
  }
  if (await kv.get(tokenKey, fresh) !== token) return;
  const released = await kv.compareAndSwap(lease, busy, 'next', { ttl: delay + 30 });
  if (released.ok) await tasks.enqueue('relay', { resume: true }, { delay });
}
