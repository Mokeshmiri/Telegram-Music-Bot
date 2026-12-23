import { db, tasks } from 'sdk';
import { api } from './telegram.js';
import { sql } from 'sdk/db';
import { button as b, log, stale } from './common.js';
import { view, back, prompt, clean } from './ui.js';

export async function settingsMenu(m, s) {
  let title = 'Destination ' + s.destination;
  try {
    const chat = await api.getChat({ chat_id: s.destination });
    title = chat.type + ' · ' + clean(chat.title) + '\n' + s.destination;
  } catch {}
  return view(m, 'Settings\n\n' + title, [
    [b('Change destination', 'destination')],
    [b('Refresh command menu', 'refreshMenu')],
    back,
  ]);
}
export async function group(m, s, id, revision) {
  if (!Number.isSafeInteger(id) || id >= 0)
    return view(m, 'Use the negative ID of a channel or group.', [
      [b('Try again', 'destination')],
      back,
    ]);
  if (revision && revision !== s.revision) return view(m, stale, [back]);
  let chat;
  try {
    chat = await api.getChat({ chat_id: id });
    if (
      chat.id !== id ||
      chat.is_direct_messages ||
      !['group', 'supergroup', 'channel'].includes(chat.type)
    )
      throw Error();
    if (chat.type === 'channel') {
      const me = await api.getMe();
      const self = await api.getChatMember({ chat_id: id, user_id: me.id });
      if (self.status !== 'administrator' || !self.can_post_messages) throw Error();
    }
    const who = await api.getChatMember({ chat_id: id, user_id: m.id });
    if (!['member', 'administrator', 'creator'].includes(who.status)) throw Error();
  } catch {
    return view(
      m,
      'Cannot verify the destination. Check membership and the bot’s posting permissions.',
      [[b('Try again', 'destination')], back],
    );
  }
  if (!revision)
    return view(
      m,
      'Send future tracks to ' +
        clean(chat.title) +
        ' (' +
        id +
        ')?\n\nPending tracks will expire.',
      [
        [
          b(
            chat.type === 'channel' ? 'Confirm channel' : 'Confirm group',
            'group:' + id + ':' + s.revision,
            'primary',
          ),
          b('Cancel', 'settings'),
        ],
      ],
    );
  const result = await db.run(
    sql`UPDATE settings SET destination=${id},revision=revision+1 WHERE id=1 AND owner=${m.id} AND revision=${revision}`,
  );
  if (!result.rowsAffected) return view(m, stale, [back]);
  await log(m.id, 'changed destination');
  return view(m, 'Destination saved.', [back]);
}
export async function beginBroadcast(m) {
  await db.run(sql`UPDATE notices SET state='cancelled' WHERE state='draft'`);
  return prompt(
    m,
    'broadcast',
    '📣  Broadcast\n\nWrite the message for all active members, including yourself. You’ll see a preview before anything is sent.',
  );
}
export async function draft(m, body) {
  if (!body) return beginBroadcast(m);
  if (body.length > 3500)
    return prompt(m, 'broadcast', 'Please shorten your message to 3,500 characters.');
  const counts = await db.get(
    sql`SELECT count(*) AS total FROM members WHERE role IN ('member','admin','owner')`,
  );
  await db.run(sql`UPDATE notices SET state='cancelled' WHERE state='draft'`);
  const result = await db.run(
    sql`INSERT INTO notices(body,state,expires) VALUES(${body},'draft',unixepoch()+600) RETURNING id`,
  );
  const id = result.rows[0].id;
  return view(
    m,
    '📣  Preview · ' +
      counts.total +
      ' active accounts including you\n\n' +
      body +
      '\n\nConfirm within 10 minutes.',
    [
      [b('Send to everyone', 'publish:' + id, 'primary')],
      [b('Edit', 'revise:' + id), b('Cancel', 'discard:' + id, 'danger')],
    ],
  );
}
export async function publish(m, id, action) {
  const sendNow = action === 'publish';
  const result = await db.run(sql`UPDATE notices SET state=${sendNow ? 'queued' : 'cancelled'}
 WHERE id=${id} AND state='draft' AND expires>unixepoch()
 AND EXISTS(SELECT 1 FROM settings WHERE id=1 AND owner=${m.id})`);
  if (!result.rowsAffected) return view(m, stale, [back]);
  if (action === 'revise')
    return prompt(m, 'broadcast', 'Send the revised text. The previous draft has been cancelled.');
  if (!sendNow) return view(m, 'Broadcast cancelled. No messages sent.', [back]);
  try {
    await tasks.enqueue('broadcast', { id });
  } catch {
    await db.run(sql`UPDATE notices SET state='failed' WHERE id=${id}`);
    return view(m, 'Could not queue the broadcast. Start a new draft.', [back]);
  }
  await log(m.id, 'queued broadcast ' + id);
  return view(m, 'Broadcast #' + id + ' queued. Check delivery progress in Report.', [
    [b('Report', 'report')],
    back,
  ]);
}
