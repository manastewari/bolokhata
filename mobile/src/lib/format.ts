export function rupees(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return '—';
  const v = Math.round(paise) / 100;
  return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
}

const OFFSET = 330; // IST
export function parseSql(sql?: string | null): Date | null {
  if (!sql) return null;
  return new Date(sql.replace(' ', 'T') + 'Z');
}

function ist(d: Date) {
  return new Date(d.getTime() + OFFSET * 60000);
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtDate(sql?: string | null): string {
  const d = parseSql(sql);
  if (!d) return '';
  const l = ist(d);
  return `${l.getUTCDate()} ${MONTHS[l.getUTCMonth()]}`;
}

export function fmtDateTime(sql?: string | null): string {
  const d = parseSql(sql);
  if (!d) return '';
  const l = ist(d);
  const h = l.getUTCHours();
  const m = String(l.getUTCMinutes()).padStart(2, '0');
  return `${l.getUTCDate()} ${MONTHS[l.getUTCMonth()]}, ${((h + 11) % 12) + 1}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Whole days until due (negative = overdue) */
export function daysUntil(sql?: string | null): number | null {
  const d = parseSql(sql);
  if (!d) return null;
  const today = ist(new Date());
  today.setUTCHours(0, 0, 0, 0);
  const due = ist(d);
  due.setUTCHours(0, 0, 0, 0);
  return Math.round((due.getTime() - today.getTime()) / 86400000);
}

export function qty(q: number | null | undefined): string {
  if (q === null || q === undefined) return '?';
  return Number.isInteger(q) ? String(q) : String(Number(q.toFixed(3)));
}

export function maskPhone(p?: string | null) {
  if (!p) return '';
  return p.length === 10 ? `${p.slice(0, 5)} ${p.slice(5)}` : p;
}
