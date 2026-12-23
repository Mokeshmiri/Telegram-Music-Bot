import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { probe } from '../scripts/probe.js';

// Execute the actual isolated module against simulated Telegram APIs.
registerHooks({
  resolve(name, context, next) {
    return name === 'sdk' ? { shortCircuit: true, url: import.meta.url } : next(name, context);
  },
});
const login = 'app850:cli_secret';
const token = '850:bot_secret';
const bot = { is_bot: true, id: 850, username: 'DemoBot' };
let native, remote;
export const api = { getMe: () => native() };
export const fetch = (...args) => remote(...args);

const response = result => ({ ok: true, json: async () => ({ ok: true, result }) });

async function simulate({ input = token, sdk = '401', me = bot, webhook = '', failure } = {}) {
  const { default: task } = await import('../scripts/probe-task.js');
  const calls = [], output = [];
  native = async () => {
    if (sdk === 'OK') return bot;
    throw { code: Number(sdk) };
  };
  remote = async (url, opts) => {
    calls.push('fetch');
    assert.equal(url, 'https://api.telegram.org/bot' + token + '/getMe');
    assert.equal(opts.method, 'POST');
    if (failure === 'network') throw Error(url);
    if (failure === 'blocked') return { ok: false, status: 403 };
    return response(bot);
  };
  await probe('@DemoBot', {
    login,
    ask: async () => { calls.push('ask'); return input; },
    say: text => output.push(text),
    request: async (url, opts) => {
      assert.equal(opts.redirect, 'error');
      assert.equal(opts.method, 'POST');
      if (url === 'https://cloud.telegram.org/app850/manage/run') {
        assert.equal(opts.headers.Authorization, 'Bearer ' + login);
        const { module, sources, args } = JSON.parse(opts.body);
        assert.deepEqual(Object.keys(sources), ['tasks/probe']);
        assert.equal(module, 'tasks/probe');
        assert.doesNotMatch(sources[module], /cli_secret|bot_secret|console\.|\.put\(/);
        calls.push(args.token ? 'cloud' : 'native');
        if (failure === 'cloud' && args.token) throw Error(opts.body + login);
        const result = await task(args);
        return response({ result: failure === 'echo' && args.token ? token : result, log: [token] });
      }
      assert.equal(opts.headers, undefined);
      if (url === 'https://api.telegram.org/bot' + token + '/getMe') {
        calls.push('direct');
        return response(me);
      }
      assert.equal(url, 'https://api.telegram.org/bot' + token + '/getWebhookInfo');
      calls.push('webhook');
      return response({ url: webhook });
    },
  });
  const log = output.join('\n');
  assert.doesNotMatch(log, /secret|850|https:|private/);
  return { calls, log };
}

test('probe compares both paths in isolation and hides webhook details', async () => {
  const ok = await simulate({ webhook: 'https://example.invalid/private' });
  assert.deepEqual(ok.calls, ['native', 'ask', 'direct', 'webhook', 'cloud', 'fetch']);
  assert.match(ok.log, /Webhook = set\nServerless fetch = OK/);
  assert.match((await simulate()).log, /Webhook = missing/);
});

test('probe skips secrets when SDK works or has an unrelated error', async () => {
  for (const sdk of ['OK', '500']) assert.deepEqual((await simulate({ sdk })).calls, ['native']);
});

test('blank, CLI and wrong-bot credentials cannot reach a cloud task', async () => {
  for (const input of ['', login, '851:other', '850:bad/url'])
    assert.deepEqual((await simulate({ input })).calls, ['native', 'ask']);
  for (const me of [{ ...bot, id: 851 }, { ...bot, username: 'OtherBot' }])
    assert.deepEqual((await simulate({ me })).calls, ['native', 'ask', 'direct']);
});

test('probe suppresses network errors, server echoes and raw response logs', async () => {
  for (const [failure, expected] of [['network', 'unavailable'], ['cloud', 'failed'],
    ['blocked', 'HTTP 403'], ['echo', 'unknown']]) {
    const { log } = await simulate({ failure });
    assert.ok(log.includes(expected));
  }
});
