import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitize } from '../scripts/cli.js';
import { check } from '../scripts/check.js';
import { db, sql } from './mock.js';
await import('../tgcloud/schema.js');
const { default: inspect } = await import('../tgcloud/tasks/inspect.js');

function simulation({
  inputs = [],
  external = false,
  modified = false,
  failMigration = false,
  ready = false,
} = {}) {
  const calls = [],
    log = [];
  let schema = ready,
    delivery = ready;
  const run = (cmd, ...args) => {
    calls.push([cmd, ...args]);
    if (cmd === 'status')
      return modified
        ? 'Modified:'
        : ready
          ? 'Working directory clean.'
          : 'New (not yet deployed):\n tgcloud/schema.js\n tgcloud/handlers/message.js';
    if (cmd === 'webhook') {
      if (args[0] === 'sync') delivery = true;
      if (external) return 'url: https://external.invalid\nexpected url: https://telegram.invalid';
      return delivery
        ? 'url: https://telegram.invalid\nallowed updates: message, callback_query\n✓ in sync with your deployed handlers'
        : 'url: (none set)\nallowed updates: (none)\n✓ in sync with your deployed handlers';
    }
    if (cmd === 'migrate') {
      if (args.includes('--safe') && !failMigration) schema = true;
      return schema
        ? 'No schema changes. Database is in sync with your local tgcloud/schema.js.'
        : 'Schema out of sync — 1 change:\n + settings new table';
    }
    if (cmd === 'run') {
      return (
        '< GenreBotCheck/TestMusicBot/' +
        (ready ? 'ready' : schema ? 'empty' : 'unchecked') +
        '  14ms'
      );
    }
    return '';
  };
  return {
    calls,
    log,
    go: () =>
      check({
        run,
        ask: async () => inputs.shift() || '',
        say: (x) => log.push(x),
      }),
  };
}
test('inspection uses getMe and reads configuration only on request', async () => {
  assert.equal(await inspect({}), 'GenreBotCheck/TestMusicBot/unchecked');
  assert.equal(await inspect({ database: true }), 'GenreBotCheck/TestMusicBot/empty');
  await db.run(sql`INSERT INTO settings (id,owner,destination) VALUES(1,111,-222)`);
  assert.equal(await inspect({ database: true }), 'GenreBotCheck/TestMusicBot/incomplete');
  await db.run(sql`INSERT INTO members(id,role,since) VALUES(111,'owner','Unknown')`);
  await db.run(sql`INSERT INTO genres(tag) VALUES('#Dance')`);
  assert.equal(await inspect({ database: true }), 'GenreBotCheck/TestMusicBot/ready');
});
test('empty webhook in sync is still offline and checking alone deploys nothing', async () => {
  const s = simulation();
  await s.go();
  assert.ok(s.log.some((x) => x.includes('not ready')));
  assert.ok(
    !s.calls.some(
      (a) =>
        a.includes('sync') ||
        a.includes('push') ||
        a.includes('--safe') ||
        a.includes('tasks/setup'),
    ),
  );
});
test('activation applies schema before handlers and never discards pending updates', async () => {
  const s = simulation({ inputs: ['LIVE'] });
  await s.go();
  assert.deepEqual(
    s.calls.filter((a) => a[0] === 'push' || a.includes('sync') || a.includes('--safe')),
    [
      ['push', 'tgcloud/schema.js'],
      ['migrate', '--safe'],
      ['push', 'tgcloud/lib/', 'tgcloud/handlers/', 'tgcloud/tasks/broadcast.js'],
      ['webhook', 'sync'],
    ],
  );
  assert.ok(!s.calls.some(a => a.includes('tasks/setup')));
  assert.match(s.log.at(-1), /npm run configure/);
});
test('activation skips unconfirmed owner changes and is safe to repeat', async () => {
  for (const ready of [true, false]) {
    const s = simulation({ inputs: ['LIVE'], ready });
    await s.go();
    assert.ok(!s.calls.some((a) => a.includes('tasks/setup') && !JSON.parse(a[2]).preview));
    if (ready) assert.ok(!s.calls.some((a) => a.includes('push') || a.includes('sync')));
  }
});
test('external webhook, modified files or incomplete migration prevent switching delivery', async () => {
  for (const option of ['external', 'modified', 'failMigration']) {
    const s = simulation({ inputs: ['LIVE'], [option]: true });
    await assert.rejects(s.go());
    assert.ok(!s.calls.some((a) => a.includes('sync') || a.includes('tgcloud/handlers/')));
  }
});
test('redacts private details from diagnostic errors', () => {
  assert.doesNotMatch(
    sanitize('app123456:example 1234567 https://example.invalid/path'),
    /example|123456|path/,
  );
});

test('configuration previews the destination before any write and honors cancellation', async () => {
  const { configure } = await import('../scripts/configure.js');
  const { formatRunReturn } = await import('../node_modules/@tgcloud/cli/src/core/run-output.js');
  const { stripVTControlCharacters } = await import('node:util');
  for (const confirm of ['', 'IMPORT']) {
    const answers = ['@TestMusicBot', '101', '-222', '', confirm];
    const log = [], writes = [];
    await configure({
      prompt: async label => {
        if (label.includes('IMPORT')) assert.match(log[0], /channel "Music آهنگ"/);
        return answers.shift();
      },
      say: line => log.push(line),
      run: (cmd, task, json) => {
        assert.equal(cmd, 'run');
        assert.equal(task, 'tasks/setup');
        const input = JSON.parse(json);
        if (!input.preview) return writes.push(input);
        const title = encodeURIComponent('Music آهنگ\u001b[31m');
        return stripVTControlCharacters(formatRunReturn('GenreBotDestination/channel/' + title, 0.1));
      },
    });
    assert.deepEqual(writes, confirm ? [{ bot: 'TestMusicBot', owner: 101, destination: -222, members: [] }] : []);
  }
});
