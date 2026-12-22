import test from 'node:test';
import assert from 'node:assert/strict';
import { check, sanitize } from '../scripts/check.js';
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
    delivery = ready,
    owner = ready;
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
      if (args[0] === 'tasks/setup' && JSON.parse(args[1]).preview)
        return '< GenreBotDestination/channel/Club%20Music  20ms';
      if (args[0] === 'tasks/setup') owner = true;
      return (
        '< GenreBotCheck/TestMusicBot/' +
        (owner ? 'ready' : schema ? 'empty' : 'unchecked') +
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
        source: () => 'ADMIN_USER_ID = 111\nGROUP_CHAT_ID = -222\n',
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
  const s = simulation({ inputs: ['LIVE', 'OWNER'] });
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
  assert.deepEqual(JSON.parse(s.calls.filter((a) => a[1] === 'tasks/setup').at(-1)[2]), {
    owner: 111,
    destination: -222,
    bot: 'TestMusicBot',
  });
  assert.ok(s.log.some((line) => line.includes('channel "Club Music"')));
  assert.match(s.log.at(-1), /verified/);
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

test('existing deployment retries only owner setup with the actual CLI return format', async () => {
  const { formatRunReturn } = await import('../node_modules/@tgcloud/cli/src/core/run-output.js');
  const { stripVTControlCharacters } = await import('node:util');
  const out = (value) => stripVTControlCharacters(formatRunReturn(value, 0.095));
  const history = [];
  const title = 'Private music / آهنگ 🎵';
  let configured = false;
  await check({
    source: () => 'ADMIN_USER_ID = 101\nGROUP_CHAT_ID = -1000000123456\n',
    say: (text) => history.push(text),
    ask: async (prompt) => {
      assert.match(prompt, /OWNER/);
      assert.ok(history.some((s) => s.includes(title)));
      return 'OWNER';
    },
    run: (cmd, ...args) => {
      if (cmd === 'fetch') return '';
      if (cmd === 'status')
        return 'New (not yet deployed):\n  tgcloud/tasks/setup.js\n  tgcloud/tasks/inspect.js';
      if (cmd === 'webhook' && !args.length)
        return 'url: https://telegram.invalid\nallowed updates: message, callback_query\n✓ in sync with your deployed handlers';
      if (cmd === 'migrate' && args.includes('--dry-run'))
        return 'No schema changes. Database is in sync with your local tgcloud/schema.js.';
      if (cmd === 'run' && args[0] === 'tasks/inspect')
        return out('GenreBotCheck/TestMusicBot/' + (configured ? 'ready' : 'empty'));
      if (cmd === 'run' && args[0] === 'tasks/setup') {
        const input = JSON.parse(args[1]);
        if (input.preview) return out('GenreBotDestination/channel/' + encodeURIComponent(title));
        assert.equal(input.destination, -1000000123456);
        assert.equal(input.owner, 101);
        configured = true;
        return out({ active: 1 });
      }
      throw Error('Unexpected change to live delivery or database: ' + cmd);
    },
  });
  assert.match(history.at(-1), /Owner setup verified/);
});
