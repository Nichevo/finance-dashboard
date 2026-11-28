/**
 * Key events for a company, to mark on its share price chart, and notes on what is going on
 * from its annual reports. Pure functions, so they run in tests.
 *
 * Events come from three places:
 * - automatically from public sources: annual reports and announcements filed with the SEC,
 *   dividend changes and share splits from the price data, and the biggest price moves;
 * - the `companynotes` tab in the sheet, rows with Kind "Event" (anything you or a summary adds).
 *
 * Notes (Kind Summary, Change, Risk, Outlook or anything else) come only from that tab.
 */
import type { Profile } from './company';
import { normName } from './company';
import type { PriceHistory } from './price';

export type EventKind = 'report' | 'results' | 'deal' | 'people' | 'warning' | 'dividend' | 'split' | 'move' | 'note' | 'buy';

/** Groups the chart's event filter offers. */
export type EventGroup = 'filings' | 'dividends' | 'moves' | 'notes' | 'mine';

export interface CompanyEvent {
  date: string;          // yyyy-mm-dd
  kind: EventKind;
  title: string;
  detail?: string;
  url?: string;
  /** For dividends and price moves: whether it was good or bad news. */
  tone?: 'good' | 'bad';
}

export const groupOf = (k: EventKind): EventGroup =>
  k === 'dividend' || k === 'split' ? 'dividends' : k === 'move' ? 'moves' : k === 'note' ? 'notes' : k === 'buy' ? 'mine' : 'filings';

/** 8-K item numbers worth a marker, and what kind of event each is. Routine ones (votes, "other news") are left off. */
const ITEM_KIND: Record<string, EventKind> = {
  '2.02': 'results', '1.01': 'deal', '1.02': 'deal', '2.01': 'deal', '5.01': 'deal', '5.02': 'people',
  '2.05': 'warning', '2.06': 'warning', '4.02': 'warning', '1.05': 'warning', '3.01': 'warning', '2.03': 'deal',
};
const KIND_RANK: EventKind[] = ['warning', 'deal', 'people', 'results'];

/** Annual reports and the notable announcements in the SEC's list (results, deals, management changes, warnings). */
export function secEvents(p: Profile): CompanyEvent[] {
  const out: CompanyEvent[] = p.annual.map((f) => ({
    date: f.filed, kind: 'report' as const, title: `${f.form} annual report`, detail: f.period ? `Year to ${f.period}` : undefined, url: f.url,
  }));
  for (const a of p.announcements) {
    const kinds = (a.items ?? []).map((x) => ITEM_KIND[x]).filter(Boolean);
    if (!kinds.length) continue;
    const kind = KIND_RANK.find((k) => kinds.includes(k)) ?? kinds[0];
    out.push({ date: a.filed, kind, title: a.about, detail: `${a.form} announcement`, url: a.url, tone: kind === 'warning' ? 'bad' : undefined });
  }
  return out.filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date));
}

