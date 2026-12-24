/** The part of the made-up planning tab that says what everything is worth, laid out the way people do that in a sheet. */
import { toSerial } from '../model/dates';
import { colLetters } from '../model/xlsx';
import { seeded } from './world';

type Put = (row: number, col: number, value?: string | number, formula?: string) => void;

/** What the planning tab has so far. */
export interface FakePlan {
  put: Put;
  months: string[];
  /** The first row with a month, and the first column that is free. */
  top: number;
  first: number;
  /** The last month that is over, and the last one with values typed in. */
  to: string;
  valued: string;
  /** The number of a plan's column, and what is in its cells. */
  colOf: (name: string) => number;
  held: ReadonlyMap<string, number>;
}

/** Something with a value in every month. */
export interface FakeHolding {
  name: string;
  /** What it was worth in the first month. */
  start: number;
  /** The plan's columns with what goes in. With `later`, what goes in after the day of the values. */
  paid?: string[];
  later?: boolean;
  /** What goes in every month besides that. */
  plus?: number;
  /** How much it grew in a year, and by how much that goes up and down. */
  grew?: number;
  shakes?: number;
  /** What it is expected to grow in a year, and how the sheet says so for a month. */
  expected?: { a: number; formula?: string };
  /** The month in which it was gone. */
  gone?: string;
  /** Typed as an amount in another currency, divided by its rate. */
  in?: string;
}

/** In this order from left to right. */
export const FAKE_HOLDINGS: FakeHolding[] = [
  { name: 'Everyday - 21st', start: 2100, shakes: 0.3 },
  { name: 'Credit card', start: -1250, shakes: 0.2 },
  { name: 'House loan', start: -139400, paid: ['Loan'], later: true },
  { name: 'Old fund', start: 3200, paid: ['Old fund'], grew: 0.02, shakes: 0.01, expected: { a: 0.05, formula: '5%/12' }, gone: '2025-12' },
  { name: 'Retirement fund', start: 38450, plus: 95, grew: 0.08, shakes: 0.018, expected: { a: 0.055, formula: '5.5%/12' } },
  { name: 'Index fund', start: 14300, paid: ['Index fund', 'Fund from work'], grew: 0.11, shakes: 0.025, expected: { a: 0.072 } },
  { name: 'Bonus saver', start: 4100, paid: ['Bonus saver'], grew: 0.035, expected: { a: 0.032, formula: '3.2%/12' } },
  { name: 'US shares', start: 9200, grew: 0.13, shakes: 0.05, expected: { a: 0.08, formula: '8%/12' }, in: 'USD' },
];
export const FAKE_RATES = { USD: 0.59, AUD: 0.91 };
/** The month whose values are for another day than the usual one. */
export const FAKE_DAY = { month: '2025-11', day: 19 };
/** What a child has. The same goes in every month. */
export const FAKE_CHILD = { heading: 'For later', put: 20, start: 340, expected: 0.1 };

/** Where the made-up sheet has it all. */
export interface FakePlaces {
  /** By name, the number of the column with what it is worth. */
  worth: Record<string, number>;
  dates: number;
  wealth: number;
  /** By name, the cell with how much it is expected to grow in a month. */
  growth: Record<string, string>;
}

const round = (n: number) => Math.round(n * 100) / 100;

