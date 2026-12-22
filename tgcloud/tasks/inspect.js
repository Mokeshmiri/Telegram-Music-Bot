// Run from the CLI. This inspection never sends a message or writes to the database.
import { api, db } from 'sdk';
import { sql } from 'sdk/db';

export default async function inspect({ database = false, health = false } = {}) {
  if (health) {
    // Keep diagnostics independent so an API outage cannot hide the database result.
    let databaseState = 'unavailable';
    try {
      const row = await db.get(sql`SELECT 1 AS ok FROM settings s JOIN members m ON m.id=s.owner
        WHERE s.id=1 AND m.role='owner' AND s.destination<0
        AND EXISTS(SELECT 1 FROM genres WHERE enabled=1)`);
      databaseState = row?.ok ? 'ready' : 'incomplete';
    } catch { /* Report the failed check without leaking configuration. */ }
    let identity;
    try {
      identity = (await api.getMe()).username;
    } catch (e) {
      identity = e.code === 401 ? '401' : 'unavailable';
    }
    return 'GenreBotHealth/' + databaseState + '/' + identity;
  }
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
