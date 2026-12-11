/**
 * The economy side of Market update: NZ figures, an economic calendar, NZ interest rates,
 * commodities and an IMF country comparison with forecasts. Pure, so it runs in tests.
 *
 * Sources (all free, no key, through this site's /api/econ function):
 * - FRED (St. Louis Fed) CSVs for NZ and US series, most of them copied from the OECD and BIS.
 * - The IMF World Economic Outlook (DataMapper API) for country figures and forecasts.
 * Things no free source carries (mortgage rates, the dairy auction, the RBNZ's own OCR track)
 * come from settings in the sheet, filled by hand or by the monthly notes run.
 */

export interface Obs { date: string; value: number }

// ── Reading the sources ───────────────────────────────────────────────────────

/** FRED's CSV: "observation_date,SERIES" then one "YYYY-MM-DD,value" line each ("." means missing). */
export function readFredCsv(text: string): Obs[] {
  const lines = String(text || '').trim().split(/\r?\n/);
  if (!lines.length || !/^(observation_date|date),/i.test(lines[0])) return [];
  const out: Obs[] = [];
  for (const line of lines.slice(1)) {
    const [d, v] = line.split(',');
    const n = Number(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d ?? '') && v !== '.' && v?.trim() !== '' && Number.isFinite(n)) out.push({ date: d, value: n });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** IMF DataMapper JSON: { values: { INDICATOR: { NZL: { "2026": 1.2, … } } } } as country → year → value. */
export function readImf(json: unknown, indicator: string): Record<string, Record<string, number>> {
  const v = (json as { values?: Record<string, Record<string, Record<string, unknown>>> })?.values?.[indicator];
  const out: Record<string, Record<string, number>> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [c, years] of Object.entries(v)) {
    const row: Record<string, number> = {};
    for (const [y, n] of Object.entries(years ?? {})) if (typeof n === 'number' && Number.isFinite(n)) row[y] = n;
    out[c] = row;
  }
  return out;
}

// ── Series arithmetic ─────────────────────────────────────────────────────────

/** Observations a year apart: 12 for monthly data, 4 for quarterly, 1 for yearly. */
export function perYear(obs: Obs[]): number {
  if (obs.length < 2) return 12;
  const a = Date.parse(obs[obs.length - 2].date), b = Date.parse(obs[obs.length - 1].date);
  const days = (b - a) / 864e5;
  return days > 300 ? 1 : days > 60 ? 4 : days > 20 ? 12 : 52;
}

/** An index turned into its change over a year, in percent. */
export function yearOnYear(obs: Obs[]): Obs[] {
  const n = perYear(obs);
  const out: Obs[] = [];
  for (let i = n; i < obs.length; i++) if (obs[i - n].value) out.push({ date: obs[i].date, value: (obs[i].value / obs[i - n].value - 1) * 100 });
  return out;
}

/** A level turned into its change since the observation before (e.g. jobs added in a month). */
export function changes(obs: Obs[]): Obs[] {
  return obs.slice(1).map((o, i) => ({ date: o.date, value: o.value - obs[i].value }));
}

export interface Latest { date: string; value: number; prev: number | null; prevDate: string; yearAgo: number | null }

export function latest(obs: Obs[]): Latest | null {
  if (!obs.length) return null;
  const last = obs[obs.length - 1], before = obs[obs.length - 2];
  const n = perYear(obs);
  return { date: last.date, value: last.value, prev: before?.value ?? null, prevDate: before?.date ?? '', yearAgo: obs[obs.length - 1 - n]?.value ?? null };
}

/** "Sep 2026 qtr", "Oct 2026" or "2026" for an observation's period (FRED dates a period by its first day). */
export function periodLabel(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  const mon = (m: number) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m];
  if (n === 1) return String(d.getUTCFullYear());
  if (n === 4) return `${mon(d.getUTCMonth() + 2)} ${d.getUTCFullYear()} qtr`;
  return `${mon(d.getUTCMonth())} ${d.getUTCFullYear()}`;
}

