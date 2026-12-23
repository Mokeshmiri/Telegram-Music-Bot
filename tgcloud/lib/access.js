import { db } from 'sdk';
import { api } from './telegram.js';
import { sql } from 'sdk/db';
import { admin, button as b, log, member, name, notify, send, stale } from './common.js';
import { view, back, clean, identity, profile, activity } from './ui.js';
import { syncRole } from './commands.js';

const label = (m) =>
  (clean(m.name || (m.username ? '@' + m.username : '')).slice(0, 30) || 'User') + ' · ' + m.id;
const approval = (m) => [
  [
    b('Approve', 'approve:' + m.id + ':' + m.version, 'success'),
    b('Decline', 'decline:' + m.id + ':' + m.version, 'danger'),
  ],
];

export async function panel(m) {
  const x =
    await db.get(sql`SELECT count(*) FILTER(WHERE role IN ('admin','owner','member')) AS people,
  count(*) FILTER(WHERE role='pending') AS waiting,(SELECT count(*) FROM uploads WHERE status='sent') AS tracks FROM members`);
  const rows = [
    [b('＋ Add member', 'add', 'primary'), b('Invite one person', 'invite')],
    [b('Members', 'members:0'), b('Requests' + (x.waiting ? ' · ' + x.waiting : ''), 'requests:0')],
    [b('Genres', 'genres'), b('Report', 'report')],
  ];
  if (m.role === 'owner') rows.push([b('Broadcast', 'broadcast'), b('Settings', 'settings')]);
  rows.push([b('⌂ Home', 'home')]);
  return view(
    m,
    'Admin menu\n\n' +
      x.people +
      ' active  ·  ' +
      x.waiting +
      ' waiting  ·  ' +
      x.tracks +
      ' tracks posted',
    rows,
  );
}

export async function request(user, current, owner) {
  if (current?.role === 'blocked')
    return send(user.id, 'Access revoked. Please contact an administrator.');
  if (current) return send(user.id, 'Your request is pending.');
  const x = identity(user);
  const result =
    await db.run(sql`INSERT OR IGNORE INTO members(id,name,first_name,last_name,username,last_active,interactions,role,since)
 VALUES(${user.id},${name(user)},${x.first_name},${x.last_name},${x.username},unixepoch(),1,'pending',date('now')) RETURNING *`);
  const m = result.rows[0];
  if (!m) return;
  await notify(owner, 'Access request\n' + label(m) + (m.username ? '\n@' + m.username : ''), [
    ...approval(m),
    [b('View profile', 'person:' + m.id)],
  ]);
  return send(user.id, 'Request saved. You’ll get a reply when it’s reviewed.');
}

export async function invite(m) {
  const bot = await api.getMe();
  const result = await db.run(sql`INSERT INTO invites(code,issuer,version,expires)
 VALUES(lower(hex(randomblob(16))),${m.id},${m.version},unixepoch()+86400) RETURNING code`);
  // A separate message keeps it easy to forward without forwarding an admin menu.
  return send(
    m.id,
    'One invitation · valid for 24 hours\nShare this link privately with one person.\n\nhttps://t.me/' +
      bot.username +
      '?start=join_' +
      result.rows[0].code,
  );
}

export async function redeem(user, code, current) {
  if (current?.role === 'blocked')
    return send(user.id, 'Access revoked. Contact the administrator.');
  const result = await db.run(sql`UPDATE invites SET used=${user.id}
 WHERE code=${code} AND used IS NULL AND expires>unixepoch()
 AND EXISTS(SELECT 1 FROM members WHERE id=invites.issuer AND version=invites.version
 AND role IN ('owner','admin')) RETURNING issuer`);
  if (!result.rows.length)
    return send(user.id, 'Invalid or expired invitation. Use /start to request access.');
  const granted = await db.run(sql`INSERT INTO members(id,name,role,since)
 VALUES(${user.id},${name(user)},'member',date('now'))
 ON CONFLICT(id) DO UPDATE SET role='member', version=version+1, since=date('now')
 WHERE role='pending' RETURNING *`);
  if (!granted.rows.length) return send(user.id, stale);
  await activity(granted.rows[0], user);
  await log(result.rows[0].issuer, 'invited ' + user.id);
  return send(user.id, 'Welcome! Send an audio track to begin.', [[b('⌂ Home', 'home')]]);
}

