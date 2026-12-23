import { sql } from 'sdk/db';
import { db } from 'sdk';
import { api } from '../lib/telegram.js';
import {
  active,
  admin,
  button as b,
  member,
  notify,
  send,
  settings,
  stale,
} from '../lib/common.js';
import { invite, list, panel, redeem, report, person } from '../lib/access.js';
import { editGenre, genres, upload, selectGenre } from '../lib/music.js';
import { beginBroadcast, draft, group, settingsMenu } from '../lib/owner.js';
import {
  activity,
  botTitle,
  menuKey,
  adminKey,
  clearFlow,
  getFlow,
  takeFlow,
  home,
  help,
  keyboardHome,
  myProfile,
  back,
  prompt,
  history,
} from '../lib/ui.js';
import { beginAdd, candidate, search } from '../lib/people.js';
import { syncRole } from '../lib/commands.js';

async function input(msg, m, s, flow) {
  const text = (msg.text || '').trim();
  if (!admin(m)) return;
  if (flow.step === 'grant') return send(m.id, 'Use the confirmation buttons above or /cancel.');
  if (flow.step === 'add' && msg.users_shared && msg.users_shared.request_id !== flow.nonce)
    return send(m.id, 'That picker expired. Use the latest one or /cancel.');
  if (flow.step !== 'add' && !text) return send(m.id, 'Please send text, or use /cancel.');
  if (!(await takeFlow(m, flow.step, flow.nonce))) return send(m.id, stale, [back]);
  switch (flow.step) {
    case 'add':
      return candidate(m, msg, flow);
    case 'search':
      return search(m, text);
    case 'genre':
      return editGenre(m, '/genre_add', text);
    case 'broadcast':
      if (m.role === 'owner' && s.owner === m.id) return draft(m, text);
      break;
    case 'destination':
      if (m.role === 'owner' && s.owner === m.id) return group(m, s, Number(text));
      break;
  }
  return send(m.id, stale, [back]);
}

export default async function message(msg) {
  const u = msg.from;
  if (!u || u.is_bot) return;
  const text = (msg.text || '').trim(),
    raw = text.split(/\s/)[0],
    cmd = raw.split('@')[0].toLowerCase(),
    arg = text.slice(raw.length).trim();
  if (['group', 'supergroup'].includes(msg.chat.type) && cmd === '/groupid') {
    const bot = await api.getMe();
    if (raw.toLowerCase() === '/groupid@' + bot.username.toLowerCase())
      await notify(u.id, 'Group ID for ' + msg.chat.title + ' is ' + msg.chat.id);
    return;
  }
  if (msg.chat.type !== 'private' || msg.chat.id !== u.id) return;
  const s = await settings();
  if (!s)
    return send(
      u.id,
      cmd === '/id' ? 'Your Telegram ID is ' + u.id : 'Setup in progress. Please try later.',
    );
  const existing = await member(u.id);
  if (!active(existing)) {
    if (cmd === '/id') return send(u.id, 'Your Telegram ID is ' + u.id);
    if (cmd === '/start' && /^join_[a-f0-9]{32}$/.test(arg))
      return redeem(u, arg.slice(5), existing);
    if (existing?.role === 'blocked')
      return send(u.id, 'Access revoked. Please contact an administrator.');
    if (existing?.role === 'pending') {
      await activity(existing, u);
      return send(u.id, 'Your access request is pending.');
    }
    return send(
      u.id,
      '🎧  Music Bot\n\nThis music bot is private. Request access to share tracks with the channel.',
      [[b('Request access', 'request', 'primary')]],
    );
  }
  const m = await activity(existing, u);
  if (!m) return;
  const flow = admin(m) ? await getFlow(m) : null;
  const navigation = [menuKey, adminKey].includes(text) || cmd.startsWith('/');
  if (flow && !navigation) return input(msg, m, s, flow);
  if (flow) await clearFlow(m);
  if (msg.users_shared) return keyboardHome(m, 'This selection expired. Open Add member again.');
  if (msg.audio) return upload(msg, m, s);
  if (text === menuKey || cmd === '/menu' || cmd === '/cancel' || cmd === '/start') {
    if (cmd === '/cancel' && m.role === 'owner')
      await db.run(sql`UPDATE notices SET state='cancelled' WHERE state='draft'`);
    if (cmd === '/start' && admin(m)) {
      try {
        await syncRole(m.id, m.role);
      } catch {
        /* Authorization is checked separately from menus. */
      }
    }
    if (cmd === '/start' || cmd === '/cancel' || flow)
      await keyboardHome(
        m,
        cmd === '/cancel' ? 'Prompt closed.' : 'Welcome, ' + (m.first_name || 'music lover') + '!',
      );
    return home(m);
  }
  if (cmd === '/help') return help(m);
  if (cmd === '/id') return send(m.id, 'Your Telegram ID is ' + m.id, [[b('⌂ Home', 'home')]]);
  if (cmd === '/profile') return myProfile(m);
  if (cmd === '/tracks') return history(m, 0);
  if (cmd === '/about')
    return send(
      m.id,
      (await botTitle()) + ' · GenreBot 2.1\nPick a track, tag its genre and share it with the channel.',
      [[b('⌂ Home', 'home')]],
    );
  if (cmd === '/genres') return genres(m, admin(m));
  if (!admin(m)) return home(m);
  if (text === adminKey || cmd === '/admin') return panel(m);
  switch (cmd) {
    case '/invite':
      return invite(m);
    case '/requests':
      return list(m, 'requests', 0);
    case '/list_users':
      return list(m, 'members', 0);
    case '/add_user':
      return arg ? candidate(m, { text: arg }) : beginAdd(m);
    case '/remove_user':
      return arg
        ? Number.isSafeInteger(Number(arg))
          ? person(m, Number(arg))
          : search(m, arg)
        : list(m, 'members', 0);
    case '/report':
      return report(m);
    case '/genre_add':
      return arg
        ? editGenre(m, cmd, arg)
        : prompt(m, 'genre', 'Send the genre name, for example #House.');
    case '/genre_off':
      return arg ? editGenre(m, cmd, arg) : selectGenre(m);
  }
  if (m.role === 'owner' && s.owner === m.id) {
    if (cmd === '/broadcast') return arg ? draft(m, arg) : beginBroadcast(m);
    if (cmd === '/settings') return settingsMenu(m, s);
    if (cmd === '/set_group')
      return arg
        ? group(m, s, Number(arg))
        : prompt(m, 'destination', 'Send a group or channel ID.');
  }
  return home(m);
}