/** True when the newest figure is too old to show as current (the source has stopped, or lags badly). */
export function isStale(date: string, today: string, n: number): boolean {
  const months = n === 1 ? 24 : n === 4 ? 9 : 4;
  return Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`) > months * 30.5 * 864e5;
}

// ── What to show ──────────────────────────────────────────────────────────────

export type EconKey =
  | 'nz_cpi' | 'nz_unemp' | 'nz_gdp' | 'nz_house' | 'nz_3m' | 'nz_10y'
  | 'us_cpi' | 'us_unemp' | 'us_jobs' | 'us_fed' | 'us_10y';

export interface Indicator {
  key: EconKey;
  label: string;
  /** FRED series code (the `econ_series` setting can swap it). */
  series: string;
  /** How the series becomes what's shown: as published, change over a year, or change since last. */
  make: 'level' | 'yoy' | 'change';
  unit: '%' | 'k';
  /** One plain sentence on why it matters. */
  why: string;
}

export const INDICATORS: Indicator[] = [
  { key: 'nz_cpi', label: 'Inflation', series: 'NZLCPALTT01CTGYQ', make: 'level', unit: '%', why: 'Prices compared with a year earlier. The RBNZ aims for 1–3%; above that, rate cuts are less likely.' },
  { key: 'nz_unemp', label: 'Unemployment', series: 'LRUNTTTTNZQ156S', make: 'level', unit: '%', why: 'Rising unemployment usually means slower spending and earlier rate cuts.' },
  { key: 'nz_gdp', label: 'GDP growth (quarter)', series: 'NAEXKP01NZQ657S', make: 'level', unit: '%', why: 'Growth in the economy over the quarter. Two falls in a row is a recession.' },
  { key: 'nz_house', label: 'House prices (year)', series: 'QNZN628BIS', make: 'yoy', unit: '%', why: 'Change in NZ house prices over a year (BIS index).' },
  { key: 'nz_3m', label: '3-month rate', series: 'IR3TIB01NZM156N', make: 'level', unit: '%', why: 'Wholesale rate banks lend to each other at; floating and short fixed mortgages follow it.' },
  { key: 'nz_10y', label: 'NZ 10-year government rate', series: 'IRLTLT01NZM156N', make: 'level', unit: '%', why: 'Long-term borrowing cost; longer fixed mortgages and share valuations follow it.' },
  { key: 'us_cpi', label: 'US inflation', series: 'CPIAUCSL', make: 'yoy', unit: '%', why: 'US prices compared with a year earlier; drives what the Fed does.' },
  { key: 'us_unemp', label: 'US unemployment', series: 'UNRATE', make: 'level', unit: '%', why: 'Part of the monthly US jobs report.' },
  { key: 'us_jobs', label: 'US jobs added', series: 'PAYEMS', make: 'change', unit: 'k', why: 'Jobs added in the month (thousands), the headline of the US jobs report.' },
  { key: 'us_fed', label: 'US Fed rate (top of range)', series: 'DFEDTARU', make: 'level', unit: '%', why: 'The Federal Reserve’s policy rate.' },
  { key: 'us_10y', label: 'US 10-year government rate (monthly)', series: 'IRLTLT01USM156N', make: 'level', unit: '%', why: 'Same monthly basis as the NZ 10-year, for the gap between them.' },
];

export const NZ_SNAPSHOT: EconKey[] = ['nz_cpi', 'nz_unemp', 'nz_gdp', 'nz_house'];
export const NZ_RATES: EconKey[] = ['nz_3m', 'nz_10y'];

/** The `econ_series` setting, "nz_cpi=SERIES; nz_house=SERIES", swaps the FRED series behind a figure. */
export function indicatorsFor(settings: Record<string, string>): Record<EconKey, Indicator> {
  const out = Object.fromEntries(INDICATORS.map((i) => [i.key, { ...i }])) as Record<EconKey, Indicator>;
  for (const part of (settings.econ_series ?? '').split(/[;,\n]/)) {
    const m = /^\s*([a-z0-9_]+)\s*=\s*([A-Za-z0-9_]{2,40})\s*$/.exec(part);
    if (m && out[m[1] as EconKey]) out[m[1] as EconKey].series = m[2].toUpperCase();
  }
  return out;
}

/** The figure shown for an indicator from its raw FRED observations. */
export function shape(ind: Indicator, obs: Obs[]): Obs[] {
  return ind.make === 'yoy' ? yearOnYear(obs) : ind.make === 'change' ? changes(obs) : obs;
}

export interface Figure { key: EconKey; label: string; why: string; unit: '%' | 'k'; value: number; prev: number | null; yearAgo: number | null; period: string; date: string; stale: boolean }

export function figure(ind: Indicator, obs: Obs[] | null | undefined, today: string): Figure | null {
  if (!obs?.length) return null;
  const s = shape(ind, obs);
  const l = latest(s);
  if (!l) return null;
  const n = perYear(s);
  return { key: ind.key, label: ind.label, why: ind.why, unit: ind.unit, value: l.value, prev: l.prev, yearAgo: l.yearAgo, period: periodLabel(l.date, n), date: l.date, stale: isStale(l.date, today, n) };
}

/** "2.4%", "+120k" */
export function figureText(f: Pick<Figure, 'value' | 'unit'>): string {
  return f.unit === 'k' ? `${f.value > 0 ? '+' : ''}${Math.round(f.value)}k` : `${f.value.toFixed(f.value !== 0 && Math.abs(f.value) < 10 ? 1 : 0)}%`;
}

/** Direction since the figure before, "up 0.2", "down 0.1", "steady". */
export function trendText(f: Pick<Figure, 'value' | 'prev' | 'unit'>): string {
  if (f.prev == null) return '';
  const d = f.value - f.prev;
  const small = f.unit === 'k' ? Math.abs(d) < 5 : Math.abs(d) < 0.05;
  if (small) return 'steady';
  return `${d > 0 ? 'up' : 'down'} ${f.unit === 'k' ? `${Math.abs(Math.round(d))}k` : Math.abs(d).toFixed(1)}`;
}

// ── Economic calendar ─────────────────────────────────────────────────────────

export interface EconDate {
  date: string;
  title: string;
  /** The figure the release updates, so its latest value can be shown beside it. */
  key?: EconKey | 'ocr';
  /** Rate decisions and the biggest releases. */
  big?: boolean;
  source: 'built-in' | 'setting' | 'notes';
}

/**
 * Built-in dates, checked against each publisher's own schedule (Dec 2026):
 * RBNZ "OCR decision dates … to Feb 2028"; RBA calendar (decision on the second day);
 * Federal Reserve FOMC calendar (decision on the second day); BLS CPI and Employment Situation schedules.
 * US releases are listed on their New York date and shown a day later, on the NZ date they land.
 */
const RBNZ: [string, boolean][] = [
  ['2026-12-09', true], ['2027-02-10', false], ['2027-03-17', true], ['2027-05-05', false], ['2027-06-16', true],
  ['2027-08-04', false], ['2027-09-15', true], ['2027-10-27', false], ['2027-12-08', true], ['2028-02-09', false],
];
const RBA = ['2026-12-08', '2027-02-09', '2027-03-23', '2027-05-04', '2027-06-22', '2027-08-10', '2027-09-28', '2027-11-02', '2027-12-14'];
const FED = ['2026-12-09', '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-10-27', '2027-11-17'];
const US_CPI = ['2026-12-10', '2027-01-13', '2027-02-11', '2027-03-10', '2027-04-13', '2027-05-12', '2027-06-10', '2027-07-14', '2027-08-11', '2027-09-14', '2027-10-14', '2027-11-10', '2027-12-10'];
const US_JOBS = ['2026-12-04', '2027-01-08', '2027-02-05', '2027-03-05', '2027-04-02', '2027-05-07', '2027-06-04', '2027-07-02', '2027-08-06', '2027-09-03', '2027-10-08', '2027-11-05', '2027-12-03'];

const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);

export const BUILT_IN_DATES: EconDate[] = [
  ...RBNZ.map(([date, mps]) => ({ date, title: mps ? 'RBNZ cash rate decision + Monetary Policy Statement (new forecasts)' : 'RBNZ cash rate decision', key: 'ocr' as const, big: true, source: 'built-in' as const })),
  ...RBA.map((date) => ({ date, title: 'RBA (Australia) cash rate decision', big: true, source: 'built-in' as const })),
  ...FED.map((date) => ({ date: nextDay(date), title: date === '2027-10-27' ? 'US Fed meeting (policy strategy meeting)' : 'US Fed rate decision', key: 'us_fed' as const, big: true, source: 'built-in' as const })),
  ...US_CPI.map((date) => ({ date: nextDay(date), title: 'US inflation (CPI)', key: 'us_cpi' as const, source: 'built-in' as const })),
  ...US_JOBS.map((date) => ({ date: nextDay(date), title: 'US jobs report', key: 'us_jobs' as const, source: 'built-in' as const })),
];

/** The last built-in date: after it the calendar relies on `market_dates` and notes rows. */
export const BUILT_IN_UNTIL = BUILT_IN_DATES.reduce((m, d) => (d.date > m ? d.date : m), '');

/** Which figure a release named in a setting or note updates, from its words. */
export function keyFor(title: string): EconKey | 'ocr' | undefined {
  const t = title.toLowerCase();
  const us = /\bus\b|u\.s\.|american|fed\b|payroll/.test(t);
  if (/\bocr\b|cash rate|rbnz/.test(t) && !/rba|australia/.test(t)) return 'ocr';
  if (/\bfed\b|fomc/.test(t)) return 'us_fed';
  if (/cpi|inflation|consumers? price/.test(t)) return us ? 'us_cpi' : /\bnz\b|new zealand|stats nz/.test(t) ? 'nz_cpi' : undefined;
  if (/payroll|jobs report|non-?farm/.test(t)) return 'us_jobs';
  if (/unemploy|labour market|labor market|household labour/.test(t)) return us ? 'us_unemp' : /\bnz\b|new zealand|stats nz/.test(t) ? 'nz_unemp' : undefined;
  if (/\bgdp\b|gross domestic/.test(t) && /\bnz\b|new zealand|stats nz/.test(t)) return 'nz_gdp';
  if (/house price|reinz|qv\b/.test(t)) return 'nz_house';
  return undefined;
}

const sameEvent = (a: EconDate, b: EconDate) => {
  // A date typed a day or two off the built-in one (time zones, a moved release) is the same release.
  if (a.key && a.key === b.key && Math.abs(Date.parse(`${a.date}T00:00:00Z`) - Date.parse(`${b.date}T00:00:00Z`)) <= 3 * 864e5) return true;
  if (a.date !== b.date) return false;
  const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{3,}/g) ?? []);
  const wa = words(a.title), wb = words(b.title);
  let same = 0;
  for (const w of wa) if (wb.has(w)) same++;
  return (a.key && a.key === b.key) || same >= Math.min(2, wa.size, wb.size);
};

/**
 * The calendar: built-in dates, the `market_dates` setting and Company notes rows whose Company is
 * "Economy" (Kind Upcoming or Event), from `back` days ago to `ahead` days on. A date typed in the
 * sheet replaces a built-in one for the same event.
 */
export function econCalendar(input: {
  marketDates: { date: string; title: string }[];
  notes: { company: string; kind: string; date: string; title: string }[];
  today: string; back?: number; ahead?: number; builtIn?: EconDate[];
}): EconDate[] {
  const { today, back = 7, ahead = 30 } = input;
  const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const from = day(-back), to = day(ahead);
  const typed: EconDate[] = [
    ...input.marketDates.map((d) => ({ date: d.date, title: d.title, key: keyFor(d.title), source: 'setting' as const })),
    ...input.notes.filter((n) => /^(economy|economic|macro)$/i.test(n.company.trim()) && /^(upcoming|event)$/i.test(n.kind.trim()) && /^\d{4}-\d{2}-\d{2}$/.test(n.date))
      .map((n) => ({ date: n.date, title: n.title, key: keyFor(n.title), source: 'notes' as const })),
  ];
  const out: EconDate[] = [];
  for (const d of typed) if (!out.some((x) => sameEvent(x, d))) out.push(d);
  for (const d of input.builtIn ?? BUILT_IN_DATES) if (!out.some((x) => sameEvent(x, d))) out.push(d);
  return out.filter((d) => d.date >= from && d.date <= to).sort((a, b) => a.date.localeCompare(b.date) || Number(!!b.big) - Number(!!a.big));
}

// ── Settings for what no free source carries ──────────────────────────────────

/** "Floating 6.1; 1 year 4.9; 2 years 5.0" as labelled numbers (percent signs allowed). */
export function readLabelled(text: string | undefined): { label: string; value: number }[] {
  return (text ?? '').split(/\s*[;\n]\s*/).map((p) => {
    const m = /^(.*?)[\s:=]+(-?\d+(?:\.\d+)?)\s*%?$/.exec(p.trim());
    return m && m[1].trim() ? { label: m[1].trim(), value: Number(m[2]) } : null;
  }).filter((x): x is { label: string; value: number } => !!x);
}

/** The `gdt` setting: Global Dairy Trade auctions, "2026-12-02 +1.5; 2026-11-18 -0.8" (price index change, %). */
export function readGdt(text: string | undefined): { date: string; change: number }[] {
  return (text ?? '').split(/\s*[;\n]\s*/).map((p) => {
    const m = /^(\d{4}-\d{2}-\d{2})\s+([+-]?\d+(?:\.\d+)?)\s*%?$/.exec(p.trim());
    return m ? { date: m[1], change: Number(m[2]) } : null;
  }).filter((x): x is { date: string; change: number } => !!x).sort((a, b) => b.date.localeCompare(a.date));
}

/** Combined change over the newest `n` auctions, in percent. */
export function gdtRun(list: { change: number }[], n: number): number | null {
  if (list.length < n) return null;
  return (list.slice(0, n).reduce((p, x) => p * (1 + x.change / 100), 1) - 1) * 100;
}

/** The `ocr_track` setting: the RBNZ's own projected cash rate, "2027-03 2.25; 2027-12 2.5". */
export function readOcrTrack(text: string | undefined): { period: string; rate: number }[] {
  return (text ?? '').split(/\s*[;\n]\s*/).map((p) => {
    const m = /^(\d{4}-\d{2})\s+(\d+(?:\.\d+)?)\s*%?$/.exec(p.trim());
    return m ? { period: m[1], rate: Number(m[2]) } : null;
  }).filter((x): x is { period: string; rate: number } => !!x).sort((a, b) => a.period.localeCompare(b.period));
}

/** Where the cash rate is heading by the RBNZ's own track: cuts, rises or a hold, in points. */
export function ocrPath(now: number | null, track: { period: string; rate: number }[]): string {
  if (now == null || !track.length) return '';
  const end = track[track.length - 1];
  const d = end.rate - now;
  const when = periodLabel(`${end.period}-01`, 12);
  if (Math.abs(d) < 0.125) return `The RBNZ expects to hold around ${now.toFixed(2)}% to ${when}.`;
  return `The RBNZ's own track has it ${d < 0 ? 'falling' : 'rising'} to about ${end.rate.toFixed(2)}% by ${when} (${d > 0 ? '+' : ''}${d.toFixed(2)} points).`;
}

