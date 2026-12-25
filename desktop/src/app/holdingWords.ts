/** What the cells of the holdings table say: the figure itself, and in words what it is and how it came about. */
import type { Book } from '../model/book';
import { addMonths, dateLabel, MONTH_NAMES } from '../model/dates';
import type { Figures } from '../model/figures';
import { isMissed, worthAt } from '../model/holdingEdit';
import type { Holding, Moved, Worths } from '../model/holdings';
import { dayOf, holdingAt, KINDS_COUNTED, spanOf, summaryAt, WEALTH, yearTo, type HoldingColumn, type HoldingFigure, type Summary } from '../model/holdingsTable';
import type { TableRow } from '../model/planTable';
import { fromPrices } from '../model/priced';
import { dollars, list, money, percent, whole } from './format';

/** The rows at the bottom stand behind the others. */
export type Row = TableRow | { is: Summary; when: string };

export const BOTTOM: Record<Summary, string> = { paid: 'Paid in so far', gain: 'Gain so far', twelve: 'Return, last 12 months', all: 'Return a year, so far', expected: 'Expected a year' };
export const isBottom = (row: Row): row is { is: Summary; when: string } => row.is in BOTTOM;

/** Why there is no return. */
export const THIN = 'No percentage, because hardly anything was in it for most of that time';

