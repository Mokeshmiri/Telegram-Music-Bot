import test from 'node:test';
import assert from 'node:assert/strict';
import { api, db, sql, messages, copies, queue } from './mock.js';
await import('../tgcloud/schema.js');
const { default: setup } = await import('../tgcloud/tasks/setup.js');
const { default: message } = await import('../tgcloud/handlers/message.js');
const { default: callback } = await import('../tgcloud/handlers/callback_query.js');
const { default: menus } = await import('../tgcloud/tasks/menus.js');
const { member } = await import('../tgcloud/lib/common.js');
const scopes = new Map(),
  menuButtons = [];
api.setMyCommands = async ({ scope, commands }) => scopes.set(JSON.stringify(scope), commands);
api.getMyCommands = async ({ scope }) => scopes.get(JSON.stringify(scope)) || [];
api.deleteMyCommands = async ({ scope }) => scopes.delete(JSON.stringify(scope));
api.setChatMenuButton = async (p) => menuButtons.push(p);
api.editMessageText = async (p) => {
  messages.push(p);
  return true;
};
const who = (id, extra = {}) => ({
  id,
  first_name: 'First' + id,
  last_name: 'Last' + id,
  username: 'person' + id,
  ...extra,
});
const chat = (id) => ({ id, type: 'private' });
const say = (id, text, extra = {}) => message({ chat: chat(id), from: who(id), text, ...extra });
const tap = (id, data) =>
  callback({ id: 'cb', from: who(id), message: { chat: chat(id), message_id: 7 }, data });
const last = () => messages.at(-1);
const key = (label) =>
  last()
    .reply_markup.inline_keyboard.flat()
    .find((b) => b.text === label).callback_data;
await setup({
  owner: 1,
  destination: -5,
  bot: 'TestMusicBot',
  members: [{ id: 2, since: '2024-01-02' }],
});
api.getChat = async ({ chat_id }) =>
  chat_id > 0
    ? { id: chat_id, type: 'private', ...who(chat_id) }
    : { id: chat_id, type: 'supergroup', title: 'Test' };

