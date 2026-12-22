// Keep authentication in the official CLI. Only the Mac with the saved login can perform these checks.
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

export function sanitize(text) {
  return stripVTControlCharacters(text)
    .replace(/https?:\/\/\S+/gi, '[URL hidden]')
    .replace(/(?:app)?\d{5,}:[^\s'"]+/gi, '[token hidden]')
    .replace(/-?\d{6,}/g, '[ID hidden]');
}

export function cli(...args) {
  const result = spawnSync('./node_modules/.bin/tgcloud', args, {
    encoding: 'utf8',
    timeout: 90000,
    env: { ...process.env, NO_COLOR: '1' },
  });
  const output = stripVTControlCharacters((result.stdout || '') + '\n' + (result.stderr || ''));
  if (result.status !== 0) {
    if (result.error?.code === 'ENOENT') throw Error('Run npm ci --ignore-scripts first.');
    const details = output
      .split('\n')
      .filter((line) => !/^> /.test(line))
      .join('\n')
      .trim()
      .slice(-800);
    throw Error(
      'tgcloud ' +
        args[0] +
        ' failed. ' +
        (details || result.error?.code || 'Check login and connection.'),
    );
  }
  return output;
}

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
  const url = status.match(/^\s*url:\s*(.+)$/im)?.[1]?.trim();
  if (!url) throw Error('Cannot read the webhook status. Check npx tgcloud webhook privately.');
  const updates = status.match(/allowed updates:\s*(.+)/i)?.[1]?.trim() || 'unknown';
  const synced = /✓ in sync with your deployed handlers/.test(status);
  const ready =
    !!url &&
    url !== '(none set)' &&
    synced &&
    /\bmessage\b/.test(updates) &&
    /\bcallback_query\b/.test(updates);
  say('Message delivery: ' + (ready ? 'ready' : 'not ready') + ' · updates: ' + updates);
  const pending = status.match(/pending updates:\s*(\d+)/i)?.[1];
  if (pending) say('Pending updates: ' + pending);
  const error = status.match(/last error:\s*(.+)/i)?.[1];
  if (error) say('Last delivery error: ' + sanitize(error));
  return { ready, external: !!url && url !== '(none set)' && /expected url:/i.test(status) };
}

export async function check({
  run = cli,
  ask,
  say = console.log,
  source = () => '', // Optional migration input supplied explicitly; no private file in the project.
}) {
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
    throw Error('Another webhook is active. Review its destination privately before switching.');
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
    throw Error('Owner or genres need review. Use node scripts/configure.js.');
  const old = source();
  const owner = Number(/^ADMIN_USER_ID\s*=\s*(\d+)\s*$/m.exec(old)?.[1]);
  const destination = Number(/^GROUP_CHAT_ID\s*=\s*(-\d+)\s*$/m.exec(old)?.[1]);
  if (
    !Number.isSafeInteger(owner) ||
    owner <= 0 ||
    !Number.isSafeInteger(destination) ||
    destination >= 0
  )
    return say('Use node scripts/configure.js for initial setup.');
  const input = { owner, destination, bot: bot.name };
  const details = run('run', 'tasks/setup', JSON.stringify({ ...input, preview: true }));
  const match = /GenreBotDestination\/(group|supergroup|channel)\/(\S+)/.exec(details);
  if (!match) throw Error('Could not verify the destination title. No settings have been saved.');
  // Never interpret an untrusted Telegram title as terminal control sequences.
  const title = stripVTControlCharacters(decodeURIComponent(match[2]))
    .replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, ' ')
    .trim();
  if (!title) throw Error('Empty destination title. No settings have been saved.');
  say('Private setup · compare the owner ID with your /id reply.');
  say(
    'Owner ID ' + owner + ' · ' + match[1] + ' ' + JSON.stringify(title) + ' · ID ' + destination,
  );
  say(
    'This initializes only the owner and 14 genres. It will not post music or import other members.',
  );
  if (
    (await ask(
      'If this is your ID and the intended destination, type OWNER. Otherwise press Return: ',
    )) !== 'OWNER'
  )
    return say('Owner setup skipped. Run node scripts/configure.js to choose different IDs.');
  run('run', 'tasks/setup', JSON.stringify(input));
  if (inspect(run, true).state !== 'ready')
    throw Error('Setup did not finish. Check group membership and bot permissions.');
  say(
    'Owner setup verified. Try /start and /admin. Review old members separately before importing.',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  async function ask(prompt) {
    if (!process.stdin.isTTY) return '';
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return (await terminal.question(prompt)).trim();
    } finally {
      terminal.close();
    }
  }
  try {
    await check({ ask });
  } catch (e) {
    console.error('Stopped. ' + sanitize(e.message));
    process.exitCode = 1;
  }
}