export async function list(m, kind, offset) {
  const filters = {
    requests: sql`role='pending'`,
    blocked: sql`role='blocked'`,
    members: sql`role IN ('owner','admin','member')`,
  };
  const rows = await db.all(
    sql`SELECT * FROM members WHERE ${filters[kind]} ORDER BY name COLLATE NOCASE,id LIMIT 9 OFFSET ${offset}`,
  );
  const keys = rows.slice(0, 8).map((x) => [b(label(x) + ' · ' + x.role, 'person:' + x.id)]);
  const nav = [];
  if (offset > 0) nav.push(b('‹ Previous', kind + ':' + Math.max(0, offset - 8)));
  if (rows.length > 8) nav.push(b('Next ›', kind + ':' + (offset + 8)));
  if (nav.length) keys.push(nav);
  keys.push(
    [
      b('Find a member', 'search'),
      kind === 'members' ? b('Removed', 'blocked:0') : b('Members', 'members:0'),
    ],
    back,
  );
  const title = { members: 'Members', requests: 'Access requests', blocked: 'Removed members' }[
    kind
  ];
  return view(
    m,
    title +
      '\n\n' +
      (rows.length ? 'Choose a profile to see activity and manage access.' : 'No entries here.'),
    keys,
  );
}
export async function person(m, id) {
  const result = await profile(m, id);
  if (!result?.x) return result;
  const { x, details } = result;
  const suffix = ':' + id + ':' + x.version;
  const rows = x.role === 'pending' ? approval(x) : [];
  if (x.role === 'member') {
    if (m.role === 'owner') rows.push([b('Make admin', 'promote' + suffix)]);
    rows.push([b('Remove member', 'remove' + suffix, 'danger')]);
  }
  if (m.role === 'owner' && x.role === 'admin')
    rows.push([b('Demote to member', 'demote' + suffix)]);
  if (x.role === 'blocked') rows.push([b('Restore access', 'restore' + suffix)]);
  rows.push([b('‹ Members', 'members:0'), b('Admin menu', 'panel')]);
  return view(m, details, rows);
}
const changes = {
  approve: ['pending', 'member'],
  decline: ['pending', 'blocked'],
  remove: ['member', 'blocked'],
  restore: ['blocked', 'member'],
  promote: ['member', 'admin'],
  demote: ['admin', 'member'],
};
export async function change(m, action, id, version, confirmed = false) {
  const [before, after] = changes[action];
  if (!admin(m) || ([before, after].includes('admin') && m.role !== 'owner'))
    return view(m, 'Owner only.', [back]);
  const x = await member(id);
  if (!x || x.role !== before || x.version !== version) return view(m, stale, [back]);
  if (!confirmed && !['approve', 'decline'].includes(action)) {
    return view(m, 'Change access for ' + label(x) + '?\n\n' + before + ' → ' + after, [
      [
        b(
          'Confirm',
          'yes:' + action + ':' + id + ':' + version,
          after === 'blocked' ? 'danger' : 'success',
        ),
        b('Cancel', 'person:' + id),
      ],
    ]);
  }
  const r = await db.run(sql`UPDATE members SET role=${after},version=version+1,
 since=CASE WHEN role='pending' AND ${after}='member' THEN date('now') ELSE since END
 WHERE id=${id} AND role=${before} AND version=${version}
 AND EXISTS(SELECT 1 FROM members WHERE id=${m.id} AND version=${m.version} AND role=${m.role})`);
  if (!r.rowsAffected) return view(m, stale, [back]);
  await log(m.id, action + ' ' + id);
  await db.run(sql`DELETE FROM flows WHERE uid=${id}`);
  let warning = '';
  if ([before, after].includes('admin')) {
    try {
      await syncRole(id, after);
    } catch {
      warning = '\nCommand menu refresh pending. Ask them to send /start.';
    }
  }
  await notify(
    id,
    after === 'blocked' ? 'Access is closed.' : 'Your role is now ' + after + '. Send /start.',
  );
  return view(m, label(x) + ' → ' + after + warning, [
    [b('Members', 'members:0'), b('Requests', 'requests:0')],
    back,
  ]);
}
export async function report(m) {
  const stats = await db.get(sql`SELECT count(*) AS total,coalesce(sum(interactions),0) AS hits
 FROM members WHERE role IN ('owner','admin','member')`);
  const uploads = await db.get(sql`SELECT count(*) AS total FROM uploads WHERE status='sent'`);
  const events = await db.all(sql`SELECT * FROM audit ORDER BY id DESC LIMIT 6`);
  const notices = await db.all(
    sql`SELECT id,state,sent,failed FROM notices ORDER BY id DESC LIMIT 5`,
  );
  const leaders = await db.all(
    sql`SELECT * FROM members WHERE role IN ('owner','admin','member') AND tracks_sent>0 ORDER BY tracks_sent DESC,id LIMIT 5`,
  );
  return view(
    m,
    [
      'Activity report',
      '',
      stats.total + ' active users · ' + stats.hits + ' actions',
      'Tracks sent · ' + uploads.total,
      ...(leaders.length
        ? [
            '',
            'Top contributors',
            ...leaders.map((x) => (clean(x.name) || x.id) + ' · ' + x.tracks_sent),
          ]
        : []),
      ...(notices.length
        ? [
            '',
            'Recent broadcasts',
            ...notices.map(
              (x) =>
                '#' + x.id + ' ' + x.state + ' · ' + x.sent + ' sent · ' + x.failed + ' failed',
            ),
          ]
        : []),
      ...(events.length
        ? [
            '',
            'Recent changes',
            ...events.map(
              (e) =>
                new Date(e.stamp * 1000).toISOString().slice(0, 10) +
                ' · ' +
                e.actor +
                ' · ' +
                e.action,
            ),
          ]
        : []),
    ].join('\n'),
    [[b('Refresh', 'report')], back],
  );
}
