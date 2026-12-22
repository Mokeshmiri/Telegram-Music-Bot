import test from 'node:test';
import assert from 'node:assert/strict';
import { api, db, sql, messages, copies, queue } from './mock.js';
await import('../tgcloud/schema.js');
const { default: setup } = await import('../tgcloud/tasks/setup.js');
const { default: message } = await import('../tgcloud/handlers/message.js');
const { default: callback } = await import('../tgcloud/handlers/callback_query.js');
const { default: broadcast } = await import('../tgcloud/tasks/broadcast.js');
const { member } = await import('../tgcloud/lib/common.js');
const who = (id) => ({ id, first_name: "O'Neil" });
const chat = (id) => ({ id, type: 'private' });
const say = (id, text) => message({ chat: chat(id), from: who(id), text });
const tap = (id, data) => callback({ id: 'cb', from: who(id), message: { chat: chat(id) }, data });
const audio = (id, mid) =>
  message({
    from: who(id),
    chat: chat(id),
    message_id: mid,
    audio: { file_unique_id: 't' + mid, title: 'Song ' + mid },
  });
const last = () => messages.at(-1);
const key = (label) =>
  last()
    .reply_markup.inline_keyboard.flat()
    .find((x) => x.text === label).callback_data;
const seed = {
  owner: 1,
  bot: 'TestMusicBot',
  destination: -5,
  members: [{ id: 2, since: 'Unknown' }],
};

