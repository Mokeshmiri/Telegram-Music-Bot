// Read-only comparison. Never pass a Bot API token on the command line.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadCredentials } from '../node_modules/@tgcloud/cli/src/core/credentials.js';
import { askPassword } from '../node_modules/@tgcloud/cli/src/utils/prompt.js';

const task = 'tasks/probe';
const sources = { [task]: readFileSync(new URL('./probe-task.js', import.meta.url), 'utf8') };

export async function hiddenInput(prompt) {
  // Disable echo before the CLI helper writes its prompt, even for an instant paste.
  process.stdin.setRawMode(true);
  try {
    return await askPassword(prompt);
  } finally {
    process.stdin.setRawMode(false);
  }
}

export async function probe(name, { login, ask, request = fetch, say = console.log }) {
  const bot = name?.replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,32}$/.test(bot || '')) return say('Usage: npm run probe -- @YourBot');
  const app = /^app(\d+):[a-zA-Z0-9_-]+$/.exec(login || '')?.[1];
  if (!app) return say('No saved CLI login in this checkout.');

  async function post(url, options = {}) {
    const response = await request(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000), ...options,
    });
    if (!response.ok) throw Error('Request failed');
    const data = await response.json();
    if (!data.ok) throw Error('Request rejected');
    return data.result;
  }

  // The CLI's normal run command echoes arguments. Use its /run protocol with
  // a fixed origin, no redirects and exactly one isolated, undeployed module.
  async function run(args) {
    const output = await post('https://cloud.telegram.org/app' + app + '/manage/run', {
      headers: { Authorization: 'Bearer ' + login, 'Content-Type': 'application/json' },
      body: JSON.stringify({ module: task, sources, args, ctx: {} }),
    });
    const status = output?.result;
    return typeof status === 'string' && /^(OK|401|mismatch|unavailable|HTTP [45]\d\d)$/.test(status)
      ? status : 'unknown';
  }

  let step = 'Native check';
  try {
    const native = await run({ bot });
    say('Serverless SDK = ' + native);
    if (native === 'OK') return say('Native access works. Use npm run recover -- @' + bot);
    if (native !== '401') return say('Stopped before requesting a token.');

    say('Optional test for @' + bot + '. The current Bot API token goes to Telegram Bot API');
    say('and one Telegram Cloud test run. Telegram may retain request logs.');
    say('No deployment or token storage by this script. Press Return to skip.');
    step = 'Hidden input';
    const token = await ask('Bot API token (hidden): ');
    if (!token) return say('Skipped.');
    if (!/^\d+:[a-zA-Z0-9_-]+$/.test(token) || token.split(':')[0] !== app)
      return say('Wrong format or different linked ID. Token was not sent.');

    step = 'Direct identity check';
    const base = 'https://api.telegram.org/bot' + token;
    const me = await post(base + '/getMe');
    if (!me?.is_bot || me.username?.toLowerCase() !== bot || String(me.id) !== app)
      return say('Bot identity mismatch. Stopped before Cloud test.');
    say('Direct getMe = OK');

    try {
      const info = await post(base + '/getWebhookInfo');
      say('Webhook = ' + (info.url === '' ? 'missing' : info.url ? 'set' : 'unknown'));
    } catch {
      say('Webhook = unknown');
    }
    step = 'Serverless fetch';
    const status = await run({ bot, token });
    say('Serverless fetch = ' + status);
    if (status === 'OK') say('Direct HTTPS works inside Telegram. Live handlers are unchanged.');
  } catch {
    // Never print exception details, remote logs, URLs, credentials or user IDs.
    say(step + ' failed. No deployment or settings changes.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.argv.length !== 3 ||
      process.env.NODE_DEBUG || process.env.NODE_DEBUG_NATIVE || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    console.error('Use an interactive terminal with standard TLS, no debug logging and only @YourBot.');
    process.exitCode = 1;
  } else {
    await probe(process.argv[2], { login: loadCredentials()?.token, ask: hiddenInput });
  }
}
