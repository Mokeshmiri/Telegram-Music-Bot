import test from 'node:test';
import assert from 'node:assert/strict';
import { api, db, sql, messages, copies } from './mock.js';

await import('../tgcloud/schema.js');
const { default: setup } = await import('../tgcloud/tasks/setup.js');
const { default: message } = await import('../tgcloud/handlers/message.js');
const { default: callback } = await import('../tgcloud/handlers/callback_query.js');
const input = { owner: 101, destination: -1000000123456, bot: 'TestMusicBot' };
const title = 'Music / آهنگ 🎵';
const channel = { id: input.destination, type: 'channel', title };
const preview = () => setup({ ...input, preview: true });
const status = () =>
  db.get(
    sql`SELECT (SELECT count(*) FROM settings) as settings, (SELECT count(*) FROM members) as members, (SELECT count(*) FROM genres) as genres`,
  );
const none = async () =>
  assert.deepEqual({ ...(await status()) }, { settings: 0, members: 0, genres: 0 });
let owner = 'creator',
  canPost = true;
api.getChat = async () => channel;
api.getChatMember = async ({ user_id }) => {
  if (user_id === 850) return { status: 'administrator', can_post_messages: canPost };
  assert.equal(user_id, input.owner);
  return { status: owner };
};

test('channel preview displays the destination without writing data or posting', async () => {
  assert.equal(await preview(), 'GenreBotDestination/channel/' + encodeURIComponent(title));
  await none();
  assert.equal(messages.length + copies.length, 0);
});
test('channel requires bot posting rights, including after preview', async () => {
  await preview();
  canPost = false;
  await assert.rejects(setup(input), /Post Messages/);
  await assert.rejects(preview(), /Post Messages/);
  await none();
  canPost = true;
});
test('private, mismatched and direct-message destinations cannot be used', async () => {
  for (const chat of [
    { ...channel, type: 'private' },
    { ...channel, id: -1 },
    { ...channel, is_direct_messages: true },
  ]) {
    api.getChat = async () => chat;
    await assert.rejects(setup(input), /Unsupported destination/);
    await none();
  }
  api.getChat = async () => channel;
});
test('channel access does not bypass owner verification', async () => {
  owner = 'left';
  await assert.rejects(setup(input), /must belong/);
  await none();
  owner = 'creator';
});
test('channel setup enables admin and copies only a confirmed song to the right channel', async () => {
  const from = { id: input.owner, first_name: 'Tester' };
  const chat = { type: 'private', id: input.owner };
  const command = (text) => message({ from, chat, text });
  const press = (label) => {
    const data = messages
      .at(-1)
      .reply_markup.inline_keyboard.flat()
      .find((b) => b.text === label).callback_data;
    return callback({ from, message: { chat }, id: 'cb', data });
  };
  await command('/admin');
  assert.match(messages.at(-1).text, /Setup in progress/);
  await setup(input);
  await setup(input);
  assert.deepEqual({ ...(await status()) }, { settings: 1, members: 1, genres: 14 });
  await command('/admin');
  assert.match(messages.at(-1).text, /^Admin menu/);
  await message({ from, chat, message_id: 7, audio: { title: 'Sample', file_unique_id: 'demo' } });
  await press('#Chill');
  assert.equal(copies.length, 0);
  await press('Yes, forward it');
  assert.equal(copies.length, 1);
  assert.equal(copies[0].chat_id, channel.id);
});
