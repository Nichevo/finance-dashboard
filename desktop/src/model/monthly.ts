/** What there is to do in a month: the statements and the budget from the 1st, and what everything is worth from the 21st. */
import { checkAccount, checkWise, type Book, type Gap } from './book';
import { addDays, addMonths, monthOf } from './dates';
import { looksBack } from './entry';
import { readyForGoogle, waiting } from './googleSync';
import { valueDate } from './holdings';
import { isWorthForGoogle } from './holdingsToGoogle';
import { leadsOf } from './leads';
import { fullName } from './planColumns';
import { isForGoogle } from './planToGoogle';
import { isPriced } from './priced';
import { localDay } from './prices';
import { KINDS, type Kind } from './statements';

export type StepId = 'statements' | 'categories' | 'balance' | 'bills' | 'plan' | 'rows' | 'totals' | 'compare' | 'prices' | 'values' | 'look' | 'worth' | 'compareWorth';

export interface Step {
  id: StepId;
  /** The tool can see that it is done, or you said so. */
  done: 'tool' | 'you' | null;
  /** What it still needs: names, or a number of something. */
  names?: string[];
  n?: number;
}

export interface Session {
  is: 'start' | 'worth';
  /** The day that it starts, and the month that it is about. */
  from: string;
  about: string;
  steps: Step[];
}

/** The bank tables that don't reach the end of a month yet. A download without its own dates does once it was made after that. */
export function tablesBefore(book: Book, month: string): { kind: Kind; newest: string }[] {
  const end = addDays(`${addMonths(month, 1)}-01`, -1);
  return KINDS.flatMap((kind) => {
    const newest = book.rows.reduce((d, r) => (r.kind === kind && r.date > d ? r.date : d), '');
    // Somebody who never had a row in it doesn't use that bank.
    const isIn = !newest || newest >= end || book.statements.some((s) => s.kind === kind && (s.to ? s.to >= end : localDay(s.added) > end));
    return isIn ? [] : [{ kind, newest }];
  });
}

/** Where the balances of the banks say that rows are missing or in twice, from this month on. */
export const gapsSince = (book: Book, month: string): (Gap & { kind: Kind; currency: string })[] =>
  [checkAccount(book), ...checkWise(book)].flatMap((c) => c?.gaps.filter((g) => monthOf(g.to) >= month).map((g) => ({ ...g, kind: c.kind, currency: c.currency })) ?? []);

/** What was typed on Breakdowns for the month before and isn't there for this one, by what it says more about. */
function billsLeft(book: Book, month: string): { all: number; left: string[] } {
  const isTyped = (m: string, key: string) => {
    const e = book.entered[m]?.[key];
    return e !== undefined && !(typeof e === 'string' && looksBack(e));
  };
  const typed = book.plan.filter((c) => c.detail && c.holds !== 'words' && typeof book.entered[addMonths(month, -1)]?.[c.key] === 'number');
  const left = typed.filter((c) => !isTyped(month, c.key)).map((c) => book.plan.find((p) => p.key === c.under)?.name ?? fullName(book.plan, c));
  return { all: typed.length, left: [...new Set(left)] };
}

const count = (book: Book, isLeft: (book: Book, when: string, key: string) => boolean) =>
  Object.entries(book.changed).reduce((n, [when, cells]) => n + Object.keys(cells).filter((key) => isLeft(book, when, key)).length, 0);

/** Both sessions of a month. `differ` is how many figures were different in the copy of the sheet that was loaded last. */
export function sessionsIn(book: Book, month: string, differ = 0): [Session, Session] {
  const about = addMonths(month, -1);
  const ticked = new Set(book.ticked?.[month] ?? []);
  const step = (id: StepId, isDone: boolean, more: Partial<Step> = {}): Step => ({ id, done: isDone ? 'tool' : ticked.has(id) ? 'you' : null, ...more });
  const isDone = (s: Step) => s.done !== null;
  // Once the tool is on its own, nothing goes to Google any more.
  const leads = leadsOf(book);
  const google = leads === 'alone' ? undefined : book.google;
  const loaded = google ? localDay(google.loaded) : '';

  const statements = step('statements', !tablesBefore(book, about).length);
  const left = waiting(book).length;
  const categories = step('categories', isDone(statements) && !left, { n: left });
  const gaps = gapsSince(book, about).length;
  const bills = billsLeft(book, about);
  const start = [statements, categories, step('balance', isDone(statements) && !gaps, { n: gaps }), ...(bills.all ? [step('bills', !bills.left.length, { names: bills.left })] : []), step('plan', false)];
  if (google) {
    const n = KINDS.reduce((sum, k) => sum + readyForGoogle(book, k).length, 0) + count(book, isForGoogle);
    const rows = step('rows', isDone(categories) && !n, { n });
    // A copy from before the last statements were added can't have their rows.
    const newest = book.statements.reduce((d, s) => (s.added > d ? s.added : d), '');
    start.push(rows);
    if (google.plan && leads === 'google') start.push(step('totals', google.plan.over >= about));
    start.push(step('compare', isDone(rows) && loaded >= `${month}-01` && google.loaded > newest && !differ, { n: differ }));
  }

  const from = valueDate(book, month);
  const before = addMonths(month, -1);
  // What was worth nothing the month before is over.
  const missing = (isWith: boolean) => book.holdings.filter((h) => isPriced(book, h) === isWith && !!book.worth[before]?.[h.key] && book.worth[month]?.[h.key] === undefined).map((h) => h.name);
  const values = step('values', !missing(false).length, { names: missing(false) });
  const worth = [...(book.holdings.some((h) => isPriced(book, h)) ? [step('prices', !missing(true).length, { names: missing(true) })] : []), values, step('look', false)];
  if (google) {
    const n = count(book, isWorthForGoogle);
    const paste = step('worth', isDone(values) && !n, { n });
    worth.push(paste, step('compareWorth', isDone(paste) && loaded >= from && !differ, { n: differ }));
  }
  return [
    { is: 'start', from: `${month}-01`, about, steps: start },
    { is: 'worth', from, about: month, steps: worth },
  ];
}

/** How many steps wait for you today. What everything is worth counts from its day on. */
export const stepsWaiting = (sessions: Session[], today: string) => sessions.reduce((n, s) => n + (s.from <= today ? s.steps.filter((x) => !x.done).length : 0), 0);

/** Ticks these steps of a month, or takes the ticks away. */
export function tickSteps(book: Book, month: string, ids: StepId[], isOn: boolean): Book {
  const had: string[] = book.ticked?.[month] ?? [];
  const now = isOn ? [...had, ...ids.filter((id) => !had.includes(id))] : had.filter((id) => !ids.some((x) => x === id));
  if (now.length === had.length) return book;
  const { [month]: _, ...others } = book.ticked ?? {};
  return { ...book, ticked: now.length ? { ...others, [month]: now } : others };
}
