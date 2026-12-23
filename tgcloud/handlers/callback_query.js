import { api } from '../lib/telegram.js';
import { active, admin, member, send, settings, stale } from '../lib/common.js';
import { change, invite, list, panel, person, report, request } from '../lib/access.js';
import { genres, musicAction, selectGenre, disableGenre } from '../lib/music.js';
import { beginBroadcast, group, publish, settingsMenu } from '../lib/owner.js';
import {
  home,
  myProfile,
  history,
  help,
  activity,
  clearFlow,
  view,
  homeRow,
  back,
  prompt,
} from '../lib/ui.js';
import { beginAdd, grant } from '../lib/people.js';
import { syncRole } from '../lib/commands.js';

export default async function callback(q) {
  const u = q.from,
    data = q.data || '';
  try {
    await api.answerCallbackQuery({ callback_query_id: q.id });
  } catch {
    /* expired spinner */
  }
  if (!u || u.is_bot || q.message?.chat?.type !== 'private' || q.message.chat.id !== u.id) return;
  const existing = await member(u.id);
  const s = await settings();
  if (!s) return send(u.id, 'Setup in progress.');
  if (data === 'request' && !active(existing)) return request(u, existing, s.owner);
  if (!active(existing)) return send(u.id, 'Access required. Use /start.');
  const updated = await activity(existing, u);
  if (!updated) return;
  const m = { ...updated, screen: q.message.message_id };
  const [action, a, v] = data.split(':');
  if (/^(pick|send):\d+:\d+$|^(cancel|again):\d+$/.test(data))
    return musicAction(u, m, s, action, Number(a), Number(v));
  if (admin(m) && /^grant:\d+$/.test(data)) return grant(m, Number(a));
  if (admin(m)) await clearFlow(m);
  if (data === 'home') return home(m);
  if (data === 'help') return help(m);
  if (data === 'me') return myProfile(m);
  if (data === 'browse') return genres(m, false);
  if (data === 'upload')
    return view(
      m,
      '♫  Submit a track\n\nSend your audio as music here. Pick a genre, then confirm to share it with your name.',
      [homeRow],
    );
  if (/^tracks:\d{1,8}$/.test(data)) return history(m, Number(a));
  if (!admin(m)) return send(u.id, 'Administrator access required.', [homeRow]);
  switch (data) {
    case 'panel':
    case 'cancelInput':
      return panel(m);
    case 'invite':
      return invite(m);
    case 'add':
    case 'choose':
      return beginAdd(m, data === 'choose');
    case 'search':
      return prompt(m, 'search', 'Find a member by name, @username or Telegram ID.');
    case 'report':
      return report(m);
    case 'genres':
      return genres(m);
    case 'genreAdd':
      return prompt(m, 'genre', 'Send the new or disabled tag, for example #House.');
    case 'genreOff':
      return selectGenre(m);
  }
  if (/^disableAsk:\d+$/.test(data)) return selectGenre(m, Number(a));
  if (/^disable:\d+$/.test(data)) return disableGenre(m, Number(a));
  if (/^(requests|members|blocked):\d{1,8}$/.test(data)) return list(m, action, Number(a));
  if (/^person:\d+$/.test(data)) return person(m, Number(a));
  const match = /^(yes:)?(approve|decline|remove|restore|promote|demote):(\d+):(\d+)$/.exec(data);
  if (match) return change(m, match[2], Number(match[3]), Number(match[4]), Boolean(match[1]));
  if (m.role === 'owner' && m.id === s.owner) {
    if (data === 'settings') return settingsMenu(m, s);
    if (data === 'destination')
      return prompt(
        m,
        'destination',
        'Send the negative ID for your new group or channel. You’ll confirm the name before switching.',
      );
    if (data === 'refreshMenu') {
      try {
        await syncRole(m.id, m.role);
      } catch {
        return view(m, 'Could not update your command menu. Please try again.', [back]);
      }
      return view(m, 'Your slash menu was refreshed. Reopen this chat to see it.', [back]);
    }
    if (data === 'broadcast') return beginBroadcast(m);
    if (/^(publish|discard|revise):\d+$/.test(data)) return publish(m, Number(a), action);
    if (/^group:-\d+:\d+$/.test(data)) return group(m, s, Number(a), Number(v));
  }
  return view(m, stale, [back]);
}
