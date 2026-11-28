/**
 * Whether a market is open now and when it next opens or closes, from each exchange's regular
 * trading hours in its own time zone (so daylight saving is handled). Public holidays and early
 * closes are not included. Pure, so it runs in tests.
 */

export interface Exchange {
  name: string;
  tz: string;
  /** Trading sessions on weekdays, as [open, close] in minutes after local midnight. */
  sessions: [number, number][];
  /** Round-the-clock markets: currencies, or futures with a daily one-hour break. */
  allWeek?: 'fx' | 'futures';
}

const hm = (h: number, m = 0) => h * 60 + m;
const ex = (name: string, tz: string, ...sessions: [number, number][]): Exchange => ({ name, tz, sessions });

export const EXCHANGES = {
  nzx: ex('NZX', 'Pacific/Auckland', [hm(10), hm(16, 45)]),
  asx: ex('ASX', 'Australia/Sydney', [hm(10), hm(16)]),
  us: ex('New York', 'America/New_York', [hm(9, 30), hm(16)]),
  lse: ex('London', 'Europe/London', [hm(8), hm(16, 30)]),
  xetra: ex('Frankfurt', 'Europe/Berlin', [hm(9), hm(17, 30)]),
  euronext: ex('Euronext', 'Europe/Paris', [hm(9), hm(17, 30)]),
  madrid: ex('Madrid', 'Europe/Madrid', [hm(9), hm(17, 30)]),
  milan: ex('Milan', 'Europe/Rome', [hm(9), hm(17, 30)]),
  stockholm: ex('Stockholm', 'Europe/Stockholm', [hm(9), hm(17, 30)]),
  tokyo: ex('Tokyo', 'Asia/Tokyo', [hm(9), hm(11, 30)], [hm(12, 30), hm(15, 30)]),
  hk: ex('Hong Kong', 'Asia/Hong_Kong', [hm(9, 30), hm(12)], [hm(13), hm(16)]),
  korea: ex('Seoul', 'Asia/Seoul', [hm(9), hm(15, 30)]),
  fx: { name: 'Currency markets', tz: 'America/New_York', sessions: [], allWeek: 'fx' } as Exchange,
  futures: { name: 'Futures', tz: 'America/New_York', sessions: [], allWeek: 'futures' } as Exchange,
};

const INDEXES: Record<string, Exchange> = {
  '^NZ50': EXCHANGES.nzx, '^AXJO': EXCHANGES.asx, '^FTSE': EXCHANGES.lse, '^GDAXI': EXCHANGES.xetra, '^STOXX50E': EXCHANGES.xetra,
  '^N225': EXCHANGES.tokyo, '^HSI': EXCHANGES.hk,
};

const SUFFIX: Record<string, Exchange> = {
  NZ: EXCHANGES.nzx, AX: EXCHANGES.asx, L: EXCHANGES.lse, DE: EXCHANGES.xetra, F: EXCHANGES.xetra, PA: EXCHANGES.euronext, AS: EXCHANGES.euronext,
  BR: EXCHANGES.euronext, MC: EXCHANGES.madrid, MI: EXCHANGES.milan, ST: EXCHANGES.stockholm, T: EXCHANGES.tokyo, HK: EXCHANGES.hk, KS: EXCHANGES.korea,
};

/** The exchange a Yahoo symbol trades on; US hours for anything else (US shares, ETFs, US rates, the VIX). */
export function exchangeOf(symbol: string): Exchange {
  const s = symbol.toUpperCase();
  if (INDEXES[s]) return INDEXES[s];
  if (/=X$/.test(s)) return EXCHANGES.fx;
  if (/=F$/.test(s)) return EXCHANGES.futures;
  const m = /\.([A-Z]{1,3})$/.exec(s);
  return (m && SUFFIX[m[1]]) || EXCHANGES.us;
}

const fmts = new Map<string, Intl.DateTimeFormat>();
const DAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Day of the week (0 = Sunday) and minutes after midnight at that moment in a time zone. */
export function localTime(t: Date, tz: string): { day: number; minutes: number } {
  let f = fmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
    fmts.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, x.value]));
  return { day: DAYS[p.weekday] ?? 0, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}

/** True while the exchange is in a regular trading session. */
export function isOpen(e: Exchange, t: Date): boolean {
  const { day, minutes } = localTime(t, e.tz);
  if (e.allWeek) {
    // New York time: currencies trade from Sunday 5 pm to Friday 5 pm; futures from Sunday 6 pm
    // to Friday 5 pm with a break from 5 pm to 6 pm each weekday.
    if (day === 6) return false;
    if (day === 0) return minutes >= hm(e.allWeek === 'fx' ? 17 : 18);
    if (day === 5 && minutes >= hm(17)) return false;
    return e.allWeek === 'fx' || minutes < hm(17) || minutes >= hm(18);
  }
  if (day === 0 || day === 6) return false;
  return e.sessions.some(([a, b]) => minutes >= a && minutes < b);
}

export interface MarketStatus {
  exchange: string;
  open: boolean;
  /** When it next closes (if open) or opens (if closed); null if not found within 8 days. */
  next: Date | null;
}

const STEP = 15 * 60e3;

/** Open or closed now, and the next change. Every session starts and ends on a quarter hour. */
export function marketStatus(symbol: string, now: Date): MarketStatus {
  const e = exchangeOf(symbol);
  const open = isOpen(e, now);
  let t = Math.floor(now.getTime() / STEP) * STEP + STEP;
  const end = now.getTime() + 8 * 864e5;
  for (; t <= end; t += STEP) if (isOpen(e, new Date(t)) !== open) return { exchange: e.name, open, next: new Date(t) };
  return { exchange: e.name, open, next: null };
}

/** "in 3h 20m" within a day, otherwise the weekday and time where you are, e.g. "Mon 11:30 am". */
export function whenText(next: Date, now: Date, locale?: string, tz?: string): string {
  const mins = Math.round((next.getTime() - now.getTime()) / 60e3);
  if (mins < 60) return `in ${Math.max(1, mins)}m`;
  if (mins < 24 * 60) return `in ${Math.floor(mins / 60)}h${mins % 60 ? ` ${mins % 60}m` : ''}`;
  return next.toLocaleString(locale, { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz });
}