/** NZ minus US 10-year rates, in points: a wider positive gap tends to support the NZ dollar. */
export function rateGap(nz: Figure | null, us: Figure | null): { gap: number; prev: number | null; period: string } | null {
  if (!nz || !us || nz.date !== us.date) return null;
  return { gap: nz.value - us.value, prev: nz.prev != null && us.prev != null ? nz.prev - us.prev : null, period: nz.period };
}

// ── Commodities ───────────────────────────────────────────────────────────────

/** Yahoo futures for the commodities card, and why each matters in NZ. `commodities` setting replaces the list. */
export const DEFAULT_COMMODITIES = 'Gold (GC=F), Silver (SI=F), Copper (HG=F), Oil (CL=F), Natural gas (NG=F), Wheat (ZW=F)';
export const COMMODITY_WHY: Record<string, string> = {
  'GC=F': 'Safe haven when markets are nervous.',
  'SI=F': 'Part precious metal, part industrial.',
  'HG=F': 'Used in building and electronics: a guide to world growth.',
  'CL=F': 'Petrol prices and airlines; NZ imports all its fuel.',
  'NG=F': 'US gas price, a guide to world energy costs.',
  'ZW=F': 'Feed and food prices.',
};

// ── Country comparison (IMF) ──────────────────────────────────────────────────

