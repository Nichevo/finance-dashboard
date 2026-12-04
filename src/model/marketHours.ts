/**
 * Whether a market is open now and when it next opens or closes, from each exchange's regular
 * trading hours in its own time zone (so daylight saving is handled). Holidays: New York and the
 * main European exchanges by their own rules (worked out here), the others from national public
 * holidays (Nager.Date, through /api/econ) when the app has loaded them. Early closes are not
 * included. Pure, so it runs in tests.
 */

export interface Exchange {
  name: string;
  tz: string;
  /** Trading sessions on weekdays, as [open, close] in minutes after local midnight. */
  sessions: [number, number][];
  /** Round-the-clock markets: currencies, or futures with a daily one-hour break. */
  allWeek?: 'fx' | 'futures';
  /** Where its holidays come from: worked-out exchange rules, or a country's public holidays (and region). */
  holidays?: { rules: 'nyse' | 'europe' | 'europe-long' } | { country: string; region?: string };
}

const hm = (h: number, m = 0) => h * 60 + m;
const ex = (name: string, tz: string, holidays: Exchange['holidays'], ...sessions: [number, number][]): Exchange => ({ name, tz, sessions, holidays });

export const EXCHANGES = {
  nzx: ex('NZX', 'Pacific/Auckland', { country: 'NZ' }, [hm(10), hm(16, 45)]),
  asx: ex('ASX', 'Australia/Sydney', { country: 'AU', region: 'AU-NSW' }, [hm(10), hm(16)]),
  us: ex('New York', 'America/New_York', { rules: 'nyse' }, [hm(9, 30), hm(16)]),
  lse: ex('London', 'Europe/London', { country: 'GB', region: 'GB-ENG' }, [hm(8), hm(16, 30)]),
  xetra: ex('Frankfurt', 'Europe/Berlin', { rules: 'europe-long' }, [hm(9), hm(17, 30)]),
  euronext: ex('Euronext', 'Europe/Paris', { rules: 'europe' }, [hm(9), hm(17, 30)]),
  madrid: ex('Madrid', 'Europe/Madrid', { rules: 'europe' }, [hm(9), hm(17, 30)]),
  milan: ex('Milan', 'Europe/Rome', { rules: 'europe-long' }, [hm(9), hm(17, 30)]),
  stockholm: ex('Stockholm', 'Europe/Stockholm', { country: 'SE' }, [hm(9), hm(17, 30)]),
  tokyo: ex('Tokyo', 'Asia/Tokyo', { country: 'JP' }, [hm(9), hm(11, 30)], [hm(12, 30), hm(15, 30)]),
  hk: ex('Hong Kong', 'Asia/Hong_Kong', { country: 'HK' }, [hm(9, 30), hm(12)], [hm(13), hm(16)]),
  korea: ex('Seoul', 'Asia/Seoul', { country: 'KR' }, [hm(9), hm(15, 30)]),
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

/** Day of the week (0 = Sunday), minutes after midnight and the date (YYYY-MM-DD) at that moment in a time zone. */
export function localTime(t: Date, tz: string): { day: number; minutes: number; date: string } {
  let f = fmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
    fmts.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, x.value]));
  return { day: DAYS[p.weekday] ?? 0, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute), date: `${p.year}-${p.month}-${p.day}` };
}

// ── Holidays ──────────────────────────────────────────────────────────────────

/** Holiday dates (YYYY-MM-DD) per country code, loaded from Nager.Date. */
export type HolidayData = Record<string, string[]>;

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

/** Easter Sunday (Gregorian, anonymous algorithm). */
export function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
/** The nth given weekday of a month (n = -1 for the last). */
function nthWeekday(y: number, m: number, wd: number, n: number): string {
  if (n > 0) { const first = iso(y, m, 1); return shift(first, ((wd - weekday(first) + 7) % 7) + (n - 1) * 7); }
  const last = iso(y, m + 1, 0);
  return shift(last, -((weekday(last) - wd + 7) % 7));
}
/** Saturday holidays move to Friday, Sunday ones to Monday. */
const observed = (date: string) => (weekday(date) === 6 ? shift(date, -1) : weekday(date) === 0 ? shift(date, 1) : date);

/** New York Stock Exchange holidays. */
export function nyseHolidays(y: number): string[] {
  const out = [
    nthWeekday(y, 1, 1, 3), nthWeekday(y, 2, 1, 3), shift(easter(y), -2), nthWeekday(y, 5, 1, -1),
    observed(iso(y, 7, 4)), nthWeekday(y, 9, 1, 1), nthWeekday(y, 11, 4, 4), observed(iso(y, 12, 25)),
  ];
  if (y >= 2022) out.push(observed(iso(y, 6, 19)));
  // New Year's Day on a Saturday isn't made up on the Friday before.
  const ny = iso(y, 1, 1);
  if (weekday(ny) !== 6) out.push(observed(ny));
  return out.sort();
}

