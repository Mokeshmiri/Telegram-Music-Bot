import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { api, db, sql, http, queue, values, lifetimes } from './mock.js';
import { relay as install } from '../scripts/relay.js';

registerHooks({
  resolve(name, context, next) {
    if (context.parentURL?.endsWith('/scripts/relay-control.js') && name === '../lib/telegram.js')
      return { shortCircuit: true, url: new URL('../tgcloud/lib/telegram.js', import.meta.url).href };
    return next(name, context);
  },
});
await import('../tgcloud/schema.js');
const { default: worker } = await import('../tgcloud/tasks/relay.js');
const { default: control } = await import('../scripts/relay-control.js');
const { api: client, tokenKey } = await import('../tgcloud/lib/telegram.js');
const bot = { id: 850, is_bot: true, username: 'DemoBot' };
const token = '850:test_secret';
const input = { bot: 'demobot', app: '850', token };
const owner = { id: 111, first_name: 'Owner' };
const chat = { type: 'private', id: owner.id };
const command = text => ({ message: { from: owner, chat, text } });
const callback = data => ({ callback_query: { from: owner, id: 'cb', data, message: { chat, message_id: 5 } } });
await db.run(sql`INSERT INTO settings (id,owner,destination) VALUES(1,111,-222)`);
await db.run(sql`INSERT INTO members(id,role,since) VALUES(111,'owner','Unknown')`);
await db.run(sql`INSERT INTO genres(tag) VALUES('#Dance')`);
const calls = [];
let updates, webhook, code;
const denied = async () => { throw { code: 401 }; };
test.beforeEach(() => {
  for (const name of Object.keys(api)) api[name] = denied;
  api.setMyCommands = denied;
  api.editMessageText = denied;
  values.clear();
  calls.length = queue.length = 0;
  updates = [];
  webhook = '';
  code = 0;
  http.request = async (url, opts) => {
    assert.ok(url.startsWith('https://api.telegram.org/bot' + token + '/'));
    const method = url.split('/').pop();
    const params = JSON.parse(opts.body);
    calls.push({ method, params });
    const result = method === 'getMe' ? bot : method === 'getWebhookInfo' ? { url: webhook } :
      method === 'getUpdates' ? updates : { message_id: 55 };
    return { json: async () => code ? { ok: false, error_code: code } : { ok: true, result } };
  };
});

test('requires a matching identity, native outage and empty webhook', async () => {
  assert.equal(await control({ ...input, action: 'check' }), '401');
  assert.equal(await control({ ...input, action: 'enable', bot: 'other' }), 'mismatch');
  webhook = 'https://example.invalid';
  assert.equal(await control({ ...input, action: 'enable' }), 'webhook_set');
  api.getMe = async () => bot;
  assert.equal(await control({ ...input, action: 'enable' }), 'native');
  assert.equal(values.size, 0);
});

test('cloud polling handles commands, admin buttons and a confirmed track only once', async () => {
  assert.equal(await control({ ...input, action: 'enable' }), 'waiting');
  assert.equal(lifetimes.get(tokenKey), 7 * 86400);
  const batch = async (first, ...items) => {
    updates = items.map((item, index) => ({ ...item, update_id: first + index }));
    await worker({ resume: first !== 1 });
  };
  await batch(1, command('/start'), command('/admin'), callback('members:0'));
  assert.ok(calls.some(c => c.params.text?.startsWith('Admin menu')));
  assert.ok(calls.some(c => c.method === 'editMessageText'));
  assert.equal(values.get('music.relay.offset'), 4);
  await batch(4, { message: { from: owner, chat, message_id: 77, audio: { file_unique_id: 'song' } } },
    callback('pick:1:1'), callback('send:1:1'));
  assert.equal(calls.filter(c => c.method === 'copyMessage').length, 1);
  assert.equal(calls.find(c => c.method === 'copyMessage').params.chat_id, -222);
  assert.equal(calls.filter(c => c.method === 'getUpdates')[1].params.offset, 4);
  values.delete('music.relay.offset');
  const before = calls.length;
  await worker({ resume: true });
  assert.equal(calls.length, before + 1);
  assert.equal(await control({ action: 'status' }), 'ready');
  assert.doesNotMatch(JSON.stringify(queue), /test_secret|cli_secret/);
  await control({ action: 'stop' });
  assert.equal(values.has(tokenKey), false);
  await worker({ resume: true });
  assert.equal(calls.length, before + 1);
});

