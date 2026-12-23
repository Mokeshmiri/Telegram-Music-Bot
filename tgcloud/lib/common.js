import { db } from 'sdk';
import { api } from './telegram.js';
import { sql } from 'sdk/db';

export const button = (text, callback_data, style) => ({
  text,
  callback_data,
  ...(style ? { style } : {}),
});
export const keyboard = (rows) => (rows.length ? { reply_markup: { inline_keyboard: rows } } : {});
export const send = (chat_id, text, rows = []) =>
  api.sendMessage({ chat_id, text, ...keyboard(rows) });
export const member = (id) => db.get(sql`SELECT * FROM members WHERE id=${id}`);
export const settings = () => db.get(sql`SELECT * FROM settings WHERE id=1`);
export const active = (m) => ['owner', 'admin', 'member'].includes(m?.role);
export const admin = (m) => ['owner', 'admin'].includes(m?.role);
export const name = (u) =>
  [u.first_name, u.last_name]
    .filter(Boolean)
    .join(' ')
    .replace(/[\r\n]/g, ' ')
    .slice(0, 120) || String(u.id);
export const log = (actor, action) =>
  db.run(sql`INSERT INTO audit(actor,action,stamp) VALUES(${actor},${action},unixepoch())`);
export const notify = async (id, text, rows = []) => {
  try {
    await send(id, text, rows);
  } catch {
    return false;
  }
  return true;
};
export const stale = 'This action is no longer available. Open the latest menu.';