export const COUNTRIES: { code: string; label: string }[] = [
  { code: 'NZL', label: 'NZ' }, { code: 'AUS', label: 'Australia' }, { code: 'USA', label: 'US' }, { code: 'GBR', label: 'UK' },
  { code: 'DEU', label: 'Germany' }, { code: 'JPN', label: 'Japan' }, { code: 'CHN', label: 'China' },
];

export const IMF_INDICATORS: { ind: string; label: string; short: string }[] = [
  { ind: 'NGDP_RPCH', label: 'Economic growth', short: 'Growth' },
  { ind: 'PCPIPCH', label: 'Inflation', short: 'Inflation' },
  { ind: 'LUR', label: 'Unemployment', short: 'Jobless' },
  { ind: 'GGXWDG_NGDP', label: 'Government debt (% of GDP)', short: 'Govt debt' },
];

export interface CountryRow { code: string; label: string; values: Record<string, Record<string, number | null>> }

/** One row per country with each indicator's value for each year asked for (null when missing). */
export function countryTable(data: Record<string, Record<string, Record<string, number>>>, years: string[], countries = COUNTRIES): CountryRow[] {
  return countries.map((c) => ({
    ...c,
    values: Object.fromEntries(IMF_INDICATORS.map((i) => [i.ind, Object.fromEntries(years.map((y) => [y, data[i.ind]?.[c.code]?.[y] ?? null]))])),
  }));
}

