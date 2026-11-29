/**
 * Background reminder job (node-cron). On the 7th day of a credit bill (from 10:00 local time) the
 * customer gets a reminder with a payment link and the shopkeeper gets an alert. Optional repeats
 * every REMINDER_REPEAT_HOURS while unpaid. Settled bills are never reminded (status filter), so
 * reminders stop automatically as soon as a payment fully settles the bill.
 */
import cron from 'node-cron';
import { getDb, sqlTime } from '../db.js';
import { config } from '../config.js';
import { getBill } from './ledger.js';
import { createPaymentLink } from './payments.js';
import { sendReminder } from './messaging.js';
import { localDayStart, OFFSET_MIN } from '../lib/time.js';

const SEND_FROM_HOUR = 10, SEND_UNTIL_HOUR = 20; // local quiet hours outside this window

export async function runReminders(now = new Date()) {
  const db = getDb();
  const localHour = new Date(now.getTime() + OFFSET_MIN * 60000).getUTCHours();
  if (localHour < SEND_FROM_HOUR || localHour >= SEND_UNTIL_HOUR) return { sent: 0, skipped: 'quiet_hours' };

  // "Seventh day" = the local calendar day containing due_date. Bills due before the end of today qualify.
  const endOfToday = sqlTime(new Date(localDayStart(now).getTime() + 86400000));
  const repeatCutoff = sqlTime(new Date(now.getTime() - config.reminderRepeatHours * 3600000));
  const due = db.prepare(`
    SELECT id, shop_id FROM bills
    WHERE kind = 'credit' AND status != 'PAID' AND due_date < ?
      AND (last_reminder_at IS NULL ${config.reminderRepeatHours > 0 ? 'OR last_reminder_at <= ?' : ''})
    ORDER BY due_date LIMIT 500`).all(...[endOfToday, ...(config.reminderRepeatHours > 0 ? [repeatCutoff] : [])]);

  let sent = 0;
  for (const row of due) {
    try {
      const bill = getBill(row.shop_id, row.id);
      if (bill.balance_paise <= 0) continue;
      const link = await createPaymentLink(row.shop_id, { billId: bill.id });
      await sendReminder(row.shop_id, bill, link.short_url);
      db.prepare('UPDATE bills SET last_reminder_at = ?, reminder_count = reminder_count + 1 WHERE id = ?').run(sqlTime(now), bill.id);
      sent++;
    } catch (e) {
      console.error('[reminders] bill', row.id, e.message);
    }
  }
  return { sent };
}

let task;
export function startScheduler() {
  if (task) return task;
  task = cron.schedule(config.reminderCron, () => {
    runReminders().then((r) => r.sent && console.log(`[reminders] sent ${r.sent}`)).catch((e) => console.error('[reminders]', e));
  });
  console.log(`[reminders] scheduler running (${config.reminderCron})`);
  return task;
}
export function stopScheduler() { task?.stop(); task = undefined; }
