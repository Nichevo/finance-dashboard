/** What the graphs beside the holdings table show: what you own and owe over the years, and what the investments returned. */
import type { Book } from './book';
import { addMonths } from './dates';
import { isCounted, type Holding, type Worths } from './holdings';
import { rateOf } from './returns';

/** Months that are over, from the first one with a value. */
const monthsOf = (w: Worths) => w.months.filter((m) => m <= w.last);

/**
 * The first month with something in the investments, when money had gone into them before it: the months before that only have
 * no values, so your wealth would jump up from too little.
 */
function fromValues(w: Worths, investments: Holding[]): string | undefined {
  const its = w.of(investments);
  const first = w.months.find((m) => (its.worth(m) ?? 0) >= 1);
  const since = its.earned(null, w.last)?.since;
  return first && since && since.slice(0, 7) < first ? first : undefined;
}

/** What the money is split into: what kind of thing it is, or each thing by itself. */
export type Split = 'all' | 'own' | 'owe';

export interface HistoryPart {
  key: string;
  name: string;
  /** What is owed is below zero. */
  values: number[];
  /** Where it stands on what is under it, or hangs from what is over it. */
  from: number[];
  to: number[];
}

export interface History {
  months: string[];
  /** From the top down. */
  parts: HistoryPart[];
  /** Everything together: your wealth, what you own, or what you owe. */
  total: number[];
}

/** So many can still be told apart. The smallest of any others go together. */
const MOST = 8;

/**
 * What you own and owe in every month up to the last values. What is below zero is owed, also when it is an account, and a card
 * that is above zero for once is money that you have.
 */
export function historyOf({ holdings }: Pick<Book, 'holdings'>, w: Worths, split: Split): History | null {
  const counted = holdings.filter(isCounted);
  const from = split === 'owe' ? undefined : fromValues(w, counted.filter((h) => h.is === 'investment'));
  const months = monthsOf(w).filter((m) => !from || m >= from);
  const over = (h: Holding) => months.map((m) => Math.max(0, w.at(m, h.key) ?? 0));
  const under = (h: Holding) => months.map((m) => Math.min(0, w.at(m, h.key) ?? 0));
  const sum = (all: number[][]) => months.map((_, i) => all.reduce((n, values) => n + values[i], 0));
  const each = (of: (h: Holding) => number[]) => {
    const some = counted.map((h) => ({ key: h.key, name: h.name, values: of(h) })).filter((p) => p.values.some((n) => Math.abs(n) >= 0.5));
    if (some.length <= MOST) return some;
    const most = (values: number[]) => Math.max(...values.map(Math.abs));
    const big = new Set([...some].sort((a, b) => most(b.values) - most(a.values)).slice(0, MOST - 1));
    const small = some.filter((p) => !big.has(p));
    return [...some.filter((p) => big.has(p)), { key: 'others', name: `${small.length} others`, values: sum(small.map((p) => p.values)) }];
  };
  const kinds = () => [
    { key: 'investments', name: 'Investments', values: sum(counted.filter((h) => h.is === 'investment').map(over)) },
    { key: 'accounts', name: 'Accounts', values: sum(counted.filter((h) => h.is !== 'investment').map(over)) },
    { key: 'owed', name: 'Owed', values: sum(counted.map(under)) },
  ].filter((p) => p.values.some((n) => Math.abs(n) >= 0.5));
  const parts = split === 'all' ? kinds() : each(split === 'own' ? over : under);
  if (months.length < 2 || !parts.length) return null;
  const isOver = (p: (typeof parts)[number]) => p.values.some((n) => n > 0);
  const stacked = parts.map((p, i): HistoryPart => {
    const between = isOver(p) ? parts.slice(i + 1).filter(isOver) : parts.slice(0, i).filter((x) => !isOver(x));
    const from = sum(between.map((x) => x.values));
    return { ...p, from, to: from.map((n, m) => n + p.values[m]) };
  });
  return { months, parts: stacked, total: sum(parts.map((p) => p.values)) };
}

/** What these returned over the twelve months up to each month. NaN for as long as there is less than a year to go by. */
function returnsOf(w: Worths, some: Holding[], months: string[]): number[] {
  const its = w.of(some);
  return months.map((m) => {
    const got = its.earned(addMonths(m, -12), m);
    return got?.isYearly ? (rateOf(got) ?? NaN) : NaN;
  });
}

export interface Returned {
  /** From the first month with a whole year before it. */
  months: string[];
  all: number[];
  /** The investment that someone is in, when it has returned something as well. */
  one?: { name: string; values: number[] };
  /** What all of them returned a year since the beginning. */
  soFar?: { rate: number; since: string };
}

export function returnedOver({ holdings }: Pick<Book, 'holdings'>, w: Worths, one?: Holding): Returned | null {
  const months = monthsOf(w);
  const some = holdings.filter((h) => h.is === 'investment');
  const all = returnsOf(w, some, months);
  const first = all.findIndex(Number.isFinite);
  if (first < 0 || months.length - first < 2) return null;
  const its = one?.is === 'investment' && some.length > 1 ? returnsOf(w, [one], months).slice(first) : [];
  const ever = w.of(some).earned(null, w.last);
  const rate = rateOf(ever);
  return {
    months: months.slice(first),
    all: all.slice(first),
    ...(its.filter(Number.isFinite).length > 1 ? { one: { name: one!.name, values: its } } : {}),
    ...(ever?.isYearly && rate !== undefined ? { soFar: { rate, since: ever.since } } : {}),
  };
}