test('sets slash commands with owner scope, persistent home key, edits existing menu', async () => {
  assert.match(await menus({ bot: 'TestMusicBot' }), /Menus verified/);
  assert.equal(menuButtons[0].chat_id, 1);
  const keys = (scope) => scopes.get(JSON.stringify(scope)).map((c) => c.command);
  assert.ok(keys({ type: 'chat', chat_id: 1 }).includes('admin'));
  assert.ok(keys({ type: 'chat', chat_id: 1 }).includes('broadcast'));
  assert.ok(!keys({ type: 'all_private_chats' }).includes('admin'));
  await say(1, '/start');
  assert.ok(messages.at(-2).reply_markup.keyboard[0].includes('⚙ Admin'));
  await tap(1, key('⚙  Admin menu'));
  assert.equal(last().message_id, 7);
  assert.match(last().text, /Admin menu/);
  await say(2, '/start');
  assert.ok(!messages.at(-2).reply_markup.keyboard[0].includes('⚙ Admin'));
});
test('broadcast wizard edits text, expires, rejects strangers, and queues only on send', async () => {
  await say(1, '/admin');
  await tap(1, key('Broadcast'));
  await say(1, 'First draft');
  assert.match(last().text, /2 active accounts/);
  assert.equal(queue.length, 0);
  const old = key('Send to everyone');
  await tap(1, key('Edit'));
  await say(1, 'Second draft');
  const discard = key('Cancel');
  const next = key('Send to everyone');
  await tap(1, old);
  assert.equal(queue.length, 0);
  await tap(2, next);
  assert.equal(queue.length, 0);
  await tap(1, discard);
  await tap(1, next);
  assert.equal(queue.length, 0);
  await tap(1, 'broadcast');
  await say(1, 'Expired draft');
  const expired = key('Send to everyone');
  await db.run(sql`UPDATE notices SET expires=0 WHERE state='draft'`);
  await tap(1, expired);
  assert.equal(queue.length, 0);
  await tap(1, 'broadcast');
  await say(1, 'Final draft');
  const confirm = key('Send to everyone');
  await Promise.all([tap(1, confirm), tap(1, confirm)]);
  assert.equal(queue.length, 1);
});
test('new member picker uses a matching request and requires explicit confirmation', async () => {
  await say(1, '/add_user');
  await tap(1, key('Choose on Telegram'));
  const requestId = last().reply_markup.keyboard[0][0].request_users.request_id;
  const payload = {
    users: [{ user_id: 30, first_name: 'New', last_name: 'Person', username: 'newperson' }],
  };
  await say(1, '', { users_shared: { request_id: requestId ^ 1, ...payload } });
  assert.equal(await member(30), undefined);
  await say(1, '', { users_shared: { request_id: requestId, ...payload } });
  assert.match(last().text, /New Person/);
  const confirm = key('Add member');
  await tap(2, confirm);
  assert.equal(await member(30), undefined);
  await tap(1, confirm);
  await tap(1, confirm);
  const m = await member(30);
  assert.equal(m.role, 'member');
  assert.equal(m.first_name, 'New');
  assert.equal(m.last_name, 'Person');
  assert.equal(m.username, 'newperson');
  assert.equal(m.interactions, 0);
});
test('finds known usernames only if Telegram still confirms ownership', async () => {
  await say(40, '/start');
  await tap(40, key('Request access'));
  await say(1, '/add_user');
  await say(1, '@PERSON40');
  assert.match(last().text, /@person40/);
  await tap(1, key('Approve'));
  assert.equal((await member(40)).role, 'member');
  const getChat = api.getChat;
  try {
    api.getChat = async (p) => ({ ...(await getChat(p)), username: 'renamed' });
    await say(1, '/add_user @person40');
    assert.match(last().text, /couldn’t verify/);
  } finally {
    api.getChat = getChat;
  }
  await say(1, '/add_user @unknown');
  assert.match(last().text, /Choose the person/);
});
test('numeric lookup, stale picker and forwarding; name and activity update from authentic user data', async () => {
  await say(1, '/add_user');
  await say(1, '55');
  assert.match(last().text, /First55 Last55/);
  const stale = key('Add member');
  await say(1, '/cancel');
  await tap(1, stale);
  assert.equal(await member(55), undefined);
  await say(1, '/add_user');
  await say(1, '', { forward_origin: { type: 'user', sender_user: who(55) } });
  await tap(1, key('Add member'));
  await say(55, '/start', {
    from: who(55, { first_name: 'Updated', last_name: 'Name', username: undefined }),
  });
  const m = await member(55);
  assert.equal(m.first_name, 'Updated');
  assert.equal(m.last_name, 'Name');
  assert.equal(m.username, '');
  assert.ok(m.last_active > 0);
  assert.equal(m.interactions, 1);
});
test('profile counts confirmed tracks and activity; migration reconciles past posts', async () => {
  await say(2, '', { message_id: 300, audio: { file_unique_id: 'song300', title: 'Song title' } });
  const initial = await member(2);
  assert.equal(initial.tracks_sent, 0);
  await tap(2, key('#Chill'));
  assert.equal((await member(2)).tracks_sent, 0);
  const send = key('Yes, forward it');
  await tap(2, send);
  await tap(2, send);
  assert.equal(copies.length, 1);
  assert.equal((await member(2)).tracks_sent, 1);
  await say(2, '/profile');
  assert.match(last().text, /Tracks posted  1/);
  assert.match(last().text, /Joined  2024-01-02/);
  assert.ok((await member(2)).interactions > initial.interactions);
  await say(2, '/tracks');
  assert.match(last().text, /Song title/);
  await db.run(sql`UPDATE members SET tracks_sent=0 WHERE id=2`);
  await menus({ bot: 'TestMusicBot' });
  assert.equal((await member(2)).tracks_sent, 1);
  await say(1, '/list_users');
  await tap(1, key('Find a member'));
  await say(1, 'person2');
  await tap(1, last().reply_markup.inline_keyboard[0][0].callback_data);
  assert.match(last().text, /Tracks posted  1/);
  await tap(1, key('Make admin'));
  await tap(1, key('Confirm'));
  assert.ok(
    scopes.get(JSON.stringify({ type: 'chat', chat_id: 2 })).some((c) => c.command === 'admin'),
  );
  await tap(1, 'person:2');
  await tap(1, key('Demote to member'));
  await tap(1, key('Confirm'));
  assert.ok(!scopes.has(JSON.stringify({ type: 'chat', chat_id: 2 })));
});

test('home and about use the linked bot display name', async () => {
  const original = api.getMe;
  try {
    api.getMe = async () => ({ id: 850, username: 'TestMusicBot', first_name: 'Demo Music' });
    await say(1, '/menu');
    assert.match(last().text, /Demo Music/);
    await say(1, '/about');
    assert.match(last().text, /Demo Music/);
  } finally {
    api.getMe = original;
  }
});