/** Days the main continental European exchanges close; Frankfurt and Milan also close 24 and 31 December. */
export function europeHolidays(y: number, long: boolean): string[] {
  const e = easter(y);
  const out = [iso(y, 1, 1), shift(e, -2), shift(e, 1), iso(y, 5, 1), iso(y, 12, 25), iso(y, 12, 26)];
  if (long) out.push(iso(y, 12, 24), iso(y, 12, 31));
  return out.sort();
}

/** Nager.Date's answer as dates that close the whole country (or the given region, e.g. AU-NSW). */
export function readNagerHolidays(json: unknown, region?: string): string[] {
  if (!Array.isArray(json)) return [];
  return json.filter((h) => h && typeof h.date === 'string' && (h.global === true || (region && Array.isArray(h.counties) && h.counties.includes(region))))
    .map((h) => String(h.date)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
}

/** Country codes whose public holidays need loading for these symbols. */
export function holidayCountries(symbols: string[]): string[] {
  const out = new Set<string>();
  for (const s of symbols) { const h = exchangeOf(s).holidays; if (h && 'country' in h) out.add(h.country); }
  return [...out].sort();
}

/** True if the exchange is closed all day on that local date for a holiday. */
export function isHoliday(e: Exchange, date: string, data?: HolidayData): boolean {
  const h = e.holidays;
  if (!h) return false;
  const y = Number(date.slice(0, 4));
  if ('rules' in h) return (h.rules === 'nyse' ? nyseHolidays(y) : europeHolidays(y, h.rules === 'europe-long')).includes(date);
  return !!data?.[h.country]?.includes(date);
}

/** True when the market is shut today for a holiday (not just the weekend). */
export function closedForHoliday(symbol: string, now: Date, data?: HolidayData): boolean {
  const e = exchangeOf(symbol);
  if (e.allWeek) return false;
  const l = localTime(now, e.tz);
  return l.day !== 0 && l.day !== 6 && isHoliday(e, l.date, data);
}

/** True while the exchange is in a regular trading session (and not on a holiday). */
export function isOpen(e: Exchange, t: Date, hol?: HolidayData): boolean {
  const { day, minutes, date } = localTime(t, e.tz);
  if (e.allWeek) {
    // New York time: currencies trade from Sunday 5 pm to Friday 5 pm; futures from Sunday 6 pm
    // to Friday 5 pm with a break from 5 pm to 6 pm each weekday.
    if (day === 6) return false;
    if (day === 0) return minutes >= hm(e.allWeek === 'fx' ? 17 : 18);
    if (day === 5 && minutes >= hm(17)) return false;
    return e.allWeek === 'fx' || minutes < hm(17) || minutes >= hm(18);
  }
  if (day === 0 || day === 6) return false;
  if (isHoliday(e, date, hol)) return false;
  return e.sessions.some(([a, b]) => minutes >= a && minutes < b);
}

export interface MarketStatus {
  exchange: string;
  open: boolean;
  /** When it next closes (if open) or opens (if closed); null if not found within 8 days. */
  next: Date | null;
  /** Shut today for a holiday. */
  holiday?: boolean;
}

const STEP = 15 * 60e3;

/** Open or closed now, and the next change. Every session starts and ends on a quarter hour. */
export function marketStatus(symbol: string, now: Date, hol?: HolidayData): MarketStatus {
  const e = exchangeOf(symbol);
  const open = isOpen(e, now, hol);
  let t = Math.floor(now.getTime() / STEP) * STEP + STEP;
  const end = now.getTime() + 8 * 864e5;
  const holiday = !open && closedForHoliday(symbol, now, hol);
  for (; t <= end; t += STEP) if (isOpen(e, new Date(t), hol) !== open) return { exchange: e.name, open, next: new Date(t), ...(holiday ? { holiday } : {}) };
  return { exchange: e.name, open, next: null, ...(holiday ? { holiday } : {}) };
}

/** "in 3h 20m" within a day, otherwise the weekday and time where you are, e.g. "Mon 11:30 am". */
export function whenText(next: Date, now: Date, locale?: string, tz?: string): string {
  const mins = Math.round((next.getTime() - now.getTime()) / 60e3);
  if (mins < 60) return `in ${Math.max(1, mins)}m`;
  if (mins < 24 * 60) return `in ${Math.floor(mins / 60)}h${mins % 60 ? ` ${mins % 60}m` : ''}`;
  return next.toLocaleString(locale, { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz });
}
