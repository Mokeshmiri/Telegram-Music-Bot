import { db } from 'sdk';
import { api } from './telegram.js';
import { sql } from 'sdk/db';
import { admin, button as b, member, stale, log } from './common.js';
import { view, identity, clean, back, startFlow, takeFlow, keyboardHome, menuKey } from './ui.js';
import { person } from './access.js';

const positive = (id) => Number.isSafeInteger(id) && id > 0 && id < 2 ** 52;
const retry = [
  [b('Choose on Telegram', 'choose', 'primary')],
  [b('Try another ID', 'add'), b('Invite instead', 'invite')],
  back,
];

export async function beginAdd(m, picker = false) {
  const nonce = await startFlow(m, 'add');
  if (picker)
    return api.sendMessage({
      chat_id: m.id,
      text: 'Select one person below or send their Telegram ID. You can review before adding.',
      reply_markup: {
        keyboard: [
          [
            {
              text: 'Choose a person',
              request_users: {
                request_id: nonce,
                user_is_bot: false,
                max_quantity: 1,
                request_name: true,
                request_username: true,
              },
            },
          ],
          [menuKey],
        ],
        one_time_keyboard: true,
        resize_keyboard: true,
      },
    });
  return view(
    m,
    'Add a member\n\nSend a numeric ID, a known @username, or forward a message from the person. You can also choose someone directly in Telegram.',
    [
      [b('Choose on Telegram', 'choose', 'primary')],
      [b('Create invitation', 'invite'), b('Cancel', 'panel')],
    ],
  );
}
async function liveUser(id) {
  try {
    const c = await api.getChat({ chat_id: id });
    return c.id === id && c.type === 'private' ? c : null;
  } catch {
    return null;
  }
}
async function byHandle(handle) {
  const matches = await db.all(sql`SELECT id FROM members WHERE lower(username)=${handle} LIMIT 5`);
  for (const x of matches) {
    const current = await liveUser(x.id);
    if (current?.username?.toLowerCase() === handle) return current;
  }
  return null;
}
export async function candidate(m, msg, flow) {
  let user = null,
    id;
  const text = msg.text?.trim() || '';
  if (msg.users_shared) {
    const shared = msg.users_shared;
    if (!flow || shared.request_id !== flow.nonce || shared.users.length !== 1)
      return view(m, 'Selection expired. Please choose again.', retry);
    const x = shared.users[0];
    user = { ...x, id: x.user_id };
    await keyboardHome(m, 'Selection received.');
  } else if (msg.forward_origin || msg.forward_from) {
    user = msg.forward_origin?.sender_user || msg.forward_from;
    if (!user || user.is_bot)
      return view(
        m,
        'Telegram hid the sender or the sender is not a person. Please use the picker.',
        retry,
      );
  } else if (/^@[a-zA-Z0-9_]{1,32}$/.test(text)) {
    user = await byHandle(text.slice(1).toLowerCase());
    if (!user)
      return view(
        m,
        'I couldn’t verify that username. Choose the person directly or ask them to request access with /start.',
        retry,
      );
  } else if (/^[1-9]\d{0,15}$/.test(text) && positive(Number(text))) {
    id = Number(text);
    user = await liveUser(id);
  } else return view(m, 'Use a positive Telegram ID, @username or the person picker.', retry);
  id = user?.id ?? id;
  if (!positive(id) || user?.is_bot) return view(m, 'Select a valid Telegram user.', retry);
  if (await member(id)) return person(m, id);
  const x = identity(user || {});
  const nonce = await startFlow(m, 'grant', { id, ...x });
  const title =
    [x.first_name, x.last_name].filter(Boolean).join(' ') ||
    'Name unavailable · verify the ID carefully';
  return view(
    m,
    [
      'Add this member?',
      '',
      title,
      x.username ? '@' + x.username : '',
      'ID  ' + id,
      '',
      'They can submit tracks. This does not add them to the channel.',
    ]
      .filter((t) => t !== '')
      .join('\n'),
    [[b('Add member', 'grant:' + nonce, 'success'), b('Cancel', 'panel')]],
  );
}
export async function grant(m, nonce) {
  if (!admin(m)) return;
  const claimed = await takeFlow(m, 'grant', nonce);
  if (!claimed) return view(m, stale, [back]);
  const x = JSON.parse(claimed.payload);
  const fullName = [x.first_name, x.last_name].filter(Boolean).join(' ');
  const result =
    await db.run(sql`INSERT OR IGNORE INTO members(id,role,since,name,first_name,last_name,username)
 SELECT ${x.id},'member',date('now'),${fullName},${x.first_name},${x.last_name},${x.username}
 WHERE EXISTS(SELECT 1 FROM members WHERE id=${m.id} AND version=${m.version} AND role IN ('admin','owner'))`);
  if (!result.rowsAffected) return person(m, x.id);
  await log(m.id, 'added ' + x.id);
  return view(m, (fullName || x.id) + ' added. They can now open the bot and send /start.', [
    [b('View profile', 'person:' + x.id), b('Add another', 'add')],
    back,
  ]);
}
export async function search(m, term) {
  const q = clean(term).replace(/^@/, '').toLowerCase();
  if (!q) return view(m, 'Send a name, username or ID.', [[b('Try again', 'search')], back]);
  const results = await db.all(sql`SELECT * FROM members WHERE CAST(id AS TEXT)=${q}
 OR instr(lower(coalesce(username,'')),${q})>0 OR instr(lower(name),${q})>0
 ORDER BY name COLLATE NOCASE,id LIMIT 11`);
  const rows = results
    .slice(0, 10)
    .map((x) => [
      b(
        (clean(x.name) || 'Member').slice(0, 24) + ' · ' + (x.username ? '@' + x.username : x.id),
        'person:' + x.id,
      ),
    ]);
  return view(
    m,
    results.length > 10
      ? 'First 10 matches. Narrow your search for more.'
      : results.length
        ? 'Choose a profile.'
        : 'No member matched.',
    [...rows, [b('Search again', 'search'), b('Add member', 'add')], back],
  );
}
