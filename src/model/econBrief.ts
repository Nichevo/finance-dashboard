/**
 * The Economy tab's brief: which figures and events stand out right now, by a few plain rules
 * (just out, unusual, a streak, coming soon), plus the helpers the timeline and tiles use.
 * Pure functions of the figures, dates and thresholds; nothing here fetches.
 */
import type { AssumptionDef, Assumptions } from './scenario';
import type { EconDate, EconKey, Indicator, Obs } from './economy';
import { perYear } from './economy';

export const BRIEF_ASSUMPTIONS: AssumptionDef[] = [
  { key: 'count', label: 'Highlights shown', min: 2, max: 8, step: 1, default: 4, format: 'number' },
  { key: 'years', label: 'Unusual: highest or lowest in at least (years)', min: 2, max: 15, step: 1, default: 3, format: 'number' },
  { key: 'bigMove', label: 'Unusual: a move this many times its usual size', min: 1.2, max: 4, step: 0.1, default: 1.5, format: 'number' },
  { key: 'streak', label: 'Streak: moves in the same direction in a row', min: 2, max: 8, step: 1, default: 3, format: 'number' },
  { key: 'soonDays', label: 'Next: big events within (days)', min: 0, max: 14, step: 1, default: 3, format: 'number' },
  { key: 'recentDays', label: 'Changed: released within the last (days)', min: 1, max: 21, step: 1, default: 7, format: 'number' },
];
export const BRIEF_DEFAULTS: Assumptions = Object.fromEntries(BRIEF_ASSUMPTIONS.map((d) => [d.key, d.default]));

export type HighlightKind = 'changed' | 'unusual' | 'streak' | 'next';
export interface Highlight {
  kind: HighlightKind;
  /** Tag text, e.g. "Changed", "Unusual", "Tomorrow". */
  tag: string;
  title: string;
  why: string;
  /** Higher shows first. */
  score: number;
  /** The tile it belongs to, so a tap can open it. */
  id?: string;
}

const DAY = 864e5;
const t0 = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const daysBetween = (from: string, to: string) => Math.round((t0(to) - t0(from)) / DAY);