test('setup rejects wrong bot, refuses owner replacement and can be repeated', async () => {
  await say(8, '/start');
  assert.match(last().text, /Setup/);
  await assert.rejects(setup({ ...seed, bot: 'WrongBot' }));
  await setup(seed);
  await setup(seed);
  await assert.rejects(setup({ ...seed, owner: 3 }));
  assert.equal((await db.all(sql`SELECT * FROM genres`)).length, 14);
  assert.equal((await member(2)).since, 'Unknown');
});
test('request, approve, reject stale taps and prevent self-promotion', async () => {
  await say(3, '/start');
  await tap(3, key('Request access'));
  await tap(3, 'request');
  assert.equal((await member(3)).role, 'pending');
  await tap(1, 'person:3');
  const approve = key('Approve');
  await tap(2, approve);
  assert.equal((await member(3)).role, 'pending');
  await tap(1, approve);
  await tap(1, approve);
  assert.equal((await member(3)).role, 'member');
  await tap(3, 'yes:promote:3:2');
  assert.equal((await member(3)).role, 'member');
  await say(1, '/remove_user 1');
  assert.equal((await member(1)).role, 'owner');
  await say(1, '/admin');
  await tap(1, key('Members'));
  assert.ok(last().reply_markup.inline_keyboard.length >= 4);
});
test('two pending songs stay separate, old confirmations and double clicks are safe', async () => {
  await audio(2, 11);
  const first = key('#Chill');
  await audio(2, 12);
  const second = key('#Latin');
  await tap(2, first);
  const confirm = key('Yes, forward it');
  await tap(3, confirm);
  assert.equal(copies.length, 0);
  await Promise.all([tap(2, confirm), tap(2, confirm)]);
  assert.equal(copies.length, 1);
  assert.equal(copies[0].caption, "#Chill\nSender: O'Neil");
  assert.equal(copies[0].message_id, 11);
  assert.equal(copies[0].chat_id, -5);
  await tap(2, second);
  const old = key('Yes, forward it');
  await tap(2, key('Choose again'));
  await tap(2, key('#Indian'));
  const current = key('Yes, forward it');
  await tap(2, old);
  assert.equal(copies.length, 1);
  await tap(2, current);
  assert.equal(copies.at(-1).message_id, 12);
  await audio(3, 11);
  await tap(3, key('#Latin'));
  assert.match(last().text, /already/);
  await tap(3, key('Cancel'));
});
test('revocation survives setup and invalidates outstanding uploads after restore', async () => {
  await audio(3, 19);
  await tap(3, key('#Birthday'));
  const confirm = key('Yes, forward it');
  await say(1, '/remove_user 3');
  await tap(1, key('Remove member'));
  await tap(1, key('Confirm'));
  await tap(3, confirm);
  await setup({ ...seed, members: [{ id: 3, since: '2024-01-01' }] });
  assert.equal((await member(3)).role, 'blocked');
  await say(1, '/add_user 3');
  await tap(1, key('Restore access'));
  await tap(1, key('Confirm'));
  await tap(3, confirm);
  assert.equal(copies.length, 2);
});
test('single use invitations, expiration and invalidation on admin demotion', async () => {
  await say(1, '/invite');
  const link = '/start ' + last().text.split('?start=')[1];
  await say(4, link);
  await say(5, link);
  assert.equal((await member(4)).role, 'member');
  assert.ok(!(await member(5)));
  await say(1, '/invite');
  const expired = '/start ' + last().text.split('?start=')[1];
  await db.run(sql`UPDATE invites SET expires=0`);
  await say(5, expired);
  assert.ok(!(await member(5)));
  await tap(1, 'person:4');
  await tap(1, key('Make admin'));
  await tap(1, key('Confirm'));
  await say(4, '/invite');
  const invalid = '/start ' + last().text.split('?start=')[1];
  await tap(4, 'yes:demote:4:2');
  assert.equal((await member(4)).role, 'admin');
  await tap(1, 'person:4');
  await tap(1, key('Demote to member'));
  await tap(1, key('Confirm'));
  await say(5, invalid);
  assert.ok(!(await member(5)));
});
test('private chat boundary and genre controls', async () => {
  const n = messages.length;
  await message({ chat: { id: -5, type: 'group' }, from: who(1), text: '/admin' });
  await callback({ from: who(1), message: { chat: chat(2) }, data: 'panel' });
  assert.equal(messages.length, n);
  await say(2, '/genre_add #Rock');
  assert.equal((await db.all(sql`SELECT * FROM genres`)).length, 14);
  await say(1, '/genre_add #Rock');
  await audio(2, 20);
  await tap(2, key('#Rock'));
  const confirm = key('Yes, forward it');
  await say(1, '/genre_off #Rock');
  await tap(2, confirm);
  assert.equal(copies.length, 2);
});
test('destination changes require owner confirmation and expire old uploads', async () => {
  await audio(2, 21);
  await tap(2, key('#Turki'));
  const old = key('Yes, forward it');
  await say(1, '/set_group -50');
  const change = key('Confirm group');
  await tap(2, change);
  await tap(1, change);
  await tap(2, old);
  assert.equal(copies.length, 2);
  await audio(2, 22);
  await tap(2, key('#Turki'));
  await tap(2, key('Yes, forward it'));
  assert.equal(copies.at(-1).chat_id, -50);
});
test('ambiguous API errors do not cause duplicate posts, definite rejections can retry', async () => {
  const original = api.copyMessage;
  try {
    for (const code of [500, 403]) {
      await audio(2, code);
      await tap(2, key('#Dance'));
      const c = key('Yes, forward it');
      api.copyMessage = async () => {
        throw { code };
      };
      await tap(2, c);
      api.copyMessage = original;
      const before = copies.length;
      await tap(2, c);
      assert.equal(copies.length, before + (code === 403 ? 1 : 0));
    }
  } finally {
    api.copyMessage = original;
  }
});
test('broadcast requires owner preview, supports cancellation and queues only once', async () => {
  await say(1, '/broadcast one');
  const discarded = key('Send to everyone');
  await tap(1, key('Cancel'));
  await tap(1, discarded);
  assert.equal(queue.length, 0);
  await say(1, '/broadcast two');
  const confirm = key('Send to everyone');
  await tap(2, confirm);
  assert.equal(queue.length, 0);
  await tap(1, confirm);
  await tap(1, confirm);
  assert.equal(queue.length, 1);
  await broadcast(queue[0][1]);
  assert.equal(messages.filter((x) => x.text === 'two').length, 4);
  await say(1, '/report');
  assert.match(last().text, /4 sent/);
});

test('group discovery goes only to the requesting user and only for this bot', async () => {
  const n = messages.length;
  const group = { chat: { type: 'group', title: 'Private', id: -57 }, from: who(1) };
  await message({ ...group, text: '/groupid@OtherBot' });
  assert.equal(messages.length, n);
  await message({ ...group, text: '/groupid@TestMusicBot' });
  assert.equal(messages.length, n + 1);
  assert.equal(last().chat_id, 1);
  assert.match(last().text, /-57/);
});
test('direct additions, declined requests and owner-only numeric role controls', async () => {
  await say(1, '/add_user 51');
  assert.ok(!(await member(51)));
  await tap(1, key('Add member'));
  assert.equal((await member(51)).role, 'member');
  await say(52, '/start');
  await tap(52, 'request');
  await tap(1, 'person:52');
  await tap(1, key('Decline'));
  assert.equal((await member(52)).role, 'blocked');
  await tap(52, 'request');
  assert.equal((await member(52)).role, 'blocked');
  await tap(1, 'yes:remove:1:1');
  assert.equal((await member(1)).role, 'owner');
});