/** The years to compare: last year (mostly actual), this year and next (IMF forecasts). */
export function imfYears(today: string): string[] {
  const y = Number(today.slice(0, 4));
  return [String(y - 1), String(y), String(y + 1)];
}

/** How NZ sits against the others on one indicator this year: "highest", "lowest" or "middle of the pack". */
export function rankText(rows: CountryRow[], ind: string, year: string, code = 'NZL'): string {
  const vals = rows.map((r) => ({ code: r.code, v: r.values[ind]?.[year] })).filter((x): x is { code: string; v: number } => x.v != null);
  const me = vals.find((x) => x.code === code);
  if (!me || vals.length < 3) return '';
  const above = vals.filter((x) => x.v > me.v).length;
  if (above === 0) return 'highest';
  if (above === vals.length - 1) return 'lowest';
  return above < vals.length / 3 ? 'near the top' : above > (vals.length * 2) / 3 ? 'near the bottom' : 'middle of the pack';
}

// ── From the monthly notes run ────────────────────────────────────────────────

type NoteLike = { company: string; kind: string; date: string; title: string };
const isEconomy = (n: NoteLike) => /^(economy|economic|macro)$/i.test(n.company.trim());

/**
 * Settings for what no free source carries, filled from Company notes rows with Company `Economy`
 * when the setting itself is empty (the notes run only appends rows, it doesn't edit settings):
 * Kind `Dairy auction` (Date, Headline = the price index change, e.g. `+1.5%`), Kind `Mortgage rates`
 * (Headline as the `mortgage_rates` setting) and Kind `OCR track` (Headline as `ocr_track`); the newest row wins.
 */
export function econSettings(settings: Record<string, string>, notes: NoteLike[]): Record<string, string> {
  const out = { ...settings };
  const rows = notes.filter(isEconomy).sort((a, b) => b.date.localeCompare(a.date));
  const of = (re: RegExp) => rows.filter((n) => re.test(n.kind.trim()));
  if (!out.gdt?.trim()) {
    const g = of(/^(dairy auction|gdt|global dairy trade)$/i).map((n) => `${n.date} ${(/[+-]?\d+(?:\.\d+)?/.exec(n.title) ?? [''])[0]}`).filter((x) => /^\d{4}-\d{2}-\d{2} \S/.test(x));
    if (g.length) out.gdt = g.join('; ');
  }
  if (!out.mortgage_rates?.trim()) { const m = of(/^mortgage rates?$/i)[0]; if (m) out.mortgage_rates = m.title; }
  if (!out.ocr_track?.trim()) { const t = of(/^ocr track$/i)[0]; if (t) out.ocr_track = t.title; }
  return out;
}
