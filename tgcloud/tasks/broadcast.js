import { db, tasks } from 'sdk';
import { api } from '../lib/telegram.js';
import { sql } from 'sdk/db';

export default async function broadcast({ id, cursor = 0 }) {
  const notice = await db.get(sql`SELECT * FROM notices WHERE id=${id} AND state='queued'`);
  if (!notice) return;
  const batch = await db.all(sql`SELECT id FROM members WHERE id>${cursor}
    AND role IN ('member','admin','owner') ORDER BY id LIMIT 15`);
  let sent = 0,
    failed = 0,
    delay = 1;
  for (const row of batch) {
    try {
      await api.sendMessage({ chat_id: row.id, text: notice.body });
      sent++;
    } catch (e) {
      if (e.parameters?.retry_after) {
        delay = Math.min(86400, e.parameters.retry_after);
        break;
      }
      failed++;
    }
    cursor = row.id;
  }
  const more = batch.length === 15 || sent + failed < batch.length;
  await db.run(sql`UPDATE notices SET sent=sent+${sent},failed=failed+${failed},
    state=${more ? 'queued' : 'done'} WHERE id=${id}`);
  if (more) {
    try {
      await tasks.enqueue('broadcast', { id, cursor }, { delay });
    } catch {
      await db.run(sql`UPDATE notices SET state='interrupted' WHERE id=${id}`);
      throw Error('Could not enqueue the next broadcast batch');
    }
    return;
  }
  const summary = await db.get(
    sql`SELECT owner,sent,failed FROM notices JOIN settings ON settings.id=1 WHERE notices.id=${id}`,
  );
  if (summary) {
    try {
      await api.sendMessage({
        chat_id: summary.owner,
        text:
          'Broadcast #' +
          id +
          ' complete\n' +
          summary.sent +
          ' sent · ' +
          summary.failed +
          ' failed',
      });
    } catch {
      /* The same delivery report is available through /report. */
    }
  }
}