const four = new Intl.NumberFormat('en-NZ', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
/** A figure as the table shows it, or with its cents. */
export function figureText({ n, as }: HoldingFigure, withCents = false): string {
  if (n === undefined) return '';
  return as === 'percent' ? percent(n) : as === 'rate' ? four.format(n) : withCents ? money(n) : whole(n);
}

/** The rows at the bottom are about a holding and not about one of its figures, so only its first column has them. */
export const figureOf = (w: Worths, row: Row, c: HoldingColumn): HoldingFigure => (!isBottom(row) ? holdingAt(w, row, c) : c.leads ? summaryAt(w, row.is, c) : { as: 'money' });

/** Everything there is to say it with. */
interface Facts {
  book: Book;
  w: Worths;
  f: Figures;
}

/** The day of a month's values: "21 December 2026" */
const dayText = ({ book, w }: Omit<Facts, 'f'>, month: string) => dateLabel(dayOf(book, w, { is: 'month', when: month, ahead: false }));

/** What time a row is about. */
export function timeText(book: Book, w: Worths, row: Row): string {
  if (row.is === 'now') return '';
  if (isBottom(row)) return BOTTOM[row.is];
  const isAhead = spanOf(w, row)[1] > w.last;
  return `${row.is === 'month' ? dayText({ book, w }, row.when) : `End of ${row.when}`}${isAhead ? ', forecast' : ''}`;
}

const isSome = (n: number) => Math.abs(n) >= 0.5;
const amount = (n: number) => dollars(Math.abs(n));
const paidText = (n: number) => `${amount(n)} ${n > 0 ? 'paid in' : 'taken out'}`;
const grownText = (n: number) => `${amount(n)} ${n > 0 ? 'growth' : 'lost'}`;

const changed = (n: number, time: string) => (isSome(n) ? `${n > 0 ? 'Up' : 'Down'} ${amount(n)} ${time}` : `No change ${time}`);
/** "Up $533 in a month: $400 paid in and $133 growth" */
function moved(paid: number, growth: number, time: string): string {
  const said = changed(paid + growth, time);
  if (isSome(paid) && isSome(growth)) return `${said}: ${paidText(paid)} and ${grownText(growth)}`;
  if (!isSome(paid + growth)) return said;
  return `${said}, all ${isSome(paid) ? (paid > 0 ? 'paid in' : 'taken out') : growth > 0 ? 'growth' : 'lost'}`;
}
/** What a loan or a card did when that isn't only paying it off. */
const owed = (change: number, before: string) => (isSome(change) ? `${amount(change)} ${change > 0 ? 'less' : 'more'} owed than ${before}` : `The same as ${before}`);

/** The holdings that did the most to a figure, the biggest first. */
function madeUpOf(of: Holding[], part: (h: Holding) => number): string {
  const all = of.map((h) => ({ name: h.name, n: part(h) })).filter((x) => isSome(x.n)).sort((a, b) => Math.abs(b.n) - Math.abs(a.n));
  const some = all.slice(0, all.length > 5 ? 4 : 5).map((x) => `${x.name} ${dollars(x.n)}`);
  return list(all.length > 5 ? [...some, `${all.length - 4} more`] : some);
}

export interface Said {
  figure: string;
  says: string;
  /** What there is to add in smaller letters. */
  more: string;
}
type Words = [says: string, more?: string];

/** What was paid in up to a month, and how much of that was there before the table. */
function paidUpTo(facts: Facts, c: HoldingColumn, month: string): Words {
  const starts = c.of.flatMap((h) => facts.w.startOf(h.key) ?? []).filter((x) => x.date.slice(0, 7) <= month);
  const start = starts.reduce((n, x) => n + x.amount, 0);
  return [`Paid in up to ${dayText(facts, month)}`, isSome(start) ? `${dollars(start)} of it is what ${c.is === 'one' ? `it was worth on ${dateLabel(starts[0].date)}, when it came into the table` : 'they were worth when they came into the table'}` : ''];
}

const gainAt = (c: HoldingColumn, month: string): Words => [`Worth ${dollars(c.sums.worth(month) ?? 0)}, with ${dollars(c.sums.added(null, month))} paid in`];

/** What a return says after its percentage, or what a loan costs. `some` is what it is over, when that isn't all of it. */
function returned({ w, f }: Facts, c: HoldingColumn, from: string | null, to: string, some?: string): Words {
  const its = c.sums.earned(from, to);
  if (!its) return [''];
  const time = some ?? `since ${dateLabel(its.since)}`;
  if (c.earns === 'costs') {
    const months = f.months.filter((m) => m > (from ?? '') && m <= to);
    const interest = c.of.reduce((n, h) => n + (h.interest ? f.sum(months.filter((m) => w.at(m, h.key)), h.interest) : 0), 0);
    return [`a year: the interest ${time}, as a part of what you owed`, `${dollars(interest)} interest`];
  }
  const [start, added] = [from === null ? 0 : (c.sums.worth(from) ?? 0), c.sums.added(from, to)];
  return [
    its.isThin ? THIN : its.isYearly ? `a year, like interest on savings, ${time}` : `in all since ${dateLabel(its.since)}, which is less than a year`,
    list([...(isSome(start) ? [`${dollars(start)} at the start`] : []), ...(isSome(added) ? [paidText(added)] : []), `${dollars(c.sums.worth(to) ?? 0)} at the end`]),
  ];
}

function bottomSays(facts: Facts, what: Summary, c: HoldingColumn, { n, isThin }: HoldingFigure): Words {
  const { w } = facts;
  if (what === 'expected') {
    if (c.is !== 'one') return [n === undefined ? '' : 'What you expect of all of them together, going by what each is worth now'];
    if (c.of[0].is === 'loan' || c.of[0].is === 'rate') return [''];
    return n === undefined ? ['Type how much you expect it to grow in a year, such as 5%', 'Its forecasts then go by that'] : ['What you expect it to grow in a year', 'Its forecasts go by this'];
  }
  if (n === undefined && !isThin) return [''];
  if (what === 'paid') return paidUpTo(facts, c, w.last);
  if (what === 'gain') return gainAt(c, w.last);
  return what === 'twelve' ? returned(facts, c, addMonths(w.last, -12), w.last, 'over the last 12 months') : returned(facts, c, null, w.last);
}

/** What came of all of a kind together, or of everything. */
function totalSays({ w }: Facts, c: HoldingColumn, [from, to]: [string, string], time: string, before: string): Words {
  const changeOf = (of: Holding[]) => w.of(of).added(from, to) + w.of(of).growth(from, to);
  if (c.key === 'investment total') return [moved(c.sums.added(from, to), c.sums.growth(from, to), time)];
  if (c.key !== WEALTH) return [c.of[0].is === 'loan' ? owed(changeOf(c.of), before) : changed(changeOf(c.of), time)];
  const parts = Object.entries(KINDS_COUNTED).map(([is, name]) => ({ name: name.toLowerCase(), n: changeOf(c.of.filter((h) => h.is === is)) })).filter((x) => isSome(x.n));
  return [`${changed(changeOf(c.of), time)}${parts.length ? `: ${list(parts.map((x) => `${dollars(x.n)} from ${x.name}`))}` : ''}`];
}

/** Where the money comes from that goes into a holding. */
function sourceOf(book: Book, h: Holding): string {
  const names = (h.paid ?? []).map((key) => book.plan.find((c) => c.key === key)?.name ?? key);
  if (!names.length) return h.plus ? `${dollars(h.plus)} goes into it every month` : h.is === 'investment' ? 'Nothing in Planning goes into it, so every change counts as growth' : '';
  const s = names.length > 1 ? '' : 's';
  return `${list(names)} in Planning ${h.is === 'loan' ? `pay${s} it off` : `go${s && 'es'} into it`}${h.plus ? `, and ${dollars(h.plus)} every month` : ''}`;
}

const monthName = (day: string) => MONTH_NAMES[Number(day.slice(5, 7)) - 1];
/** Why money counts in a month that it didn't move in. */
function underwayText({ amount: n, date, was = date, isRough }: Moved): string {
  const why = was > date ? `this value ${n > 0 ? 'already has it' : 'is already without it'}` : `the value before it ${n > 0 ? 'didn’t have it yet' : 'still had it'}`;
  return `The ${amount(n)} of ${isRough ? '' : `${Number(was.slice(8))} `}${monthName(was)} counts here, because ${why}`;
}

/** What one holding was worth in a month, or at the end of a year. */
function worthSays({ book, w, f }: Facts, row: Exclude<TableRow, { is: 'now' }>, c: HoldingColumn, n: number | undefined, time: string, before: string): Words {
  const [h] = c.of;
  const [from, to] = spanOf(w, row);
  const isMonth = row.is === 'month';
  const entry = isMonth ? worthAt(book, row.when, h.key) : null;
  if (h.is === 'rate') return [n === undefined ? 'No rate for this month, so the last one before it counts' : `What one New Zealand dollar buys in ${h.name}`];
  const source = sourceOf(book, h);

  const isOnItsOwn = isMonth && n !== undefined && entry === null && !isMissed(book, row.when, h.key);
  if (row.is === 'month' && (row.ahead || isOnItsOwn)) {
    const step = w.step(row.when, h.key);
    if (entry !== null) return ['Typed in', step && `Its forecast is ${dollars(step.before + step.growth + step.added)}`];
    if (!step) return ['No forecast'];
    const parts = [
      `${dollars(step.before)} the month before`,
      ...(isSome(step.growth) ? [`${grownText(step.growth)} at ${percent(h.rate ?? 0)} a year`] : []),
      ...(isSome(step.added) ? [h.is === 'loan' && step.added > 0 ? `${amount(step.added)} paid off` : paidText(step.added)] : []),
    ];
    return [parts.length > 1 ? list(parts) : 'The same as the month before', source];
  }
  if (n === undefined) return [isMonth ? 'No value for this month' : ''];
  const month = monthName(to);
  if (isMonth && entry === null) return [`No value typed in for ${month}, so it goes on from the month before`, source];
  if (isMonth && w.at(from, h.key) === undefined) return [`Its first value${w.startOf(h.key) ? ', which counts as paid in' : ''}`, source];

  const [paid, growth] = [c.sums.added(from, to), c.sums.growth(from, to)];
  if (h.is === 'account') return [changed(paid + growth, time), h.paid?.length ? source : ''];
  if (h.is === 'loan') {
    const interest = h.interest ? f.sum(isMonth ? [row.when] : f.months.filter((m) => m.startsWith(row.when)), h.interest) : 0;
    return [h.paid?.length && paid + growth >= 0.5 ? `${amount(paid + growth)} paid off ${time}${isSome(interest) ? `, besides ${amount(interest)} interest` : ''}` : owed(paid + growth, before), source];
  }
  const its = h.is === 'investment' ? c.sums.earned(...yearTo(w, row)) : undefined;
  const back = its?.isYearly && !its.isThin ? `${percent(its.rate)} return ${isMonth ? 'over 12 months' : time}. ` : '';
  const underway = isMonth ? w.underway(row.when, h.key).map(underwayText) : [];
  const guess = isMonth && w.isGuessed(row.when, h.key) ? `${month}’s payments are still the forecast. ` : '';
  return [moved(paid, growth, time), underway.length ? underway.join('. ') : `${guess}${back}${source}`];
}

/** What a cell means. */
export function holdingSays(book: Book, w: Worths, f: Figures, row: Row, c: HoldingColumn): Said {
  const facts = { book, w, f };
  const its = figureOf(w, row, c);
  const said = ([says, more = '']: Words): Said => ({ figure: figureText(its, true), says, more });
  if (row.is === 'now') return said(['']);
  if (isBottom(row)) return said(c.leads ? bottomSays(facts, row.is, c, its) : ['']);

  const span = spanOf(w, row);
  const isMonth = row.is === 'month';
  const [time, before] = isMonth ? ['in a month', 'the month before'] : [`in ${row.when}`, 'the year before'];
  if (c.is === 'added') return said([`Paid into your investments ${isMonth ? 'since the month before' : time}`, madeUpOf(c.of, (h) => w.of([h]).added(...span))]);
  if (c.is === 'growth') return said([`How much more they are worth than ${before}, besides what was paid in`, madeUpOf(c.of, (h) => w.of([h]).growth(...span))]);
  if (c.is === 'return' || c.show === 'rate') return said(returned(facts, c, ...yearTo(w, row), isMonth ? 'over the 12 months up to this one' : time));
  if (c.show !== 'worth') return said(its.n === undefined ? [''] : c.show === 'paid' ? paidUpTo(facts, c, span[1]) : gainAt(c, span[1]));
  if (c.is === 'one') {
    const [says, more = ''] = worthSays(facts, row, c, its.n, time, before);
    const filled = isMonth && fromPrices(book, row.when, c.key) ? 'Filled in from the prices of that day' : '';
    return said([says, [filled, more].filter(Boolean).join('. ')]);
  }
  return said(its.n === undefined ? [''] : totalSays(facts, c, span, time, before));
}
