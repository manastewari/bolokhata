// Shop-local (IST by default) period boundaries, returned as UTC SQLite strings.
import { sqlTime } from '../db.js';

const OFFSET_MIN = Number(process.env.TZ_OFFSET_MINUTES ?? 330); // Asia/Kolkata

/** Start of the local day containing `d`, as a UTC Date */
export function localDayStart(d = new Date()) {
  const local = new Date(d.getTime() + OFFSET_MIN * 60000);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - OFFSET_MIN * 60000);
}

export function periodRange(period, now = new Date()) {
  const today = localDayStart(now);
  const day = 86400000;
  switch (period) {
    case 'yesterday': return { from: sqlTime(new Date(today - day)), to: sqlTime(today) };
    case 'week': {
      const local = new Date(today.getTime() + OFFSET_MIN * 60000);
      const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
      return { from: sqlTime(new Date(today - dow * day)), to: sqlTime(new Date(today.getTime() + day)) };
    }
    case 'month': {
      const local = new Date(today.getTime() + OFFSET_MIN * 60000);
      const first = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - OFFSET_MIN * 60000);
      return { from: sqlTime(first), to: sqlTime(new Date(today.getTime() + day)) };
    }
    case 'all': return { from: '1970-01-01 00:00:00', to: '9999-12-31 00:00:00' };
    case 'today':
    default: return { from: sqlTime(today), to: sqlTime(new Date(today.getTime() + day)) };
  }
}

export function addDays(d, n) { return new Date(d.getTime() + n * 86400000); }

/** "29 Nov 2026" in shop-local time from a SQLite UTC string */
export function fmtDate(sql) {
  if (!sql) return '';
  const d = new Date(sql.replace(' ', 'T') + 'Z');
  return new Date(d.getTime() + OFFSET_MIN * 60000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** Local YYYY-MM-DD for a UTC SQL string (for grouping charts) */
export function localYmd(sql) {
  const d = new Date(sql.replace(' ', 'T') + 'Z');
  return new Date(d.getTime() + OFFSET_MIN * 60000).toISOString().slice(0, 10);
}

export { OFFSET_MIN };