/** Dividends whose amount moved by at least `minChange` against the one before, and every share split. */
export function priceEvents(h: PriceHistory, minChange = 0.1): CompanyEvent[] {
  const out: CompanyEvent[] = [];
  const divs = [...(h.dividends ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  divs.forEach((d, i) => {
    if (!i) return;
    const prev = divs[i - 1].amount;
    if (!(prev > 0) || !(d.amount >= 0)) return;
    const ch = d.amount / prev - 1;
    if (Math.abs(ch) < minChange) return;
    out.push({
      date: d.date, kind: 'dividend', tone: ch > 0 ? 'good' : 'bad',
      title: d.amount === 0 ? 'Dividend stopped' : ch > 0 ? `Dividend raised ${Math.round(ch * 100)}%` : `Dividend cut ${Math.round(-ch * 100)}%`,
      detail: `${prev.toFixed(prev < 1 ? 3 : 2)} to ${d.amount.toFixed(d.amount < 1 ? 3 : 2)} a share`,
    });
  });
  for (const s of h.splits ?? []) {
    out.push({ date: s.date, kind: 'split', title: s.ratio >= 1 ? `Share split ${s.ratio}-for-1` : `Share consolidation 1-for-${Math.round(1 / s.ratio)}`, detail: 'Earlier prices are adjusted for it' });
  }
  return out;
}

/**
 * The biggest moves from one price to the next (a day, week or month, depending on the range),
 * at most `count`, and only those at least `minMove` (a fraction) and three times the typical move.
 */
export function bigMoves(h: PriceHistory, count = 4, minMove = 0.08): CompanyEvent[] {
  const ch: { i: number; r: number }[] = [];
  for (let i = 1; i < h.closes.length; i++) ch.push({ i, r: h.closes[i] / h.closes[i - 1] - 1 });
  if (ch.length < 5) return [];
  const abs = ch.map((c) => Math.abs(c.r)).sort((a, b) => a - b);
  const typical = abs[Math.floor(abs.length / 2)];
  const bar = Math.max(minMove, typical * 3);
  const step = ch.length > 1 ? (Date.parse(h.dates[h.dates.length - 1]) - Date.parse(h.dates[0])) / ch.length / 864e5 : 1;
  const per = step > 20 ? 'month' : step > 4 ? 'week' : 'day';
  return ch
    .filter((c) => Math.abs(c.r) >= bar)
    .sort((a, b) => Math.abs(b.r) - Math.abs(a.r))
    .slice(0, count)
    .map((c) => ({
      date: h.dates[c.i], kind: 'move' as const, tone: c.r > 0 ? 'good' as const : 'bad' as const,
      title: `Price ${c.r > 0 ? 'up' : 'down'} ${Math.round(Math.abs(c.r) * 100)}% in a ${per}`,
      detail: 'A big move: check the news and announcements around this date',
    }));
}

/** One row of the company notes tab. */
export interface CompanyNote {
  company: string;
  ticker: string;
  date: string;          // yyyy-mm-dd, or '' if none was given
  kind: string;          // Summary, Change, Risk, Outlook, Event, or anything else
  title: string;
  detail: string;
  url: string;
  /** The report or year it belongs to, e.g. "FY2025" (optional). */
  period: string;
  /** Who or what wrote it, e.g. "Claude", "Local model", "Me" (optional). */
  by: string;
}

const MON: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

/** A date as yyyy-mm-dd from the sheet's usual ways of writing one (2025-08-27, 27/08/2025, 27 Aug 2025, 27/Aug/2025). */
export function isoDate(s: string): string {
  const t = (s ?? '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = /^(\d{1,2})[\s/\-]([A-Za-z]{3})[A-Za-z]*[\s/\-,]+(\d{4})$/.exec(t);
  if (m && MON[m[2].toLowerCase()]) return `${m[3]}-${MON[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}`;
  m = /^([A-Za-z]{3})[A-Za-z]*\s+(\d{4})$/.exec(t);
  if (m && MON[m[1].toLowerCase()]) return `${m[2]}-${MON[m[1].toLowerCase()]}-01`;
  return '';
}

/** The company notes tab: Company, Ticker, Date, Kind, Headline, Detail, Source, and optionally Period. */
export function readCompanyNotes(grid: string[][] | undefined): CompanyNote[] {
  if (!grid?.length) return [];
  const hi = grid.findIndex((r) => r.some((c) => /^(company|name)$/i.test((c ?? '').trim())));
  if (hi < 0) return [];
  const head = grid[hi].map((h) => (h ?? '').trim().toLowerCase());
  const at = (re: RegExp) => head.findIndex((h) => re.test(h));
  const col = {
    company: at(/^(company|name)$/), ticker: at(/^(ticker|symbol|code)$/), date: at(/^(date|when)$/),
    kind: at(/^(kind|type|category)$/), title: at(/^(headline|title|event|what)$/), detail: at(/^(detail|details|notes?|text|summary)$/),
    url: at(/^(source|link|url)$/), period: at(/^(period|year|report)$/), by: at(/^(written by|by|author|writer)$/),
  };
  const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
  return grid.slice(hi + 1)
    .map((r) => ({
      company: get(r, col.company), ticker: get(r, col.ticker).toUpperCase(), date: isoDate(get(r, col.date)),
      kind: get(r, col.kind) || 'Note', title: get(r, col.title), detail: get(r, col.detail), url: get(r, col.url), period: get(r, col.period), by: get(r, col.by),
    }))
    .filter((n) => (n.company || n.ticker) && (n.title || n.detail));
}

const bare = (t: string) => t.trim().toUpperCase().replace(/\.(NZ|AX|US)$/, '');

/** The notes about one company, matched by ticker (with or without .NZ / .AX) or by name. */
export function notesFor(notes: CompanyNote[], name: string, ticker: string): CompanyNote[] {
  const n = normName(name), t = bare(ticker);
  return notes.filter((x) => (t && x.ticker && bare(x.ticker) === t) || (n && x.company && normName(x.company) === n));
}

const PEOPLE = /people|management|leadership|board|executive|director/i;

/** Notes with Kind "Event" (or "Key event") or "People" (management changes) and a date become chart events. */
export function noteEvents(notes: CompanyNote[]): CompanyEvent[] {
  return notes
    .filter((x) => (/event/i.test(x.kind) || PEOPLE.test(x.kind)) && x.date)
    .map((x) => ({ date: x.date, kind: 'note' as const, title: x.title || x.detail, detail: x.title ? x.detail || undefined : undefined, url: x.url || undefined }));
}

export interface NoteSection {
  key: string;
  label: string;
  notes: CompanyNote[];
}

const SECTIONS: [string, string, RegExp][] = [
  ['summary', "What's going on", /summary|overview|going on/i],
  ['people', 'Management changes', PEOPLE],
  ['change', 'What changed from the year before', /chang/i],
  ['capex', 'Major capital spending', /^(capex|capital( spending| expenditure)?|investment|project)s?$/i],
  ['outlook', 'Outlook and plans', /outlook|guidance|forecast|plan|strategy/i],
  ['risk', 'Risks and things to watch', /risk|watch|concern/i],
  ['view', 'Other views', /view|analys|analyst|opinion|rating/i],
];

/**
 * The non-event notes for the latest report period, in sections. The latest period is the one
 * on the most recent dated note (or, if nothing is dated, the last rows in the tab).
 * Older periods are returned too, newest first, for an "earlier years" list.
 */
export function noteSections(notes: CompanyNote[]): { period: string; date: string; sections: NoteSection[] }[] {
  // Event rows go on the chart and Peer rows into the comparison, not into the notes.
  const text = notes.filter((x) => !/event/i.test(x.kind) && !/peer|compar|competitor|rival/i.test(x.kind));
  if (!text.length) return [];
  const periods: { period: string; date: string; rows: CompanyNote[]; order: number }[] = [];
  text.forEach((x, i) => {
    const key = x.period || x.date.slice(0, 4) || '';
    let p = periods.find((q) => q.period === key);
    if (!p) { p = { period: key, date: '', rows: [], order: i }; periods.push(p); }
    p.rows.push(x);
    if (x.date > p.date) p.date = x.date;
    p.order = i;
  });
  periods.sort((a, b) => b.date.localeCompare(a.date) || b.period.localeCompare(a.period) || b.order - a.order);
  return periods.map((p) => {
    const used = new Set<CompanyNote>();
    const sections: NoteSection[] = [];
    for (const [key, label, re] of SECTIONS) {
      const ns = p.rows.filter((x) => !used.has(x) && re.test(x.kind));
      ns.forEach((x) => used.add(x));
      if (ns.length) sections.push({ key, label, notes: ns });
    }
    const rest = p.rows.filter((x) => !used.has(x));
    if (rest.length) sections.push({ key: 'other', label: 'Other notes', notes: rest });
    return { period: p.period, date: p.date, sections };
  });
}

export interface Marker {
  /** Index in the chart's dates. */
  i: number;
  /** Number shown on the chart and beside the event in the list (1 = earliest). */
  n: number;
  events: CompanyEvent[];
}

/**
 * Places events on a chart's dates: each event goes on the first date on or after it (or the
 * last date, for events in the final interval). Events outside the chart's range are left out.
 * Events on the same point share one numbered marker.
 */
export function placeEvents(events: CompanyEvent[], dates: string[]): Marker[] {
  if (!dates.length) return [];
  const first = dates[0], last = dates[dates.length - 1];
  const byI = new Map<number, CompanyEvent[]>();
  const seen = new Set<string>();
  for (const e of [...events].sort((a, b) => a.date.localeCompare(b.date))) {
    if (e.date < first || e.date > addDays(last, 31)) continue;
    const id = `${e.date}|${e.kind}|${e.title}`;
    if (seen.has(id)) continue;
    seen.add(id);
    let i = dates.findIndex((d) => d >= e.date);
    if (i < 0) i = dates.length - 1;
    // A weekly or monthly point is labelled by the start of its period: put the event on the point it falls in.
    if (i > 0 && dates[i] > e.date && dates.length > 1 && gapDays(dates) > 3) i -= 1;
    byI.set(i, [...(byI.get(i) ?? []), e]);
  }
  return [...byI.entries()].sort((a, b) => a[0] - b[0]).map(([i, evs], k) => ({ i, n: k + 1, events: evs }));
}

function addDays(d: string, n: number): string {
  return new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
}
function gapDays(dates: string[]): number {
  return (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / Math.max(1, dates.length - 1) / 864e5;
}
