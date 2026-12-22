import test from 'node:test';
import assert from 'node:assert/strict';
import { recover, directCheck } from '../scripts/recover.js';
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
const direct = async () => ({status:200,json:async()=>({ok:true,result:{is_bot:true,username:'DemoBot'}})});
async function simulate(ids, state, request = direct) {
  const output = [], calls = [];
  await recover('@DemoBot', {
    run: (...args) => {
      calls.push(args);
      if (args[0]==='run') return 'GenreBotHealth/ready/' + ids.shift();
      if (args[0]==='webhook' && args[1]==='sync') state=healthy;
      return state;
    },
    ask:async()=> '123:test_secret', request, say:x=>output.push(x),
  });
  assert.doesNotMatch(JSON.stringify({calls,output}), /test_secret|example.invalid/);
  return {calls, summary:output.at(-1)};
}
test('distinguishes runtime authorization failure without touching the webhook',async()=>{
  const x = await simulate(['401','401'],healthy);
  assert.match(x.summary, /BotSupport/);
  assert.ok(x.calls.every(c=>c[0]==='run'));
});
test('syncs missing delivery only after recovery and preserves pending updates',async()=>{
  const x = await simulate(['401','demobot'],'url: (none set)\nexpected url: https://example.invalid');
  assert.match(x.summary,/Delivery ready/);
  assert.deepEqual(x.calls.slice(-3),[['webhook'],['webhook','sync'],['webhook']]);
});
test('does not replace another webhook or touch an unverified or healthy bot',async()=>{
  for (const [ids,status] of [[['otherbot'],healthy],[['demobot'],healthy],
    [['demobot'],'url: https://example.invalid\nexpected url: https://example.invalid/other'],
    [['demobot'],'unknown']]) {
    const x = await simulate(ids,status);
    assert.ok(!x.calls.some(c=>c.includes('sync')));
  }
});
test('direct API diagnostics suppress secrets and decline CLI tokens', async()=>{
  assert.equal(await directCheck('app123:fake','demobot',direct),'wrong format');
  assert.equal(await directCheck('123:fake','demobot',async()=>{throw Error('fake');}),'network error');
  assert.equal(await directCheck('123:fake','demobot',async()=>({status:401})),'HTTP 401');
  assert.equal(await directCheck('123:fake','otherbot',direct),'different bot');
  const x = await simulate(['401'],healthy,async()=>({status:401}));
  assert.equal(x.calls.length,1);
});
