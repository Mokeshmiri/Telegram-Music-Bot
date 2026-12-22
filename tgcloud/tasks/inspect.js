// Run from the CLI. This inspection never sends a message or writes to the database.
import { api, db } from 'sdk';
import { sql } from 'sdk/db';

export default async function inspect({ database = false } = {}) {
  const me = await api.getMe();
  let state = 'unchecked';
  if (database) {
    const row = await db.get(sql`SELECT owner, destination FROM settings WHERE id=1`);
    state = 'empty';
    if (row) {
      const owner = await db.get(sql`SELECT role FROM members WHERE id=${row.owner}`);
      const genre = await db.get(sql`SELECT id FROM genres WHERE enabled=1 LIMIT 1`);
      state = owner?.role === 'owner' && genre ? 'ready' : 'incomplete';
    }
  }
  return 'GenreBotCheck/' + me.username + '/' + state;
}
