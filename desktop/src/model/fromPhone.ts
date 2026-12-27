/**
 * What was typed on a phone for the tool: what can be typed there, what each entry would change, and putting it in.
 * Nothing goes in by itself.
 */
import type { CanEnter, PhoneEntry } from '../../../src/data/entries';
import type { Book, PlanColumn } from './book';
import { monthLabel, monthOf } from './dates';
import { readEntry, type Entry } from './entry';
import { figuresOf, lastOver, type Figures } from './figures';
import { canType, enterWorth, hiddenHoldings, worthAt } from './holdingEdit';
import { worthsOf, type Holding } from './holdings';
import { fullName, mainOf } from './planColumns';
import { canEnter, enter, entryAt } from './planEdit';
import { hiddenColumns } from './planHide';
import { isPriced } from './priced';
import { notesOf } from './shape';
import { catKey, cents, toAmount } from './text';
import { readWorth } from './worthEntry';

/** A phone doesn't need the whole plan. */
const MONTHS = 24;
/** Entries that were dealt with this long ago are gone from every device. */
const REMEMBERED = 500;

/** What the app gets, so that a phone can offer the same names. */
export function canEnterIn(book: Book, today: string): CanEnter {
  const f = figuresOf(book);
  const hidden = hiddenColumns(book, f);
  const w = worthsOf(book, f);
  const away = hiddenHoldings(book, w);
  const byKey = new Map(book.plan.map((c) => [c.key, c]));
  const lastOf = (h: Holding) => w.months.findLast((m) => m <= monthOf(today) && worthAt(book, m, h.key) !== null);
  return {
    months: f.months.filter((m) => m > f.over).slice(0, MONTHS),
    plan: mainOf(book.plan)
      .filter((c) => c.holds !== 'total' && c.holds !== 'words' && !hidden.has(c.key))
      .map((c) => ({ key: c.key, name: fullName(book.plan, c), under: byKey.get(c.under ?? '')?.name ?? '' })),
    // Prices fill in the others by themselves.
    worth: book.holdings
      .filter((h) => h.is !== 'rate' && !away.has(h.key) && !isPriced(book, h))
      .map((h) => {
        const month = lastOf(h);
        return { key: h.key, name: h.name, last: month ? String(worthAt(book, month, h.key)) : '', month: month ?? '' };
      }),
    done: book.fromPhone ?? [],
  };
}

/** The entries of all devices that the tool hasn't dealt with, oldest first. */
export function phoneWaiting(book: Book, entries: PhoneEntry[]): PhoneEntry[] {
  const seen = new Set(book.fromPhone);
  return [...entries].sort((a, b) => a.at.localeCompare(b.at)).filter((e) => !seen.has(e.id) && seen.add(e.id));
}

/** What an entry comes to here. */
export interface Offer {
  entry: PhoneEntry;
  /** What there is in the cell now, and what it would be. Null is an empty cell. */
  was?: Entry | null;
  now?: Entry;
  /** What it comes to now, for something in the plan. */
  figure?: number;
  /** Why it can't be put in. */
  why?: string;
}

function inPlan(book: Book, f: Figures, entry: PhoneEntry, c: PlanColumn): Offer {
  const month = entry.month!;
  const n = toAmount(entry.amount!);
  if (n === null) return { entry, why: `“${entry.amount}” isn’t an amount.` };
  if (month <= lastOver(book)) return { entry, why: `${monthLabel(month)} is over, and has its bank rows now.` };
  if (!canEnter(c, month)) return { entry, why: `${c.name} adds itself up from other columns.` };
  const was = entryAt(book, c, month);
  const figure = f.at(month, c.key) ?? 0;
  const sum = cents(figure + n) / 100;
  // What is planned with a rule, such as "last year", keeps that rule.
  const now = entry.how === 'instead' ? n : typeof was === 'string' ? (readEntry(`=${was} ${n < 0 ? '-' : '+'} ${Math.abs(n)}`, (key) => key) ?? sum) : sum;
  return { entry, was, now, figure };
}

function inHoldings(book: Book, entry: PhoneEntry, h: Holding, today: string): Offer {
  const rates = new Set(book.holdings.filter((x) => x.is === 'rate').map((x) => catKey(x.name)));
  const now = readWorth(entry.amount!, rates);
  if (now === undefined || now === null) return { entry, why: `“${entry.amount}” can’t be read as a value.` };
  if (entry.month! > monthOf(today) || !canType(h, entry.month!, today)) return { entry, why: `${monthLabel(entry.month!)} hasn’t begun.` };
  return { entry, was: worthAt(book, entry.month!, h.key), now };
}

export function offerOf(book: Book, entry: PhoneEntry, today: string, f = figuresOf(book)): Offer {
  if (entry.is === 'note') return { entry };
  const c = entry.is === 'plan' && book.plan.find((x) => x.key === entry.key);
  if (c) return inPlan(book, f, entry, c);
  const h = entry.is === 'worth' && book.holdings.find((x) => x.key === entry.key);
  return h ? inHoldings(book, entry, h, today) : { entry, why: `There is no ${entry.name} here any more.` };
}

/** The entries are dealt with, whether they were put in or not. */
export const settle = (book: Book, entries: PhoneEntry[]): Book => ({ ...book, fromPhone: [...(book.fromPhone ?? []), ...entries.map((e) => e.id)].slice(-REMEMBERED) });

/** Puts these in, each on top of the one before it. What can't be put in stays waiting. */
export function putIn(book: Book, entries: PhoneEntry[], today: string): Book {
  let next = book;
  for (const entry of entries) {
    const { why, now } = offerOf(next, entry, today);
    if (why || now === undefined) continue;
    const { month = '', key = '', note } = entry;
    if (entry.is === 'worth') next = enterWorth(next, [{ when: month, key, entry: now }], today);
    else {
      next = enter(next, [{ when: month, key, entry: now }]);
      // A column such as one-off costs has another one beside it that says what they are for.
      const words = note ? notesOf(next.plan, key) : undefined;
      const said = words && next.words[month]?.[words.key];
      if (words) next = enter(next, [{ when: month, key: words.key, entry: said ? `${said}, ${note}` : note! }]);
    }
    next = settle(next, [entry]);
  }
  return next;
}

