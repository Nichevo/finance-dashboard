/**
 * What shares and currencies cost on earlier days, the way that Google's own function gives it: a table with a price for
 * each day, or for the last day of each week. The prices are the ones that MarketMonitor keeps on this PC.
 */
import { addDays, fromSerial, toSerial } from './dates';
import type { Prices } from './prices';
import type { One } from './sheetFormula';
import type { Block } from './sheetValues';

/** One of them, or two currencies: how much of the second one of the first is. */
export type Asked = { symbol: string } | { from: string; to: string };

/** When an exchange closes, as part of a day. The others close at four. */
const CLOSES: Record<string, number> = { NZ: 16.75 / 24, L: 16.5 / 24, DE: 17.5 / 24, PA: 17.5 / 24, AS: 17.5 / 24, T: 15.5 / 24 };
const AT_FOUR = 16 / 24;
/** Currencies go on all day. */
const MIDNIGHT = 1439 / 1440;

/** A rate that was never known for longer than this isn't known. A weekend and the holidays around it are shorter. */
const LONGEST_GAP = 7;

interface Closes {
  /** In order. */
  days: string[];
  of: Record<string, number>;
  list?: Block;
}
const known = new WeakMap<Prices, Map<string, Closes>>();
/** All that is known about what one of them closed at. */
function closesOf(prices: Prices, symbol: string): Closes {
  let all = known.get(prices);
  if (!all) known.set(prices, (all = new Map()));
  let had = all.get(symbol);
  if (!had) {
    const of = { ...prices.past.get(symbol), ...prices.all.get(symbol)?.closes };
    all.set(symbol, (had = { days: Object.keys(of).sort(), of }));
  }
  return had;
}

/** The place of the first day in the list that is this one or a later one. */
function placeOf(days: string[], day: string): number {
  let [low, high] = [0, days.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (days[middle] < day) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * How much of a currency a New Zealand dollar was at the end of a day. Yahoo has what a currency was at the start of each
 * day, so that is the first one after it. Undefined until there is one.
 */
function rateAfter(prices: Prices, code: string, day: string, symbolOf: (code: string) => string): number | undefined {
  if (code === 'NZD') return 1;
  const { days, of } = closesOf(prices, symbolOf(code));
  const next = days[placeOf(days, addDays(day, 1))];
  return next && next <= addDays(day, LONGEST_GAP) ? of[next] : undefined;
}

/** Saturdays, on which a week ends, have a day number that seven goes into. */
export const weekOf = (at: number) => Math.ceil(Math.floor(at) / 7);

export interface Span {
  /** Day numbers. The last one is not in it any more. */
  from: number;
  to: number;
  isWeekly: boolean;
}

/** The prices in a time, each with its day number and, behind the point, its time. */
function pricesIn(prices: Prices, asked: Asked, { from, to, isWeekly }: Span, symbolOf: (code: string) => string): [at: number, price: number][] {
  const out: [number, number][] = [];
  if ('symbol' in asked) {
    const { days, of } = closesOf(prices, asked.symbol);
    const time = CLOSES[asked.symbol.match(/\.([A-Z]+)$/)?.[1] ?? ''] ?? AT_FOUR;
    // The week that the first day is in comes along from its start.
    const first = isWeekly ? (weekOf(from) - 1) * 7 + 1 : from;
    for (let i = placeOf(days, fromSerial(first)); i < days.length; i++) {
      const at = toSerial(days[i]) + time;
      if (at > to) break;
      const last = out.at(-1);
      if (isWeekly && last && weekOf(last[0]) === weekOf(at)) out.pop();
      out.push([at, of[days[i]]]);
    }
    // A week that isn't over yet has no price. It is over with its Friday, or else with its last day.
    const last = isWeekly ? out.at(-1) : undefined;
    if (last && Math.floor(last[0]) % 7 !== 6 && weekOf(last[0]) * 7 + 1 > to) out.pop();
    return out;
  }
  const step = isWeekly ? 7 : 1;
  for (let day = isWeekly ? weekOf(from) * 7 : from; day + MIDNIGHT <= to; day += step) {
    const [a, b] = [asked.from, asked.to].map((code) => rateAfter(prices, code, fromSerial(day), symbolOf));
    if (a && b) out.push([day + MIDNIGHT, b / a]);
  }
  return out;
}

/** All that is known about one of them, the way that Google has a list of unit prices from a website. */
export function wholeList(prices: Prices, symbol: string): Block | undefined {
  const its = closesOf(prices, symbol);
  if (!its.days.length) return undefined;
  return (its.list ??= { rows: its.days.length + 1, cols: 2, cells: ['Date', 'Price', ...its.days.flatMap((day): One[] => [toSerial(day), its.of[day]])] });
}

const HEADINGS: One[] = ['Date', 'Close'];

/** The table that Google makes of them, with a line of headings. Undefined when nothing is known of that time. */
export function pastTable(prices: Prices, asked: Asked, span: Span, symbolOf: (code: string) => string): Block | undefined {
  const rows = pricesIn(prices, asked, span, symbolOf);
  return rows.length ? { rows: rows.length + 1, cols: 2, cells: [...HEADINGS, ...rows.flat()] } : undefined;
}
