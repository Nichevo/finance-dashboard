/**
 * What you own and owe: what each of them is worth every month, what went into it, what it earned, and where it goes
 * from here. The values are typed in once a month. The money that goes in is what the plan already has: the bank rows
 * of a category, or the figures of a column that is typed in by hand.
 */
import { rowMonth, spent, type Book, type PlanColumn, type Txn } from './book';
import { addDays, addMonths, monthRange } from './dates';
import type { Entry } from './entry';
import { figuresOf, type Figures } from './figures';
import { earned, type Earned, type Flow } from './returns';
import { catKey } from './text';
import { worthOf, type RateOf } from './worthEntry';

/** Something that is worth an amount in every month. */
export interface Holding {
  /** Its name in small letters, with "$ " in front. */
  key: string;
  name: string;
  /**
   * Your wealth is what the investments, the loans and cards, and the accounts come to. What stands apart isn't counted,
   * such as a child's savings. A rate isn't money: it is what one New Zealand dollar buys in another currency.
   */
  is: 'investment' | 'loan' | 'account' | 'apart' | 'rate';
  /** What it stands under in the table, when it isn't counted. */
  under?: string;
  /** The columns of the plan with the money that goes in. */
  paid?: string[];
  /** Set when that money goes in after the day that the values are for, so that the next month's value has it. */
  later?: true;
  /** What goes in every month besides that, without a column in the plan. */
  plus?: number;
  /** For a loan, the plan's column with its interest. */
  interest?: string;
  /** What it is expected to grow in a year. 0.06 is 6%. */
  rate?: number;
  /** Set when it was added or changed here. Then a copy of the sheet doesn't change it back. */
  mine?: true;
}

/** The holdings with another key for one of the plan's columns. */
export const withPlanKey = (holdings: Holding[], was: string, key: string): Holding[] =>
  holdings.map((h) => (h.paid?.includes(was) || h.interest === was ? { ...h, ...(h.paid ? { paid: h.paid.map((k) => (k === was ? key : k)) } : {}), ...(h.interest === was ? { interest: key } : {}) } : h));

/** The day of the month that the values are for, unless the book has another one for that month. */
export const VALUE_DAY = 21;
/** The day for money that is only known by its month. */
const MIDDLE = 15;
/** Money can be on its way for this many days when the values are taken. It has to be at least this part of them to tell. */
const UNDERWAY = 10;
const LARGE = 0.1;
/** A holding's first value fits what was paid in before it when that would have grown or shrunk by no more than this in a year. */
const LIKELY = 0.5;

