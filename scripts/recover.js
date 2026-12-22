// Check the native Serverless runtime before touching Telegram's managed webhook.
import { pathToFileURL } from 'node:url';
import { cli, delivery } from './cli.js';

export function recover(name, { run = cli, say = console.log } = {}) {
  const bot = name?.replace(/^@/, '').toLowerCase();
  const stop = message => {
    say(message);
    return false;
  };
  if (!/^[a-z0-9_]{3,32}$/.test(bot || '')) return stop('Usage: npm run recover -- @YourBot');

  let phase = 'Serverless inspection';
  try {
    const output = run('run', 'tasks/inspect', '{"health":true}');
    const match = /GenreBotHealth\/(ready|incomplete|unavailable)\/(\w+)\b/.exec(output);
    if (!match) return stop('Unrecognized health check. No changes made.');
    const [, database, identity] = match;
    say('Database setup = ' + database);
    if (identity === '401')
      return stop('Serverless getMe = 401. The CLI ran the task, but Telegram rejected its Bot API request. Follow up with @BotSupport. No changes made.');
    if (identity === 'unavailable' || identity.toLowerCase() !== bot || database !== 'ready')
      return stop('Cannot verify this bot and its configuration. No changes made.');

    say('Serverless getMe = OK');
    phase = 'Webhook inspection';
    let status = delivery(run('webhook'));
    if (status.external) return stop('Unknown or external webhook. No changes made.');
    if (!status.ready) {
      phase = 'Webhook sync';
      run('webhook', 'sync');
      phase = 'Webhook verification';
      status = delivery(run('webhook'));
    }
    if (!status.ready) return stop('Delivery unverified. Check both deployed handlers in BotFather.');
    say('Delivery ready. Test /start and /admin in Telegram.');
    return true;
  } catch (error) {
    if (/No CLI access token|invalid or expired/i.test(error.message))
      return stop('Check the saved CLI login with npx tgcloud login.');
    return stop(phase + (/401|Unauthorized/i.test(error.message) ? ' failed (authorization).' : ' failed.'));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!recover(process.argv[2])) process.exitCode = 1;
}
