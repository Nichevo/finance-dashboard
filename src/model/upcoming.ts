/**
 * Coming up: each company's next results and dividend dates. Pure, so it runs in tests.
 *
 * Nothing here is an announced date unless it comes from the sheet. Results are estimated from the
 * dates of past results announcements (SEC 8-K item 2.02, roughly every quarter) or the last annual
 * report a year on; dividends from the same dividend a year earlier (Yahoo's price history). Dated
 * rows in the `Company notes` tab (Kind `Upcoming` or `Event`, a date still ahead) are shown as given.
 */
import type { CompanyNote } from './events';

export interface Upcoming {
  date: string;            // yyyy-mm-dd
  kind: 'results' | 'annual' | 'dividend' | 'note';
  title: string;
  detail?: string;
  /** True when worked out from last year's pattern rather than announced. */
  estimate: boolean;
  url?: string;
}

const DAY = 864e5;
const t = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(t(d) + n * DAY);

/** Next results date from past results announcements: quarterly if they come about every three months, else half-yearly or yearly. */
export function nextResults(past: string[], today: string): Upcoming | null {
  const ds = [...new Set(past.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today))].sort().reverse();
  if (!ds.length) return null;
  const gaps = ds.slice(0, 4).slice(1).map((d, i) => (t(ds[i]) - t(d)) / DAY);
  const typical = gaps.length ? gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : 365;
  const step = typical < 135 ? 91 : typical < 270 ? 182 : 364;
  // Results usually land in the same week as a year before: use that when we have it.
  const yearAgo = ds.find((d) => t(d) <= t(addDays(today, -364 + step)) && t(d) > t(addDays(today, -364)));
  let next = yearAgo ? addDays(yearAgo, 364) : addDays(ds[0], step);
  while (next < today) next = addDays(next, step);
  if (t(next) - t(today) > 400 * DAY) return null;
  return { date: next, kind: 'results', title: step === 91 ? 'Quarterly results' : step === 182 ? 'Half-year results' : 'Annual results', detail: `Last were ${ds[0]}`, estimate: true };
}

/** Next annual report, a year after the last one was filed. */
export function nextAnnual(filed: string[], today: string): Upcoming | null {
  const last = filed.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().at(-1);
  if (!last) return null;
  let next = addDays(last, 364);
  while (next < today) next = addDays(next, 364);
  return { date: next, kind: 'annual', title: 'Annual report', detail: `Last filed ${last}`, estimate: true };
}

/** Dividends expected in the coming year: each one paid in the last year, a year on (same weekday), with last year's amount. */
export function nextDividends(divs: { date: string; amount: number }[] | undefined, today: string, currency = ''): Upcoming[] {
  const from = addDays(today, -364);
  return (divs ?? [])
    .filter((d) => d.date > from && d.date <= today)
    .map((d) => ({
      date: addDays(d.date, 364), kind: 'dividend' as const, title: 'Dividend (ex-date)',
      detail: `${d.amount.toFixed(d.amount < 1 ? 3 : 2)}${currency ? ` ${currency}` : ''} a share a year ago`, estimate: true,
    }))
    .filter((d) => d.date >= today);
}

/** Dated notes still ahead: Kind Upcoming, Event, Results or Dividend. */
export function upcomingNotes(notes: CompanyNote[], today: string): Upcoming[] {
  return notes
    .filter((n) => n.date && n.date >= today && /upcoming|event|result|dividend|agm|meeting/i.test(n.kind))
    .map((n) => ({ date: n.date, kind: 'note' as const, title: n.title || n.detail, detail: n.title ? n.detail || undefined : undefined, estimate: false, url: n.url || undefined }));
}

/**
 * Everything for one company in the next `days` days, soonest first. Sheet rows win: an estimate of the
 * same sort (results / dividend) within three weeks of a sheet row is dropped.
 */
export function comingUp(items: Upcoming[], today: string, days = 90): Upcoming[] {
  const end = addDays(today, days);
  const inRange = items.filter((x) => x.date >= today && x.date <= end);
  const given = inRange.filter((x) => !x.estimate);
  const sortOf = (x: Upcoming) => (x.kind === 'dividend' || /dividend/i.test(x.title) ? 'div' : x.kind === 'note' && !/result|report|earnings/i.test(x.title) ? 'other' : 'res');
  const kept = inRange.filter((x) => !x.estimate || !given.some((g) => sortOf(g) === sortOf(x) && Math.abs(t(g.date) - t(x.date)) <= 21 * DAY));
  // An annual report estimate next to a results estimate is the same event: keep the results one.
  const out = kept.filter((x) => x.kind !== 'annual' || !kept.some((y) => y.kind === 'results' && Math.abs(t(y.date) - t(x.date)) <= 21 * DAY));
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