const dayIn = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}`;

/** The day that a month's values are for. */
export const valueDate = (book: Pick<Book, 'days'>, month: string) => dayIn(month, book.days[month] ?? VALUE_DAY);

export const isCounted = (h: Holding) => h.is === 'investment' || h.is === 'loan' || h.is === 'account';
/** Whether its months ahead can be worked out from the month before them. What is counted stays as it is without a rule. */
const goesOn = (h: Holding) => isCounted(h) || (h.is === 'apart' && (h.rate !== undefined || !!h.paid?.length || h.plus !== undefined));

/** What a plan's figure means for a holding: money that comes in from it is money that goes out of the holding. */
export const signOf = (c: PlanColumn | undefined) => (c && !c.holds && c.income ? -1 : 1);

/** One holding, or several together. A time goes from the values of one month to those of another, or starts at the very beginning. */
export interface Sums {
  /** Undefined while there is nothing. */
  worth(month: string): number | undefined;
  /** What went in. When something only came into the table during this time, what it was worth then counts as well. */
  added(from: string | null, to: string): number;
  /** What it is worth more than that. */
  growth(from: string | null, to: string): number;
  /** What it returned. For loans that is what they cost: their interest, as a part of what was owed. */
  earned(from: string | null, to: string): Earned | undefined;
}

/** `isPlanned` is money that is only in a forecast yet, and `isRough` is only known by its month. */
export interface Moved extends Flow {
  isPlanned?: true;
  isRough?: true;
  /** The day that it moved, when it counts from another day because the values say so. */
  was?: string;
}

/** What a month comes to when no value is typed in for it. */
export interface Step {
  before: number;
  growth: number;
  added: number;
}

export interface Worths {
  /** From the first month with a value to the last one of the plan. */
  months: string[];
  /** The last month with values that were typed in. The ones after it have forecasts. */
  last: string;
  at(month: string, key: string): number | undefined;
  /** What the exchange rate with this name was in a month, or else the last one before it. */
  rateIn(month: string): RateOf;
  /** What it comes to by going on from the month before. Undefined when it doesn't go on by itself. */
  step(month: string, key: string): Step | undefined;
  /** Whether what went in since the month before is only what was planned, because the bank rows aren't here yet. */
  isGuessed(month: string, key: string): boolean;
  /** What counts in a month although it moved on the other side of its values, or of those before them. */
  underway(month: string, key: string): Moved[];
  /** The first value, when the money that went in before it doesn't explain it. Then it counts as paid in. */
  startOf(key: string): Flow | undefined;
  of(holdings: Holding[]): Sums;
}

/** Everything about one holding, by the number of the month. */
interface Series {
  worth: (number | undefined)[];
  /** The first month with a value. -1 when there is none. */
  first: number;
  /** What went in, in the order of the days. What it had at first counts as well, when nothing explains it. */
  flows: Moved[];
  /** For each month, what went in up to its values, and how many of `flows` that is. */
  paid: number[];
  count: number[];
  /** For a loan, its interest up to each month. */
  interest?: number[];
  isPaidFor: boolean;
}

const byDate = (a: Flow, b: Flow) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

/** When the money of some of the plan's columns moved: bank rows have a day, and other figures only a month. */
function moneyOf(book: Book, f: Figures, keys: Iterable<string>): (key: string) => Moved[] {
  const wanted = new Set(keys);
  const rows = new Map<string, Txn[]>();
  for (const r of book.rows) {
    const key = catKey(r.category ?? '');
    if (!wanted.has(key)) continue;
    const at = `${key}|${rowMonth(r)}`;
    rows.set(at, [...(rows.get(at) ?? []), r]);
  }
  const columns = new Map(book.plan.map((c) => [c.key, c]));
  const done = new Map<string, Moved[]>();
  const find = (key: string): Moved[] => {
    // A category that was taken out of the plan still has its bank rows.
    const c = columns.get(key);
    if (c?.holds === 'total' || c?.holds === 'words') return [];
    const flows: Moved[] = [];
    const put = (month: string, amount: number | undefined, day = MIDDLE, more: Partial<Moved> = {}) => amount && flows.push({ date: dayIn(month, day), amount: amount * signOf(c), ...more });
    /** The days of the month that its rows are on, with the part of the money that moved then. */
    let usual: [day: number, part: number][] = [[MIDDLE, 1]];
    for (const m of f.months) {
      const own = c?.holds ? [] : (rows.get(`${key}|${m}`) ?? []);
      if (m > f.over && !own.length) {
        for (const [day, part] of usual) put(m, (book.forecast[m]?.[key] ?? 0) * part, day, { isPlanned: true });
        continue;
      }
      const typed = m > f.over ? undefined : book.typed[m]?.[key];
      put(m, typed ?? (m > f.over ? undefined : book.extra[m]?.[key]), MIDDLE, { isRough: true });
      if (typed !== undefined || !own.length) continue;
      for (const r of own) flows.push({ date: r.date, amount: spent(r) });
      const all = own.reduce((n, r) => n + spent(r), 0);
      // Money that went both ways says nothing about when the next lot goes in.
      if (all && own.every((r) => spent(r) * all >= 0)) usual = own.map((r) => [Math.min(28, Number(r.date.slice(8))), spent(r) / all]);
    }
    return flows.sort(byDate);
  };
  return (key) => {
    const had = done.get(key) ?? find(key);
    done.set(key, had);
    return had;
  };
}

/**
 * Money can still be on its way when the values are taken: it has left an investment by the 21st, and is in the bank on
 * the 23rd. One month then seems to have lost that much, and the next one to have grown by it. Where the values say so
 * clearly, the money counts on their side of that day. `from` and `to` are the first and last month with a value.
 */
function onArrival(flows: Moved[], typed: Series['worth'], dates: string[], from: number, to: number): Moved[] {
  const out = [...flows];
  const into = (i: number) => out.reduce((n, x) => (x.date <= dates[i] && (i === from || x.date > dates[i - 1]) ? n + x.amount : n), 0);
  for (let i = from; i < to; i++) {
    const [before, now, after] = [i > from ? typed[i - 1] : 0, typed[i], typed[i + 1]];
    if (before === undefined || now === undefined || after === undefined) continue;
    const [first, last] = [addDays(dates[i], -UNDERWAY), addDays(dates[i], UNDERWAY)];
    out.forEach((x, n) => {
      if (x.date < first || x.date > last || x.was || x.isPlanned || Math.abs(x.amount) < LARGE * Math.max(before, now)) return;
      const [grew, next] = [now - before - into(i), after - now - into(i + 1)];
      const isHere = x.date > dates[i];
      const by = isHere ? x.amount : -x.amount;
      if (Math.abs(grew - by) + Math.abs(next + by) < (Math.abs(grew) + Math.abs(next)) / 2) out[n] = { ...x, date: isHere ? dates[i] : addDays(dates[i], 1), was: x.date };
    });
  }
  return out;
}

export function worthsOf(book: Book, f: Figures = figuresOf(book)): Worths {
  const { holdings } = book;
  const counted = new Set(holdings.filter(isCounted).map((h) => h.key));
  const filled = Object.keys(book.worth).sort();
  const last = filled.findLast((m) => Object.keys(book.worth[m]).some((k) => counted.has(k))) ?? filled.at(-1) ?? f.over;
  const end = [f.months.at(-1) ?? '', filled.at(-1) ?? '', ...Object.keys(book.expect)].sort().at(-1)!;
  const months = holdings.length && last ? monthRange(filled[0] ?? last, end) : [];
  const place = new Map(months.map((m, i) => [m, i]));
  const dates = months.map((m) => valueDate(book, m));

  // ---- exchange rates ----
  const rateKeys = new Map(holdings.filter((h) => h.is === 'rate').map((h) => [catKey(h.name), h.key]));
  const rateIn = (month: string): RateOf => (name) => {
    const key = rateKeys.get(name);
    if (!key) return undefined;
    for (let i = place.get(month) ?? -1; i >= 0; i--) {
      const e = book.worth[months[i]]?.[key];
      if (typeof e === 'number' && e) return e;
    }
    return undefined;
  };
  const value = (list: 'worth' | 'expect', month: string, key: string) => {
    const e: Entry | undefined = book[list][month]?.[key];
    return e === undefined ? undefined : worthOf(e, rateIn(month));
  };

  // ---- each of them by itself ----
  const columns = new Map(book.plan.map((c) => [c.key, c]));
  const moneyIn = moneyOf(book, f, holdings.flatMap((h) => [...(h.paid ?? []), ...(h.interest ? [h.interest] : [])]));
  const sumOf = (keys: string[], month: string) => keys.reduce((n, k) => n + signOf(columns.get(k)) * (f.at(month, k) ?? 0), 0);
  const inMonth = (h: Holding, month: string) => (h.later ? addMonths(month, -1) : month);
  /** What goes in, as the forecasts have it. */
  const planned = (h: Holding, month: string) => sumOf(h.paid ?? [], inMonth(h, month)) + (h.plus ?? 0);
  const stepFrom = (h: Holding, before: number | undefined, month: string): Step | undefined => {
    const add = planned(h, month);
    if (!goesOn(h) || (before === undefined && !add)) return undefined;
    // What comes out of an investment when it is empty was on its way for a while.
    const isLate = before === 0 && add < 0 && h.is === 'investment';
    return { before: before ?? 0, growth: ((before ?? 0) * (h.rate ?? 0)) / 12, added: isLate ? 0 : add };
  };

  const seriesOf = (h: Holding): Series => {
    const typed = months.map((m) => value('worth', m, h.key));
    const lastTyped = typed.findLastIndex((v) => v !== undefined);
    const worth: Series['worth'] = [];
    months.forEach((m, i) => {
      const before = worth[i - 1];
      const has = typed[i] ?? value('expect', m, h.key);
      const step = has !== undefined || (before === undefined && m <= last) ? undefined : stepFrom(h, before, m);
      worth.push(step ? step.before + step.growth + step.added : has);
    });
    const first = worth.findIndex((v) => v !== undefined);
    const none: Series = { worth, first, flows: [], paid: months.map(() => 0), count: months.map(() => 0), isPaidFor: true };
    if (first < 0 || h.is === 'rate') return none;

    // ---- what went in: on its own day up to the last value, and after that the way the forecasts have it ----
    const until = lastTyped < 0 ? '' : dates[lastTyped];
    const interest = h.is === 'loan' && h.interest ? h.interest : undefined;
    let real = (h.paid ?? []).flatMap(moneyIn).filter((x) => x.date <= until);
    let charged = interest ? moneyIn(interest).filter((x) => x.date > dates[first] && x.date <= until) : [];
    if (h.is === 'loan' && h.paid?.length) {
      // Until the bank rows of a month are here, the loan itself says best what was paid off.
      real = real.filter((x) => !x.isPlanned);
      charged = charged.filter((x) => !x.isPlanned);
      for (let i = Math.max(1, first + 1); i <= lastTyped; i++) {
        if (months[i] <= f.over) continue;
        const paid = worth[i]! - worth[i - 1]! - real.reduce((n, x) => (x.date > dates[i - 1] && x.date <= dates[i] ? n + x.amount : n), 0);
        const plan = sumOf(h.paid, months[i]);
        real.push({ date: dates[i], amount: paid });
        if (interest && plan) charged.push({ date: dates[i], amount: (sumOf([interest], months[i]) * paid) / plan });
      }
    } else if (h.is !== 'loan') real = onArrival(real, typed, dates, first, lastTyped);
    const ahead = months.flatMap((m, i): Flow[] => (i > lastTyped && i >= first ? [{ date: dates[i], amount: planned(h, m) }] : []));
    const fixed = months.flatMap((_, i): Flow[] => (h.plus && i > first && i <= lastTyped ? [{ date: dates[i], amount: h.plus }] : []));
    const all: Moved[] = [...real, ...fixed].sort(byDate);
    // It can have been in the table for a while before there was anything in it.
    const from = worth.findIndex((v) => v);
    const [day, start] = [dates[from] ?? '', worth[from] ?? 0];
    const before = all.filter((x) => x.date <= day);
    let isPaidFor = !start || from > lastTyped;
    if (!isPaidFor && before.length && h.is !== 'loan') {
      const its = earned({ date: day, worth: 0 }, before, { date: day, worth: start });
      isPaidFor = !!its && Math.abs(its.rate) <= LIKELY;
    }
    const flows = [...(isPaidFor ? all : [{ date: day, amount: start }, ...all.filter((x) => x.date > day)]), ...ahead];
    const cost = interest && [...charged, ...months.flatMap((m, i): Flow[] => (i > lastTyped ? [{ date: dates[i], amount: sumOf([interest], inMonth(h, m)) }] : []))].sort(byDate);
    const upTo = <T>(list: Flow[], start: T, add: (n: T, x: Flow) => T) => {
      let [n, k] = [start, 0];
      return dates.map((date) => {
        for (; k < list.length && list[k].date <= date; k++) n = add(n, list[k]);
        return n;
      });
    };
    const sum = (n: number, x: Flow) => n + x.amount;
    return { worth, first, flows, paid: upTo(flows, 0, sum), count: upTo(flows, 0, (n) => n + 1), ...(cost ? { interest: upTo(cost, 0, sum) } : {}), isPaidFor };
  };
  const series = new Map(holdings.map((h) => [h.key, seriesOf(h)]));

  // ---- some of them together, over some time ----
  /** What there was at the start, and which of its flows came after that. The first value itself is one, when it only came into the table later. */
  const during = (s: Series, from: number): { start: number; paid: number; count: number; more?: Flow } => {
    if (s.first < 0) return { start: 0, paid: 0, count: 0 };
    if (from >= s.first) return { start: s.worth[from] ?? 0, paid: s.paid[from], count: s.count[from] };
    if (from < 0 || !s.flows.length || s.flows[0].date > dates[from]) return { start: 0, paid: 0, count: 0 };
    const start = s.worth[s.first]!;
    return { start: 0, paid: s.paid[s.first] - start, count: s.count[s.first], more: { date: dates[s.first], amount: start } };
  };
  /** The interest over what was owed. A month counts with what was owed at its start, for a twelfth of a year. */
  const costOf = (loans: Series[], a: number, b: number): Earned | undefined => {
    const from = Math.max(a, Math.min(...loans.map((s) => s.first)));
    const sum = (n: (s: Series) => number) => loans.reduce((total, s) => total + n(s), 0);
    const owed = -sum((s) => s.worth.slice(from, b).reduce<number>((n, v) => n + (v ?? 0), 0)) / 12;
    return owed > 0 ? { rate: sum((s) => s.interest![b] - s.interest![from]) / owed, since: dates[from], isYearly: true } : undefined;
  };
  const of = (some: Holding[]): Sums => {
    const each = some.map((h) => series.get(h.key)!);
    const total = (n: (s: Series) => number) => each.reduce((sum, s) => sum + n(s), 0);
    // Before the first month nothing is known, so a time can't start earlier than that.
    const span = (from: string | null, to: string) => [from === null ? -1 : (place.get(from) ?? 0), place.get(to) ?? -1] as const;
    const added = (from: number, to: number) => total((s) => (s.first < 0 || to < s.first ? 0 : s.paid[to] - during(s, from).paid));
    const growth = (from: number, to: number) => total((s) => (s.first < 0 || to < s.first ? 0 : (s.worth[to] ?? 0) - during(s, from).start)) - added(from, to);
    return {
      worth: (month) => {
        const i = place.get(month) ?? -1;
        return each.some((s) => s.worth[i] !== undefined) ? total((s) => s.worth[i] ?? 0) : undefined;
      },
      added: (from, to) => (place.has(to) ? added(...span(from, to)) : 0),
      growth: (from, to) => (place.has(to) ? growth(...span(from, to)) : 0),
      earned: (from, to) => {
        const [a, b] = span(from, to);
        if (b < 0) return undefined;
        const there = each.filter((s) => s.first >= 0 && b >= s.first);
        if (there.length && there.every((s) => s.interest)) return costOf(there, a, b);
        const flows = there.flatMap((s) => {
          const { count, more } = during(s, a);
          return [...(more ? [more] : []), ...s.flows.slice(count, s.count[b])];
        });
        const sum = (n: (s: Series) => number) => there.reduce((total, s) => total + n(s), 0);
        return earned({ date: dates[Math.max(a, 0)], worth: sum((s) => during(s, a).start) }, flows, { date: dates[b], worth: sum((s) => s.worth[b] ?? 0) });
      },
    };
  };
  const byKey = new Map(holdings.map((h) => [h.key, h]));
  return {
    months, last, rateIn, of,
    at: (month, key) => series.get(key)?.worth[place.get(month) ?? -1],
    step: (month, key) => stepFrom(byKey.get(key)!, series.get(key)!.worth[(place.get(month) ?? 0) - 1], month),
    isGuessed: (month, key) => {
      const i = place.get(month) ?? 0;
      return month <= last && !!byKey.get(key)?.paid?.some((k) => moneyIn(k).some((x) => x.isPlanned && x.date > (dates[i - 1] ?? '') && x.date <= dates[i]));
    },
    underway: (month, key) => {
      const i = place.get(month) ?? -1;
      return series.get(key)!.flows.filter((x) => x.was && x.date <= (dates[i] ?? '') && x.date > (dates[i - 1] ?? ''));
    },
    startOf: (key) => {
      const s = series.get(key);
      return s && !s.isPaidFor ? s.flows[0] : undefined;
    },
  };
}
