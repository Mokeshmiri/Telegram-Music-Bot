import { db } from 'sdk';
import { api } from './telegram.js';
import { sql } from 'sdk/db';
import { button as b, send, admin, name } from './common.js';

export const back = [b('‹ Admin', 'panel'), b('⌂ Home', 'home')];
export const homeRow = [b('⌂ Home', 'home')];
export const cancelRow = [b('Cancel', 'cancelInput', 'danger')];
export const menuKey = '🏠 Main menu';
export const adminKey = '⚙ Admin';
export const clean = (v) =>
  (v ?? '')
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ')
    .trim()
    .slice(0, 100);
export const identity = (u) => ({
  first_name: clean(u.first_name),
  last_name: clean(u.last_name),
  username: /^[a-zA-Z0-9_]{1,32}$/.test(u.username || '') ? u.username : '',
});

export async function view(m, text, rows = []) {
  if (m.screen) {
    try {
      return await api.editMessageText({
        chat_id: m.id,
        message_id: m.screen,
        text,
        link_preview_options: { is_disabled: true },
        reply_markup: { inline_keyboard: rows },
      });
    } catch (e) {
      if (/not modified/i.test(e.description || '')) return;
      if (e.code !== 400) throw e;
    }
  }
  return send(m.id, text, rows);
}
export function keyboardHome(m, text) {
  return api.sendMessage({
    chat_id: m.id,
    text,
    reply_markup: {
      resize_keyboard: true,
      is_persistent: true,
      keyboard: [[menuKey, ...(admin(m) ? [adminKey] : [])]],
      input_field_placeholder: 'Send a track or open the menu',
    },
  });
}
// Use the linked bot's Telegram display name so no production identity is committed.
export async function botTitle() {
  try {
    const me = await api.getMe();
    return clean(me.first_name) || 'Music Bot';
  } catch {
    return 'Music Bot';
  }
}
export async function home(m) {
  return view(m, '🎧  ' + (await botTitle()) + '\n\nSend an audio track or choose what you want to do.', [
    [b('♫  Submit a track', 'upload', 'primary')],
    [b('My profile', 'me'), b('My tracks', 'tracks:0')],
    [b('Browse genres', 'browse'), b('Help', 'help')],
    ...(admin(m) ? [[b('⚙  Admin menu', 'panel')]] : []),
  ]);
}
export function help(m) {
  return view(
    m,
    'How to share music\n\n1. Send an audio file here.\n2. Pick a genre and check the track.\n3. Confirm to post it with your name in the channel.\n\nUse /cancel to leave a prompt or /menu to return home.' +
      (admin(m) ? '\n\nOpen /admin to manage the bot.' : ''),
    [homeRow],
  );
}

export async function activity(m, u) {
  const x = identity(u);
  const updated =
    await db.run(sql`UPDATE members SET first_name=${x.first_name},last_name=${x.last_name},
   username=${x.username},name=${name({ ...x, id: u.id })},last_active=unixepoch(),interactions=interactions+1
   WHERE id=${m.id} AND version=${m.version} RETURNING *`);
  return updated.rows[0];
}
export async function startFlow(m, step, payload = null) {
  const result = await db.run(sql`INSERT INTO flows(uid,version,step,nonce,payload,expires)
 VALUES(${m.id},${m.version},${step},(random() & 2147483647),${payload ? JSON.stringify(payload) : null},unixepoch()+600)
 ON CONFLICT(uid) DO UPDATE SET version=excluded.version,step=excluded.step,nonce=excluded.nonce,
 payload=excluded.payload,expires=excluded.expires RETURNING nonce`);
  return result.rows[0].nonce;
}
export async function getFlow(m) {
  return db.get(
    sql`SELECT * FROM flows WHERE uid=${m.id} AND version=${m.version} AND expires>unixepoch()`,
  );
}
export async function takeFlow(m, step, nonce) {
  const r = await db.run(sql`DELETE FROM flows WHERE uid=${m.id} AND version=${m.version}
  AND step=${step} AND nonce=${nonce} AND expires>unixepoch()
  AND EXISTS(SELECT 1 FROM members WHERE id=${m.id} AND version=${m.version} AND role=${m.role}) RETURNING payload`);
  return r.rows[0];
}
export async function clearFlow(m) {
  return db.run(sql`DELETE FROM flows WHERE uid=${m.id}`);
}
export async function prompt(m, step, title) {
  await startFlow(m, step);
  return view(m, title + '\n\nSend your next message here within 10 minutes.', [cancelRow]);
}

export async function profile(m, id = m.id) {
  const x = await db.get(sql`SELECT * FROM members WHERE id=${id}`);
  if (!x || (id !== m.id && !admin(m))) return view(m, 'Profile unavailable.', [homeRow]);
  const when = x.last_active
    ? new Date(x.last_active * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
    : 'No activity recorded';
  const title =
    clean([x.first_name, x.last_name].filter(Boolean).join(' ') || x.name) || 'Name unavailable';
  const details = [
    '👤  ' + title + (x.username ? '  ·  @' + x.username : ''),
    'ID  ' + x.id + '   ·   ' + x.role,
    '',
    x.role === 'pending' ? 'Requested  ' + x.since : 'Joined  ' + x.since,
    'Last active  ' + when,
    '',
    'First name  ' + (x.first_name || 'Unknown'),
    'Last name  ' + (x.last_name || 'Unknown'),
    'Username  ' + (x.username ? '@' + x.username : 'Unknown'),
    '',
    'Actions  ' + x.interactions,
    'Tracks posted  ' + x.tracks_sent,
  ].join('\n');
  return { x, details };
}
export async function myProfile(m) {
  const { details } = await profile(m);
  return view(m, details, [[b('My tracks', 'tracks:0')], homeRow]);
}
export async function history(m, offset) {
  const tracks =
    await db.all(sql`SELECT u.title,g.tag FROM uploads u LEFT JOIN genres g ON u.genre=g.id
 WHERE u.uid=${m.id} AND u.status='sent' ORDER BY u.id DESC LIMIT 7 OFFSET ${offset}`);
  const nav = [];
  if (offset > 0) nav.push(b('‹ Newer', 'tracks:' + Math.max(0, offset - 6)));
  if (tracks.length > 6) nav.push(b('Older ›', 'tracks:' + (offset + 6)));
  return view(
    m,
    '♫  My tracks\n\n' +
      (tracks
        .slice(0, 6)
        .map((t) => clean(t.title) + '\n' + (t.tag || ''))
        .join('\n\n') || 'No tracks posted yet.'),
    [...(nav.length ? [nav] : []), [b('Submit a track', 'upload')], homeRow],
  );
}
