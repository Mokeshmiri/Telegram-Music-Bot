import { pathToFileURL } from 'node:url';
import { ask, cli, delivery, sanitize } from './cli.js';

const files = ['tgcloud/lib/', 'tgcloud/handlers/', 'tgcloud/tasks/broadcast.js'];
const online = (result) => /No schema changes\. Database is in sync/.test(result);
function inspect(run, database) {
  const output = run('run', 'tasks/inspect', JSON.stringify({ database }));
  const match = /GenreBotCheck\/(\w+)\/(ready|empty|unchecked|incomplete)\b/.exec(output);
  if (!match) throw Error('Could not verify bot identity. ' + output.slice(-300));
  return { name: match[1], state: match[2] };
}

function webhook(run, say) {
  const status = run('webhook');
  const { ready, updates, external } = delivery(status);
  say('Message delivery: ' + (ready ? 'ready' : 'not ready') + ' · updates: ' + updates);
  const pending = status.match(/pending updates:\s*(\d+)/i)?.[1];
  if (pending) say('Pending updates: ' + pending);
  const error = status.match(/last error:\s*(.+)/i)?.[1];
  if (error) say('Last delivery error: ' + sanitize(error));
  return { ready, external };
}

export async function check({ run = cli, ask, say = console.log }) {
  say('Checking Telegram and refreshing the local deployment snapshot…');
  run('fetch');
  const status = run('status');
  if (!status.includes('Linked to app') && /Not linked to a bot/.test(status))
    throw Error('Run npx tgcloud login.');
  const wh = webhook(run, say);
  const pending = run('migrate', '--local', '--dry-run');
  const dbReady = online(pending);
  say('Database: ' + (dbReady ? 'schema matches' : 'changes pending'));
  if (!dbReady) say(sanitize(pending.split('@@')[0].trim()).slice(0, 600));
  const missing = /tgcloud\/(?:handlers|lib)\/|tgcloud\/tasks\/broadcast\.js/.test(status);
  const schemaMissing = status.includes('tgcloud/schema.js');
  say('Reply modules: ' + (missing ? 'deployment needed' : 'match the project'));
  let bot = inspect(run, dbReady);
  say('Telegram verified @' + bot.name + ' · setup: ' + bot.state);
  if (/Modified:|Deleted locally|No local snapshot|No files found/.test(status))
    throw Error(
      'Cloud code differs from this checkout. Review npx tgcloud diff locally before deployment.',
    );
  if (wh.external)
    throw Error('Unknown or external webhook. Review its destination privately before switching.');
  if (
    !dbReady &&
    (!pending.includes('Schema out of sync') ||
      /drop (table|column|index)|change (table|column|index)|not in schema|Warning:/i.test(pending))
  )
    throw Error('Review the database preview before continuing.');
  if (!wh.ready || !dbReady || missing || schemaMissing) {
    say(
      'To activate @' + bot.name + ', pause any old polling process and its auto-restart first.',
    );
    say(
      'This will publish missing modules, apply safe schema additions and route Telegram updates to Serverless. Queued updates are kept.',
    );
    if ((await ask('Type LIVE to activate, or press Return for checks only: ')) !== 'LIVE')
      return say('Checks complete. No deployment requested.');
    say('Checking schema and safe additions…');
    if (schemaMissing) run('push', 'tgcloud/schema.js');
    if (!dbReady) run('migrate', '--safe');
    if (!online(run('migrate', '--local', '--dry-run')))
      throw Error(
        'Database changes are still pending. Check npx tgcloud migrate --local --dry-run.',
      );
    say('Checking reply modules and enabling message delivery…');
    if (missing) run('push', ...files);
    if (!webhook(run, say).ready) run('webhook', 'sync');
    if (!webhook(run, say).ready)
      throw Error('Message delivery is still unavailable. Review npx tgcloud webhook privately.');
    bot = inspect(run, true);
  }
  say('Send /id in a private chat with @' + bot.name + ' to test incoming messages.');
  if (bot.state === 'ready') return say('Owner and genres are configured. Try /admin.');
  if (bot.state !== 'empty')
    throw Error('Owner or genres need review. Use npm run configure.');
  say('Run npm run configure to verify the destination and set up the owner.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await check({ ask });
  } catch (e) {
    console.error('Stopped. ' + sanitize(e.message));
    process.exitCode = 1;
  }
}
