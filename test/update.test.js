import test from 'node:test';
import assert from 'node:assert/strict';
import { upgrade } from '../scripts/update.js';

const schema =
  'Schema out of sync — 2 changes:\n  +  flows  new table\n  +  members.first_name  new column\n@@ flows: new table @@';
const noChanges = 'No schema changes. Database is in sync';
function simulate({
  preview = schema,
  answer = 'UPDATE',
  identity = 'GenreBotCheck/TestMusicBot/ready',
  stuck = false,
  status = 'Linked to app0000 (saved)',
} = {}) {
  const calls = [],
    output = [];
  let migrated = false;
  const run = (...args) => {
    calls.push(args);
    if (args[0] === 'status') return status;
    if (args[0] === 'run')
      return args[1] === 'tasks/inspect' ? identity : 'Menus verified for @TestMusicBot';
    if (args[0] === 'migrate' && args.includes('--dry-run')) return migrated ? noChanges : preview;
    if (args[0] === 'migrate' && args.includes('--safe')) {
      migrated = !stuck;
      return 'OK';
    }
    if (args[0] === 'webhook')
      return 'url: https://telegram.invalid\nallowed updates: message, callback_query\n✓ in sync with your deployed handlers';
    if (args[0] === 'push') return 'OK';
    throw Error('Unexpected invocation');
  };
  return {
    calls,
    output,
    execute: () => upgrade({ run, ask: async () => answer, say: (x) => output.push(x) }),
  };
}
test('upgrades active bot with safe schema before handlers and registers command scopes', async () => {
  const x = simulate();
  await x.execute();
  const positions = x.calls.map((a) => a.slice(0, 2).join(' '));
  assert.ok(positions.indexOf('push tgcloud/schema.js') < positions.indexOf('migrate --safe'));
  assert.ok(positions.indexOf('migrate --safe') < positions.indexOf('push tgcloud/lib/access.js'));
  assert.ok(positions.includes('run tasks/menus'));
  assert.ok(!positions.includes('fetch'));
  assert.match(x.output.at(-1), /Updated @TestMusicBot/);
});
test('upgrade is restartable if all schema changes are already applied', async () => {
  const x = simulate({ preview: noChanges });
  await x.execute();
  assert.ok(!x.calls.some((a) => a.includes('--safe')));
});
test('rejects destructive changes and uninitialized bot, or cancels without writing', async () => {
  for (const args of [
    { preview: 'Schema out of sync — 1 changes:\n✗ members drop table' },
    { identity: 'GenreBotCheck/TestMusicBot/empty' },
  ]) {
    const x = simulate(args);
    await assert.rejects(x.execute());
    assert.ok(!x.calls.some((a) => a[0] === 'push'));
  }
  const x = simulate({ answer: '' });
  await x.execute();
  assert.ok(!x.calls.some((a) => a[0] === 'push'));
});
test('stops before deploying handlers when migration does not finish', async () => {
  const x = simulate({ stuck: true });
  await assert.rejects(x.execute());
  assert.equal(x.calls.filter((a) => a[0] === 'push').length, 1);
});
