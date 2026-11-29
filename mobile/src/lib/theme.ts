export const C = {
  bg: '#F6F5F2',
  card: '#FFFFFF',
  ink: '#1C1917',
  sub: '#78716C',
  line: '#ECEAE5',
  brand: '#0F766E',
  brandDark: '#115E59',
  brandSoft: '#CCFBF1',
  accent: '#F59E0B',
  danger: '#B91C1C',
  dangerSoft: '#FEE2E2',
  warn: '#B45309',
  warnSoft: '#FEF3C7',
  ok: '#15803D',
  okSoft: '#DCFCE7',
  mic: '#DC2626',
};

export const R = { sm: 10, md: 14, lg: 20, xl: 28 };

export const T = {
  h1: { fontSize: 26, fontWeight: '800' as const, color: C.ink },
  h2: { fontSize: 20, fontWeight: '700' as const, color: C.ink },
  h3: { fontSize: 17, fontWeight: '700' as const, color: C.ink },
  body: { fontSize: 16, color: C.ink },
  small: { fontSize: 13, color: C.sub },
  money: { fontVariant: ['tabular-nums' as const] },
};

export const STATUS_COLORS: Record<string, { fg: string; bg: string }> = {
  PAID: { fg: C.ok, bg: C.okSoft },
  PARTIALLY_PAID: { fg: C.warn, bg: C.warnSoft },
  UNPAID: { fg: C.danger, bg: C.dangerSoft },
  OVERDUE: { fg: '#fff', bg: C.danger },
};
