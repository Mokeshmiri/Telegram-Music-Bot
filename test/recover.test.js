import test from 'node:test';
import assert from 'node:assert/strict';
import { recover } from '../scripts/recover.js';
import { api, db, sql } from './mock.js';
await import('../tgcloud/schema.js');
const {default:inspect} = await import('../tgcloud/tasks/inspect.js');

test('database check remains available during a Bot API 401', async () => {
  const saved = api.getMe;
  try {
    api.getMe = async () => { throw { code: 401 }; };
    assert.equal(await inspect({health:true}), 'GenreBotHealth/incomplete/401');
    await db.run(sql`INSERT INTO members(id,role,since) VALUES(1,'owner','Unknown')`);
    await db.run(sql`INSERT INTO settings(id,owner,destination) VALUES(1,1,-5)`);
    await db.run(sql`INSERT INTO genres(tag) VALUES('#Test')`);
    assert.equal(await inspect({health:true}), 'GenreBotHealth/ready/401');
  } finally { api.getMe = saved; }
});

const healthy = 'url: https://example.invalid/private\nallowed updates: message, callback_query\n✓ in sync with your deployed handlers';
const empty = 'url: (none set)\nexpected url: https://example.invalid/private';

function simulate(identity, status, after = healthy) {
  const calls = [], output = [];
  const ok = recover('@DemoBot', {
    run: (...args) => {
      calls.push(args);
      if (args[0] === 'run') return 'GenreBotHealth/' + identity;
      if (args[1] === 'sync') status = after;
      return status;
    },
    say: line => output.push(line),
  });
  assert.doesNotMatch(output.join(' '), /example.invalid/);
  return { ok, calls, summary: output.at(-1) };
}

test('runtime 401 stops before webhook inspection without a credential prompt', () => {
  const result = simulate('ready/401', healthy);
  assert.equal(result.ok, false);
  assert.match(result.summary, /Serverless getMe = 401/);
  assert.deepEqual(result.calls, [['run', 'tasks/inspect', '{"health":true}']]);
});

test('missing delivery is restored and rechecked without dropping updates', () => {
  const result = simulate('ready/DemoBot', empty);
  assert.equal(result.ok, true);
  assert.deepEqual(result.calls.slice(1), [['webhook'], ['webhook', 'sync'], ['webhook']]);
  assert.equal(simulate('ready/DemoBot', empty, empty).ok, false);
});

test('healthy bot needs no writes and incomplete or external setups are left alone', () => {
  for (const [identity, status, ok] of [
    ['ready/otherbot', healthy, false],
    ['incomplete/DemoBot', healthy, false],
    ['ready/DemoBot', healthy, true],
    ['ready/DemoBot', healthy + '\nexpected url: https://example.invalid/other', false],
    ['ready/DemoBot', 'url: https://example.invalid/unknown', false],
    ['ready/DemoBot', 'unknown', false],
  ]) {
    const result = simulate(identity, status);
    assert.equal(result.ok, ok);
    assert.ok(!result.calls.some(c => c.includes('sync')));
  }
});

test('recovery distinguishes absent credentials and redacts CLI exceptions', () => {
  for (const error of ['No CLI access token', 'Unauthorized', 'timeout']) {
    const log = [];
    assert.equal(recover('@DemoBot', {
      run: () => { throw Error(error + ' private-detail'); },
      say: line => log.push(line),
    }), false);
    assert.doesNotMatch(log.join(' '), /private-detail/);
    if (error === 'No CLI access token') assert.match(log[0], /login/);
  }
});
