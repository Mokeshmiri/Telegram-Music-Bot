import { table, integer, text, index } from 'sdk/db';

export const settings = table('settings', {
  id: integer('id').primaryKey(),
  owner: integer('owner').notNull(),
  destination: integer('destination').notNull(),
  revision: integer('revision').notNull().default(1),
});
export const members = table('members', {
  id: integer('id').primaryKey(),
  name: text('name').notNull().default(''),
  role: text('role').notNull(),
  since: text('since').notNull(),
  version: integer('version').notNull().default(1),
  interactions: integer('interactions').notNull().default(0),
  firstName: text('first_name'),
  lastName: text('last_name'),
  username: text('username'),
  lastActive: integer('last_active'),
  tracksSent: integer('tracks_sent').notNull().default(0),
});
export const genres = table('genres', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tag: text('tag').unique().notNull(),
  enabled: integer('enabled').notNull().default(1),
});
export const uploads = table(
  'uploads',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    source: text('source').unique().notNull(),
    uid: integer('uid').notNull(),
    version: integer('version').notNull(),
    revision: integer('revision').notNull(),
    mid: integer('mid').notNull(),
    track: text('track').notNull(),
    title: text('title').notNull(),
    genre: integer('genre'),
    status: text('status').notNull(),
    expires: integer('expires').notNull(),
    receipt: integer('receipt'),
  },
  (t) => ({ byTrack: index('uploads_by_track').on(t.track, t.status) }),
);
export const invites = table('invites', {
  code: text('code').primaryKey(),
  issuer: integer('issuer').notNull(),
  version: integer('version').notNull(),
  expires: integer('expires').notNull(),
  used: integer('used'),
});
export const audit = table('audit', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  actor: integer('actor').notNull(),
  action: text('action').notNull(),
  stamp: integer('stamp').notNull(),
});
export const notices = table('notices', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  body: text('body').notNull(),
  state: text('state').notNull(),
  expires: integer('expires').notNull(),
  sent: integer('sent').notNull().default(0),
  failed: integer('failed').notNull().default(0),
});

// One short-lived interaction per administrator, bound to the current membership version.
export const flows = table('flows', {
  uid: integer('uid').primaryKey(),
  version: integer('version').notNull(),
  step: text('step').notNull(),
  nonce: integer('nonce').notNull(),
  payload: text('payload'),
  expires: integer('expires').notNull(),
});
