import { db } from 'sdk';
import { api } from './telegram.js';
import { sql } from 'sdk/db';
import { button as b, log, name, send, stale } from './common.js';

const enabled = () => db.all(sql`SELECT * FROM genres WHERE enabled=1 ORDER BY id`);

import { view, back, homeRow, clean } from './ui.js';

export async function genres(m, manage = true) {
  const tags = await enabled();
  return view(
    m,
    '♫  ' + tags.length + ' genres\n\n' + tags.map((g) => g.tag).join('  '),
    manage
      ? [[b('Add or restore', 'genreAdd'), b('Disable a tag', 'genreOff')], back]
      : [[b('Submit a track', 'upload')], homeRow],
  );
}
export async function selectGenre(m, id) {
  const tags = await enabled();
  if (id) {
    const tag = tags.find((g) => g.id === id);
    if (!tag) return genres(m);
    return view(m, 'Disable ' + tag.tag + ' for future uploads?', [
      [b('Disable', 'disable:' + tag.id, 'danger'), b('Cancel', 'genres')],
    ]);
  }
  const keys = [];
  for (let i = 0; i < tags.length; i += 2)
    keys.push(tags.slice(i, i + 2).map((g) => b(g.tag, 'disableAsk:' + g.id)));
  return view(m, 'Which tag should be disabled?', [...keys, [b('‹ Genres', 'genres')]]);
}
export async function disableGenre(m, id) {
  const tag = await db.get(sql`SELECT tag FROM genres WHERE id=${id} AND enabled=1`);
  if (!tag) return genres(m);
  return editGenre(m, '/genre_off', tag.tag);
}
export async function editGenre(m, cmd, arg) {
  const tag = '#' + arg.replace(/^#/, '');
  if (!/^#[\p{L}\p{M}\p{N}_]{1,32}$/u.test(tag))
    return view(m, 'Use a single tag such as #House.', [[b('Try again', 'genreAdd')], back]);
  const result =
    cmd === '/genre_add'
      ? await db.run(sql`INSERT INTO genres(tag) SELECT ${tag} WHERE (SELECT count(*) FROM genres WHERE enabled=1)<40
        ON CONFLICT(tag) DO UPDATE SET enabled=1 WHERE enabled=0`)
      : await db.run(sql`UPDATE genres SET enabled=0 WHERE tag=${tag} AND enabled=1 AND
        (SELECT count(*) FROM genres WHERE enabled=1)>1`);
  if (!result.rowsAffected) return send(m.id, 'No change. Keep between 1 and 40 active tags.');
  await log(m.id, cmd + ' ' + tag);
  return genres(m);
}

async function pick(row, m) {
  const tags = await enabled();
  const keys = [];
  for (let i = 0; i < tags.length; i += 2)
    keys.push(tags.slice(i, i + 2).map((g) => b(g.tag, 'pick:' + row.id + ':' + g.id)));
  keys.push([b('Cancel', 'cancel:' + row.id)]);
  return view(m, '♫  ' + clean(row.title) + '\n\nPick a genre to review the post.', keys);
}

export async function upload(msg, m, s) {
  const audio = msg.audio;
  const title =
    [audio.performer, audio.title].filter(Boolean).join(' – ') ||
    audio.file_name ||
    'Track ' + msg.message_id;
  const result = await db.run(sql`INSERT OR IGNORE INTO uploads
    (source,uid,version,revision,mid,track,title,status,expires)
    VALUES(${m.id + ':' + msg.message_id},${m.id},${m.version},${s.revision},${msg.message_id},
    ${audio.file_unique_id},${title.slice(0, 160)},'pending',unixepoch()+86400) RETURNING *`);
  if (result.rows.length) return pick(result.rows[0], m);
}

export async function musicAction(user, m, s, action, id, genre) {
  const own = sql`id=${id} AND uid=${m.id} AND version=${m.version} AND revision=${s.revision}
    AND expires>unixepoch() AND status='pending'`;
  const row = await db.get(sql`SELECT * FROM uploads WHERE ${own}`);
  if (!row) return send(m.id, stale);
  if (action === 'cancel' || action === 'again') {
    const status = action === 'cancel' ? 'cancelled' : 'pending';
    const result = await db.run(sql`UPDATE uploads SET genre=NULL,status=${status} WHERE ${own}`);
    if (!result.rowsAffected) return send(m.id, stale);
    return action === 'cancel' ? view(m, 'Cancelled.', [homeRow]) : pick(row, m);
  }
  const g = await db.get(sql`SELECT * FROM genres WHERE id=${genre} AND enabled=1`);
  if (!g) return pick(row, m);
  if (action === 'pick') {
    const updated = await db.run(sql`UPDATE uploads SET genre=${genre} WHERE ${own}`);
    if (!updated.rowsAffected) return send(m.id, stale);
    const duplicate = await db.get(
      sql`SELECT id FROM uploads WHERE track=${row.track} AND status='sent' LIMIT 1`,
    );
    return view(
      m,
      (duplicate ? 'This track has already been posted.\n' : '') +
        'Send ' +
        row.title +
        ' as ' +
        g.tag +
        '?',
      [
        [b(duplicate ? 'Send again' : 'Yes, forward it', 'send:' + id + ':' + genre)],
        [b('Choose again', 'again:' + id), b('Cancel', 'cancel:' + id)],
      ],
    );
  }
  // Atomically consume this specific confirmation. An old button cannot submit a newer song.
  const claim = await db.run(sql`UPDATE uploads SET status='sending' WHERE ${own} AND genre=${genre}
    AND EXISTS(SELECT 1 FROM members WHERE id=${m.id} AND version=${m.version} AND role IN ('member','admin','owner'))
    AND EXISTS(SELECT 1 FROM settings WHERE id=1 AND revision=${s.revision})
    AND EXISTS(SELECT 1 FROM genres WHERE id=${genre} AND enabled=1)`);
  if (!claim.rowsAffected) return send(m.id, stale);
  let copy;
  try {
    copy = await api.copyMessage({
      chat_id: s.destination,
      from_chat_id: m.id,
      message_id: row.mid,
      caption: g.tag + '\nSender: ' + name(user),
    });
  } catch (e) {
    // A definite rejection can be retried. Never repeat an ambiguous delivery automatically.
    const rejected = Number.isInteger(e.code) && e.code >= 400 && e.code < 500;
    await db.run(sql`UPDATE uploads SET status=${rejected ? 'pending' : 'unknown'} WHERE id=${id}`);
    return send(
      m.id,
      rejected
        ? 'Telegram rejected the copy. Check group permissions and try again later.'
        : 'Delivery uncertain. Check the group before uploading again.',
    );
  }
  await db.run(sql`UPDATE uploads SET status='sent',receipt=${copy.message_id} WHERE id=${id}`);
  await db.run(
    sql`UPDATE members SET tracks_sent=(SELECT count(*) FROM uploads WHERE uid=${m.id} AND status='sent') WHERE id=${m.id}`,
  );
  return view(m, '✓  Posted ' + g.tag + '\n' + clean(row.title), [
    [b('Another track', 'upload'), b('My tracks', 'tracks:0')],
    homeRow,
  ]);
}