/** "Today", "Tomorrow", "in 6 days", "Yesterday", "3 days ago". */
export function relDay(date: string, today: string): string {
  const n = daysBetween(today, date);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

/** "Fri 12 Dec" for a date (the year only when it isn't this year's). */
export function dayLabel(date: string, today: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  return `${wd} ${d.getUTCDate()} ${mon}${date.slice(0, 4) !== today.slice(0, 4) ? ` ${date.slice(0, 4)}` : ''}`;
}

/** A weekday name for something within the last week ("Tue"), else the day label. */
export function whenText(date: string, today: string): string {
  const n = daysBetween(date, today);
  if (n === 0) return 'today';
  if (n === 1) return 'yesterday';
  if (n > 0 && n < 7) return `on ${dayLabel(date, today).split(' ')[0]}`;
  return `on ${dayLabel(date, today)}`;
}

// ── Rules ─────────────────────────────────────────────────────────────────────

/**
 * How far back you have to go to find a value as high (or as low) as the newest one, in years.
 * `ever` when nothing in the history matches it. Null with fewer than two observations.
 */
export function extremeAge(obs: Obs[], dir: 'high' | 'low'): { years: number; ever: boolean } | null {
  if (obs.length < 2) return null;
  const last = obs[obs.length - 1];
  for (let i = obs.length - 2; i >= 0; i--) {
    const v = obs[i].value;
    if (dir === 'high' ? v >= last.value : v <= last.value) return { years: (t0(last.date) - t0(obs[i].date)) / (365.25 * DAY), ever: false };
  }
  return { years: (t0(last.date) - t0(obs[0].date)) / (365.25 * DAY), ever: true };
}

/** Moves in the same direction in a row at the end (positive for rises, negative for falls, 0 when the last didn't move). */
export function streak(values: number[]): number {
  let n = 0;
  for (let i = values.length - 1; i > 0; i--) {
    const d = Math.sign(values[i] - values[i - 1]);
    if (!d || (n && Math.sign(n) !== d)) break;
    n += d;
  }
  return n;
}

/** The newest move against the usual (median) size of moves over the history, or null when there's too little. */
export function moveSize(values: number[]): { last: number; usual: number; times: number } | null {
  if (values.length < 6) return null;
  const moves = values.slice(1).map((v, i) => Math.abs(v - values[i]));
  const last = values[values.length - 1] - values[values.length - 2];
  const sorted = moves.slice(0, -1).sort((a, b) => a - b);
  const usual = sorted[Math.floor(sorted.length / 2)];
  return { last, usual, times: usual > 0 ? Math.abs(last) / usual : Math.abs(last) > 0 ? Infinity : 0 };
}

/** Index levels from a list of percentage changes, oldest first (e.g. dairy auctions newest first in). */
export function levelsFromChanges(changesNewestFirst: number[], base = 100): number[] {
  const out = [base];
  for (const c of [...changesNewestFirst].reverse()) out.push(out[out.length - 1] * (1 + c / 100));
  return out;
}

const yrs = (y: number) => (y >= 1.5 ? `${Math.floor(y)} years` : 'a year');

/** A series figure for the brief: its id (tile), name, values and the band it should sit in, if any. */
export interface BriefSeries {
  id: string;
  label: string;
  /** Oldest first. */
  obs: Obs[];
  unit: '%' | 'k' | '';
  /** e.g. inflation's 1–3% target. */
  band?: [number, number];
  bandName?: string;
  why: string;
  /** Falls are good news (unemployment) — only used for wording. */
  lowerIsBetter?: boolean;
}

export function seriesFromIndicator(ind: Indicator, obs: Obs[], extra: Partial<BriefSeries> = {}): BriefSeries {
  return { id: ind.key, label: ind.label.replace(/ \((quarter|year|monthly)\)$/, ''), obs, unit: ind.unit, why: ind.why, ...extra };
}

const fmtV = (v: number, unit: BriefSeries['unit']) => (unit === 'k' ? `${v > 0 ? '+' : ''}${Math.round(v)}k` : unit === '%' ? `${v.toFixed(Math.abs(v) < 10 ? 1 : 0)}%` : v.toFixed(2));

/** Unusual and streak highlights for one series. */
export function seriesHighlights(s: BriefSeries, a: Assumptions = BRIEF_DEFAULTS): Highlight[] {
  const out: Highlight[] = [];
  if (s.obs.length < 3) return out;
  const vals = s.obs.map((o) => o.value);
  const last = vals[vals.length - 1];
  const name = `${s.label} ${fmtV(last, s.unit)}`;
  // Highest or lowest in years.
  for (const dir of ['high', 'low'] as const) {
    const e = extremeAge(s.obs, dir);
    if (e && e.years >= a.years) {
      out.push({ kind: 'unusual', tag: 'Unusual', id: s.id, title: `${name}, ${dir === 'high' ? 'highest' : 'lowest'} ${e.ever ? `in the ${yrs(e.years)} on record` : `in ${yrs(e.years)}`}`, why: s.why, score: 70 + Math.min(20, e.years) });
      break;
    }
  }
  // Outside its band.
  if (s.band && !out.length) {
    const [lo, hi] = s.band;
    if (last > hi || last < lo) out.push({ kind: 'unusual', tag: 'Unusual', id: s.id, title: `${name}, ${last > hi ? 'above' : 'below'} the ${s.bandName ?? `${lo}–${hi}% band`}`, why: s.why, score: 75 });
  }
  // A move bigger than usual.
  const m = moveSize(vals);
  if (!out.length && m && m.times >= a.bigMove && Math.abs(m.last) > 0) {
    out.push({ kind: 'unusual', tag: 'Big move', id: s.id, title: `${name}: ${m.last > 0 ? 'up' : 'down'} ${fmtV(Math.abs(m.last), s.unit === 'k' ? 'k' : '').replace(/^\+/, '')}${s.unit === '%' ? ' points' : ''}, a bigger move than usual`, why: s.why, score: 60 + Math.min(15, m.times * 3) });
  }
  // A streak.
  const n = streak(vals);
  if (Math.abs(n) >= a.streak) {
    out.push({ kind: 'streak', tag: 'Streak', id: s.id, title: `${s.label} ${n > 0 ? 'up' : 'down'} ${Math.abs(n)} times in a row`, why: s.why, score: 50 + Math.abs(n) });
  }
  return out;
}

/** Highlights from the calendar: big events coming soon, and releases or decisions just out (with their figure). */
export function calendarHighlights(dates: EconDate[], today: string, figureFor: (d: EconDate) => string, a: Assumptions = BRIEF_DEFAULTS): Highlight[] {
  const out: Highlight[] = [];
  for (const d of dates) {
    const n = daysBetween(today, d.date);
    const fig = figureFor(d);
    const short = d.title.replace(/ \+ Monetary Policy Statement \(new forecasts\)/, ' and new forecasts');
    if (n >= 0 && n <= a.soonDays && (d.big || d.key)) {
      out.push({ kind: 'next', tag: n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`, id: d.key, title: `${short} ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : `on ${dayLabel(d.date, today).split(' ')[0]}`}`, why: fig ? `${fig}. A surprise can move shares and the NZ dollar.` : 'A surprise can move shares and the NZ dollar.', score: (d.big ? 88 : 72) - n * 4 });
    } else if (n < 0 && -n <= a.recentDays && (d.big || d.key)) {
      out.push({ kind: 'changed', tag: 'Changed', id: d.key, title: `${short} ${whenText(d.date, today)}`, why: fig || 'Just out.', score: (d.big ? 84 : 66) + n });
    }
  }
  return out;
}

/** The highlights to show: best first, at most one per tile, `count` of them. */
export function pickHighlights(all: Highlight[], a: Assumptions = BRIEF_DEFAULTS): Highlight[] {
  const seen = new Set<string>();
  const out: Highlight[] = [];
  for (const h of [...all].sort((x, y) => y.score - x.score)) {
    const k = h.id ? `${h.id}` : h.title;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(h);
    if (out.length >= a.count) break;
  }
  return out;
}

/** The flag a tile shows: its best highlight's kind, if any. */
export function flagFor(id: string, all: Highlight[]): Highlight | null {
  return [...all].filter((h) => h.id === id).sort((x, y) => y.score - x.score)[0] ?? null;
}

/** Observations from the last `years` years (all of them for 0). */
export function lastYears(obs: Obs[], years: number): Obs[] {
  if (!years || !obs.length) return obs;
  const from = t0(obs[obs.length - 1].date) - years * 365.25 * DAY;
  return obs.filter((o) => t0(o.date) >= from);
}

/** Lowest and highest over the last `years` years. */
export function rangeOver(obs: Obs[], years: number): [number, number] | null {
  const s = lastYears(obs, years);
  if (!s.length) return null;
  const v = s.map((o) => o.value);
  return [Math.min(...v), Math.max(...v)];
}

/** The next calendar date for a figure, on or after today. */
export function nextFor(key: EconKey | 'ocr' | string, dates: EconDate[], today: string): EconDate | null {
  return dates.find((d) => d.key === key && d.date >= today) ?? null;
}

/** How many observations a series has a year (for "a year ago"). */
export const perYearOf = perYear;
