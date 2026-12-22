// Run from the authenticated CLI only. No handler enqueues this task.
import { db, api } from 'sdk';
import { sql } from 'sdk/db';

const tags = [
  '#Chill',
  '#Latin',
  '#Dance',
  '#HipHop',
  '#HIGH_TEMPO',
  '#FA_VINTAGE',
  '#EN_VINTAGE',
  '#Birthday',
  '#AfterParty',
  '#Khaltoor',
  '#Arabic',
  '#Turki',
  '#Pop_Chosnale',
  '#Indian',
];
export default async function setup({ owner, destination, bot, members = [], preview = false }) {
  if (
    !Number.isSafeInteger(owner) ||
    owner <= 0 ||
    !Number.isSafeInteger(destination) ||
    destination >= 0 ||
    !Array.isArray(members) ||
    members.length > 50 ||
    members.some(
      (m) =>
        !Number.isSafeInteger(m.id) ||
        m.id <= 0 ||
        !/^(?:Unknown|\d{4}-\d{2}-\d{2})$/.test(m.since),
    )
  )
    throw Error('Invalid setup input');
  const me = await api.getMe();
  if (me.username !== bot) throw Error('Wrong bot. Verify CLI login.');
  let chat;
  try {
    chat = await api.getChat({ chat_id: destination });
  } catch {
    throw Error(
      'Cannot open this destination. Verify the ID and add the bot to the group or channel.',
    );
  }
  if (
    chat.id !== destination ||
    !['group', 'supergroup', 'channel'].includes(chat.type) ||
    chat.is_direct_messages
  ) {
    throw Error(
      'Unsupported destination (' +
        String(chat.type) +
        '). Use a group, supergroup or broadcast channel.',
    );
  }

  if (chat.type === 'channel') {
    let self;
    try {
      self = await api.getChatMember({ chat_id: destination, user_id: me.id });
    } catch {
      throw Error(
        'Channel detected. Add the bot as a channel administrator with Post Messages enabled.',
      );
    }
    if (self.status !== 'administrator' || self.can_post_messages !== true)
      throw Error(
        'Channel detected. Enable Post Messages for this bot in the channel administrator settings.',
      );
  }
  let membership;
  try {
    membership = await api.getChatMember({ chat_id: destination, user_id: owner });
  } catch {
    throw Error(
      'Cannot verify your membership in this ' +
        chat.type +
        '. Check the owner ID and bot administrator permissions.',
    );
  }
  if (!['member', 'administrator', 'creator'].includes(membership.status))
    throw Error(
      'The saved owner must belong to this ' + chat.type + '. Check your /id before retrying.',
    );

  // The read-only path never touches settings, users or genres. Repeat validation on the real run.
  if (preview) {
    if (!chat.title)
      throw Error('Telegram did not return a title. Verify the destination before retrying.');
    return 'GenreBotDestination/' + chat.type + '/' + encodeURIComponent(chat.title);
  }
  await db.run(
    sql`INSERT OR IGNORE INTO settings(id,owner,destination) VALUES(1,${owner},${destination})`,
  );
  const s = await db.get(sql`SELECT * FROM settings WHERE id=1`);
  if (s.owner !== owner || s.destination !== destination)
    throw Error('Settings already exist. Refusing to replace them.');
  await db.run(
    sql`INSERT OR IGNORE INTO members(id,role,since) VALUES(${owner},'owner',date('now'))`,
  );
  for (const tag of tags) await db.run(sql`INSERT OR IGNORE INTO genres(tag) VALUES(${tag})`);
  for (const m of members)
    await db.run(
      sql`INSERT OR IGNORE INTO members(id,role,since) VALUES(${m.id},'member',${m.since})`,
    );
  return await db.get(
    sql`SELECT count(*) AS active FROM members WHERE role IN ('member','admin','owner')`,
  );
}
