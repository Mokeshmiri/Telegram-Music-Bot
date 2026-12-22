// CLI only. Configure slash menus and reconcile counters without changing access.
import { api, db } from 'sdk';
import { sql } from 'sdk/db';
import { syncMenus, syncRole } from '../lib/commands.js';
export default async function menus({ bot }) {
  const me = await api.getMe();
  if (!bot || bot !== me.username) throw Error('Check the linked bot username.');
  const owner = await db.get(
    sql`SELECT m.id FROM members m JOIN settings s ON s.owner=m.id WHERE s.id=1 AND m.role='owner'`,
  );
  if (!owner) throw Error('Finish owner setup first.');
  await db.run(
    sql`UPDATE members SET tracks_sent=(SELECT count(*) FROM uploads WHERE uploads.uid=members.id AND uploads.status='sent')`,
  );
  await syncMenus();
  await syncRole(owner.id, 'owner');
  await api.setChatMenuButton({ chat_id: owner.id, menu_button: { type: 'commands' } });
  const list = await api.getMyCommands({ scope: { type: 'chat', chat_id: owner.id } });
  if (!list.some((c) => c.command === 'admin') || !list.some((c) => c.command === 'broadcast'))
    throw Error('Could not verify the owner menu.');
  const admins = await db.all(sql`SELECT id FROM members WHERE role='admin' LIMIT 20`);
  for (const a of admins) await syncRole(a.id, 'admin');
  return 'Menus verified for @' + me.username;
}
