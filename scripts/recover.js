// Local diagnostics for an existing bot. Never deploy code, migrate the DB or discard updates.
import { pathToFileURL } from 'node:url';
import { cli } from './check.js';
import { askPassword } from '../node_modules/@tgcloud/cli/src/utils/prompt.js';

export async function directCheck(token, bot, request = fetch) {
  if (!token) return 'skipped';
  if (!/^\d+:[a-zA-Z0-9_-]+$/.test(token)) return 'wrong format';
  try {
    const response = await request('https://api.telegram.org/bot' + token + '/getMe', {
      redirect: 'error', signal: AbortSignal.timeout(12000),
    });
    if (response.status !== 200) return 'HTTP ' + response.status;
    const data = await response.json();
    if (!data.ok || !data.result?.is_bot) return 'unexpected response';
    return data.result.username?.toLowerCase() === bot ? 'OK' : 'different bot';
  } catch {
    // Network exceptions can contain the request URL. Never display them.
    return 'network error';
  }
}

function ready(status) {
  return /✓ in sync with your deployed handlers/.test(status) &&
    /^\s*url:\s*https:\/\//im.test(status) &&
    status.split('\n').some(line => /allowed updates:/.test(line) &&
      /\bmessage\b/.test(line) && /\bcallback_query\b/.test(line));
}

export async function recover(name, { run = cli, ask = askPassword, say = console.log, request } = {}) {
  const bot = name?.replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,32}$/.test(bot || '')) return say('Usage: node scripts/recover.js @YourBot');
  function probe() {
    const out = run('run', 'tasks/inspect', '{"health":true}');
    const m = /GenreBotHealth\/(ready|incomplete|unavailable)\/(\w+)\b/.exec(out);
    if (!m) throw Error('Unexpected result');
    say('Database setup = ' + m[1]);
    const api = m[2].toLowerCase();
    say('Serverless getMe = ' + (api === bot ? 'OK' :
      ['401', 'unavailable'].includes(api) ? api : 'different bot'));
    return { database: m[1], api };
  }
  let phase = 'Serverless inspection';
  try {
    let result = probe();
    if (result.api === '401') {
      say('Optional direct check. Only api.telegram.org receives the current Bot API token.');
      const direct = await directCheck(await ask('Bot API token (hidden, Return to skip): '), bot, request);
      say('Direct getMe = ' + direct);
      if (direct !== 'OK') return say('Stopped before webhook sync. No settings changed.');
      result = probe();
      if (result.api === '401') {
        return say('Direct API works but Serverless still returns 401. Contact @BotSupport. No settings changed.');
      }
    }
    if (result.api !== bot || result.database !== 'ready')
      return say('Check the linked bot and setup. No settings changed.');
    phase = 'Webhook inspection';
    let status = run('webhook');
    if (!ready(status)) {
      if (!/^\s*url:\s*(?:\(none set\)|https:\/\/\S+)\s*$/im.test(status) ||
          /expected url:/i.test(status) && !/url:\s*\(none set\)/i.test(status))
        return say('Unknown or external webhook. Review privately. No settings changed.');
      phase = 'Webhook sync';
      run('webhook', 'sync');
      phase = 'Webhook verification';
      status = run('webhook');
    }
    return say(ready(status) ? 'Delivery ready. Test /start and /admin in Telegram.' :
      'Delivery still unverified. Check deployed handlers.');
  } catch (e) {
    say(phase + (/401|Unauthorized/i.test(e.message) ? ' failed (authorization).' : ' failed.'));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Use only the login saved by the official CLI in this checkout.
  for (const key of ['TGCLOUD_TOKEN','TGCLOUD_DEBUG','TG_CLOUD_API_URL','TGCLOUD_BETA']) delete process.env[key];
  await recover(process.argv[2], process.stdin.isTTY ? {} : { ask: async () => '' });
}
