// Upgrade an initialized bot. Keep the existing CLI snapshot for optimistic concurrency checks.
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { cli, sanitize } from './check.js';

const current = (out) => out.includes('No schema changes. Database is in sync');
const appFiles = [
  'tgcloud/lib/access.js',
  'tgcloud/lib/common.js',
  'tgcloud/lib/commands.js',
  'tgcloud/lib/music.js',
  'tgcloud/lib/owner.js',
  'tgcloud/lib/people.js',
  'tgcloud/lib/ui.js',
  'tgcloud/handlers/callback_query.js',
  'tgcloud/handlers/message.js',
  'tgcloud/tasks/broadcast.js',
];

export async function upgrade({ run = cli, ask, say = console.log }) {
  const status = run('status');
  if (!status.includes('Linked to app') || /No local snapshot|Deleted locally/.test(status))
    throw Error('Use the linked project checkout. Review tgcloud status before updating.');
  const identity = run('run', 'tasks/inspect', '{"database":true}');
  const verified = /GenreBotCheck\/(\w+)\/ready\b/.exec(identity);
  if (!verified)
    throw Error('The linked bot has not completed owner setup. Run node scripts/check.js first.');
  const bot = verified[1];
  say('Connected to @' + bot + '. Owner and genres verified.');
  const preview = run('migrate', '--local', '--dry-run');
  if (!current(preview)) {
    const diff = preview.split('@@')[0];
    say(sanitize(diff.trim()));
    const changes = [...diff.matchAll(/^\s*\+\s+([a-zA-Z0-9_.]+)\s+new (table|column)\s*$/gm)];
    const expected = [
      'flows',
      'members.first_name',
      'members.last_name',
      'members.username',
      'members.last_active',
      'members.tracks_sent',
    ];
    const n = Number(/Schema out of sync\s*—\s*(\d+)/.exec(diff)?.[1]);
    if (
      !n ||
      n !== changes.length ||
      changes.some(([, key]) => !expected.includes(key)) ||
      /Warning:/i.test(preview)
    )
      throw Error(
        'Unexpected schema changes. Review npx tgcloud migrate --local --dry-run. No changes applied.',
      );
  }
  say(
    'This updates the menus and handlers, adds profile fields and counts previously posted tracks. It does not import users or send a broadcast.',
  );
  if ((await ask('Type UPDATE for @' + bot + ' or press Return to exit: ')) !== 'UPDATE')
    return say('Cancelled.');
  say('1/3 · Applying additive database changes…');
  run('push', 'tgcloud/schema.js');
  if (!current(preview)) run('migrate', '--safe');
  if (!current(run('migrate', '--local', '--dry-run')))
    throw Error('Some fields are still pending. No new handlers were pushed.');
  say('2/3 · Publishing the bot screens…');
  run('push', ...appFiles);
  const pending = run('status');
  if (appFiles.some((path) => pending.includes(path)))
    throw Error('The bot files still differ. Review npx tgcloud status.');
  say('3/3 · Updating slash commands and activity counts…');
  const menus = run('run', 'tasks/menus', JSON.stringify({ bot }));
  if (!menus.includes('Menus verified for @' + bot))
    throw Error('Could not confirm the command menu.');
  const delivery = run('webhook');
  if (
    !/✓ in sync/.test(delivery) ||
    !delivery
      .split('\n')
      .some(
        (line) =>
          /allowed updates:/.test(line) &&
          /\bmessage\b/.test(line) &&
          /\bcallback_query\b/.test(line),
      )
  )
    throw Error('Menus are saved. Review npx tgcloud webhook privately before testing.');
  say('Updated @' + bot + '. Open its private chat, send /start, then try /admin.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ask = async (prompt) => {
    if (!process.stdin.isTTY) return '';
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return (await rl.question(prompt)).trim();
    } finally {
      rl.close();
    }
  };
  try {
    await upgrade({ ask });
  } catch (e) {
    console.error('Stopped. ' + sanitize(e.message));
    process.exitCode = 1;
  }
}