export function putHoldings({ put, months, top, first, to, valued, colOf, held }: FakePlan): FakePlaces {
  const rand = seeded(1221);
  const shake = () => (rand() + rand() + rand()) * (2 / 3) - 1;
  const [heads, names] = [top - 2, top - 1];
  let free = first;
  const column = (name: string, heading?: string) => {
    const col = free++;
    if (heading) put(heads, col, heading);
    put(names, col, name);
    return { col, L: colLetters(col) };
  };
  const planCell = (name: string, row: number) => `${colLetters(colOf(name))}${row}`;
  const inPlan = (name: string, row: number) => held.get(planCell(name, row)) ?? 0;
  /** What goes into a holding from this row of the plan, and the formula for that. */
  const goesIn = (h: FakeHolding, row: number) => (h.paid ?? []).reduce((n, name) => n + inPlan(name, row), 0);
  const cellsIn = (h: FakeHolding, row: number, sign: '+' | '-') => (h.paid ?? []).map((name) => `${sign}${planCell(name, row)}`).join('');

  // ---- the columns, from left to right ----
  const balance = column('Everyday', 'Balance');
  const paid = FAKE_HOLDINGS.filter((h) => h.paid && !h.later).map((h, i) => ({ h, at: column(h.name, i ? undefined : 'Paid in') }));
  const end = column('Everyday', 'End of the month');
  const everyday = column(FAKE_HOLDINGS[0].name, 'On the 21st');
  const dates = column('Date');
  const own = new Map(FAKE_HOLDINGS.map((h, i) => [h, i ? column(h.name) : everyday]));
  free++;
  const wise = column('Wise');
  const childPut = column('Put in', FAKE_CHILD.heading);
  const child = column('Worth');
  const rates = new Map(Object.keys(FAKE_RATES).map((name, i) => [name, column(name, i ? undefined : 'Exchange rates')]));
  free++;
  const wealth = column('Wealth');
  const investments = FAKE_HOLDINGS.filter((h) => h.expected);
  const returns = investments.map((h, i) => ({ h, at: column(`${h.name} return`, i ? undefined : 'Return each month') }));
  const growth: FakePlaces['growth'] = { Worth: `${child.L}${heads}` };
  put(heads, child.col, FAKE_CHILD.expected / 12, '10%/12');
  for (const h of investments) {
    const { col, L } = own.get(h)!;
    put(heads, col, h.expected!.a / 12, h.expected!.formula);
    growth[h.name] = `${L}${heads}`;
  }

  // ---- the months, from the top down ----
  const worth = new Map<string, number>();
  const sums = new Map<string, number>();
  let [left, saved, grown] = [0, FAKE_CHILD.start, FAKE_CHILD.start * 1.1];
  months.forEach((m, i) => {
    const row = top + i;
    const [isValued, isFirst] = [m <= valued, !i];
    const before = new Map(worth);
    const rateNow = new Map<string, number>();
    for (const [name, rate] of Object.entries(FAKE_RATES)) {
      const now = Math.round((rate + shake() * 0.03) * 10000) / 10000;
      rateNow.set(name, now);
      if (isValued) put(row, rates.get(name)!.col, now);
    }

    const day = m === FAKE_DAY.month ? FAKE_DAY.day : 21;
    // The rows after the odd day go on from the 21st.
    put(row, dates.col, toSerial(`${m}-${day}`), m > months[months.indexOf(FAKE_DAY.month) + 1] ? `Date(Year(${dates.L}${row - 1}),Month(${dates.L}${row - 1})+1,21)` : undefined);
    for (const [h, { col, L }] of own) {
      const from = h.later ? row - 1 : row;
      const add = goesIn(h, from) + (h.plus ?? 0);
      const was = before.get(h.name) ?? h.start;
      const isGone = !!h.gone && m >= h.gone;
      const put1 = (v: number, f?: string) => {
        worth.set(h.name, v);
        put(row, col, v, f);
      };
      if (!isValued) {
        // A balance has no forecast.
        if (h.expected || h.paid) put1(was * (1 + (h.expected?.a ?? 0) / 12) + add, `${L}${row - 1}${h.expected ? `+${L}${row - 1}*${L}$${heads}` : ''}${cellsIn(h, from, '+')}${h.plus ? `+${h.plus}` : ''}`);
        else worth.set(h.name, 0);
      } else if (isGone) {
        worth.set(h.name, 0);
        if (m === valued) put(row, col, 0);
      } else {
        const goesOn = h.grew !== undefined || !!h.paid;
        const typed = round((!goesOn || isFirst ? h.start : was * (1 + (h.grew ?? 0) / 12) + add) * (1 + shake() * (h.shakes ?? 0)));
        const rate = h.in && rateNow.get(h.in);
        // Some are typed as an amount in another currency, or as two amounts.
        if (rate) put1(round(typed * rate) / rate, `${round(typed * rate)}/${rates.get(h.in!)!.L}${row}`);
        else put1(typed, h.name === 'Bonus saver' && m.endsWith('-06') ? `${round(typed - 1000)}+1000` : undefined);
      }
    }
    const wealthNow = FAKE_HOLDINGS.reduce((n, h) => n + (worth.get(h.name) ?? 0), 0);
    const [a, b] = [own.get(FAKE_HOLDINGS[1])!, own.get(FAKE_HOLDINGS.at(-1)!)!];
    put(row, wealth.col, wealthNow, `${everyday.L}${row}+SUM(${a.L}${row}:${b.L}${row})`);

    if (isValued) put(row, wise.col, round(420 + shake() * 200));
    if (!isFirst) saved += FAKE_CHILD.put;
    put(row, childPut.col, saved, isFirst ? undefined : `${childPut.L}${row - 1}+${FAKE_CHILD.put}`);
    if (isValued) {
      if (!isFirst) grown = round(grown * (1.006 + shake() * 0.01) + FAKE_CHILD.put);
      put(row, child.col, grown);
    } else {
      grown += FAKE_CHILD.put + (grown * FAKE_CHILD.expected) / 12;
      put(row, child.col, grown, `${child.L}${row - 1}+${childPut.L}${row}-${childPut.L}${row - 1}+${child.L}${row - 1}*${child.L}$${heads}`);
    }

    // Typed for the end of the month as well, and then it goes on from what is left over every month.
    if (m <= to) {
      left = round(2100 * (1 + shake() * 0.3));
      put(row, end.col, left);
      put(row, balance.col, left, `${end.L}${row}`);
    } else {
      left += inPlan('Left over', row);
      put(row, balance.col, left, `${balance.L}${row - 1}+${planCell('Left over', row)}`);
    }
    for (const { h, at } of paid) {
      const n = (sums.get(h.name) ?? 0) + goesIn(h, row);
      sums.set(h.name, n);
      const sum = `${at.L}${row - 1}${cellsIn(h, row, '+')}`;
      // One of these totals never goes below zero.
      put(row, at.col, n, isFirst ? undefined : h.paid!.length > 1 ? `IF(${sum}<0,0,${sum})` : sum);
    }
    if (isFirst) return;
    for (const { h, at } of returns) {
      const [was, now, { L }] = [before.get(h.name) ?? 0, worth.get(h.name) ?? 0, own.get(h)!];
      put(row, at.col, was ? (now - goesIn(h, row) - was) / was : 0, `IFERROR((${L}${row}${cellsIn(h, row, '-')}-${L}${row - 1})/${L}${row - 1},0)`);
    }
  });
  const columns = [...[...own].map(([h, { col }]) => [h.name, col] as const), ['Everyday', end.col] as const, ['Wise', wise.col] as const, ['Put in', childPut.col] as const, ['Worth', child.col] as const, ...[...rates].map(([name, { col }]) => [name, col] as const)];
  return { worth: Object.fromEntries(columns), dates: dates.col, wealth: wealth.col, growth };
}