test('only one receiver polls, stops on conflict and never retries ambiguous sends', async () => {
  values.set(tokenKey, token);
  await Promise.all([worker(), worker()]);
  assert.equal(calls.length, 1);
  assert.equal(queue.length, 1);
  api.sendMessage = async () => { throw Error('timeout'); };
  await assert.rejects(client.sendMessage({}), /timeout/);
  assert.equal(calls.length, 1);
  code = 409;
  await worker({ resume: true });
  assert.equal(await control({ action: 'status' }), 'conflict');
  assert.equal(values.has(tokenKey), false);
  assert.equal(queue.length, 1);
});

test('redacts network errors and avoids a second request after native cooldown', async () => {
  values.set(tokenKey, token);
  api.sendMessage = async () => { throw { code: 429 }; };
  await assert.rejects(client.sendMessage(), e => e.code === 429);
  assert.equal(calls.length, 0);
  http.request = async url => { throw Error(url); };
  await assert.rejects(client.getMe(), e => !e.message.includes(token));
});

async function launch({ consent = 'ENABLE', schedules = {}, revision = 5, mode = 'start' } = {}) {
  const events = [], log = [];
  let deployed = false;
  const result = await install('@DemoBot', mode, {
    login: 'app850:cli_secret', revision: 5,
    confirm: async () => consent, secret: async () => token, say: line => log.push(line),
    pause: async () => worker(),
    run: (...args) => {
      events.push(args);
      if (args[0] === 'run') return 'GenreBotHealth/ready/DemoBot';
      if (args[0] === 'webhook')
        return 'url: https://example.invalid\nallowed updates: message, callback_query\n✓ in sync with your deployed handlers';
      deployed = true;
    },
    request: async (url, opts) => {
      assert.equal(opts.redirect, 'error');
      const path = url.split('/').pop();
      const body = opts.body && JSON.parse(opts.body);
      let result;
      if (path === 'run') {
        events.push(body.args.action);
        result = { result: await control(body.args), log: [token] };
      } else if (path === 'deploy') {
        events.push(body);
        schedules = body.schedules;
        result = {};
      } else if (path === 'tasks') result = { in_sync: true, schedules };
      else if (path === 'get') result = { revision: deployed ? 6 : revision, schedules,
        canonical_modules: { 'tasks/relay': 'installed' } };
      else throw Error('unexpected path');
      return { ok: true, json: async () => ({ ok: true, result }) };
    },
  });
  assert.doesNotMatch(JSON.stringify({ log, events }), /test_secret|cli_secret/);
  assert.notEqual(result, false);
  return { events, log };
}

test('installer uses a conditional schedule and only activates after preflight', async () => {
  const { events, log } = await launch();
  assert.ok(log.includes('Relay = ready'));
  assert.equal(events.find(x => x.schedules).expected_revision, 6);
  assert.ok(events.indexOf('verify') < events.indexOf('enable'));
  assert.equal(values.get(tokenKey), token);
  assert.deepEqual(calls[2].params, { limit: 1, timeout: 1 });
  await launch({ mode: 'stop', consent: 'STOP', schedules: { music_relay: { task: 'relay' } } });
  assert.equal(values.has(tokenKey), false);
});

test('installer fails closed on cancellation, revision drift, or unrelated schedules', async () => {
  for (const options of [{ consent: '' }, { revision: 7 }, { schedules: { existing: {} } }]) {
    const { events } = await launch(options);
    assert.deepEqual(events, ['check']);
    assert.equal(values.size, 0);
  }
});

test('restore keeps a working relay during a 401 and clears its token after native recovery', async () => {
  const schedules = { music_relay: { task: 'relay' }, other: { task: 'weekly' } };
  values.set(tokenKey, token);
  await launch({ mode: 'restore', schedules });
  assert.equal(values.get(tokenKey), token);
  api.getMe = async () => bot;
  const { events } = await launch({ mode: 'restore', schedules });
  assert.equal(values.has(tokenKey), false);
  assert.deepEqual(events.find(e => e.schedules).schedules, { other: { task: 'weekly' } });
});

test('polling pauses on rate limits, respects expiry and does not send the token to queued tasks', async () => {
  values.set(tokenKey, token);
  http.request = async () => ({ json: async () => ({
    ok: false, error_code: 429, parameters: { retry_after: 25 },
  }) });
  await worker();
  assert.deepEqual(queue, [['relay', { resume: true }, { delay: 25 }]]);
  values.delete(tokenKey);
  await worker({ resume: true });
  assert.equal(queue.length, 1);
  assert.equal(await control({action: 'status'}), 'off');
});
