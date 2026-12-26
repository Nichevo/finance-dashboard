import { describe, expect, it } from 'vitest';
import { addDays, toSerial } from './dates';
import { pricesFor } from './googlePrices';
import { growTables, tableOf } from './priceTables';
import { readPrices } from './prices';
import { Calc } from './sheetCalc';
import { readTabs, writeTabs } from './tabFile';
import type { Tab, TabCell } from './tabs';

const FRIDAY = '2027-01-01';
const AT = 16 / 24;
/** Fridays, a week apart. */
const friday = (n: number) => toSerial(addDays(FRIDAY, n * 7)) + AT;
const WEEKLY = (what = 'NASDAQ:ZZZQ', from = 'DATE(2027,1,1)', to = 'TODAY()') => `GOOGLEFINANCE("${what}","close",${from},${to},"WEEKLY")`;

/** What MarketMonitor has: 101 for the first week, 102 for the one after it, and so on. */
const pricesOf = (times = 1, weeks = 30) => readPrices(
  JSON.stringify({ saved: '2027-07-01T00:00:00Z', prices: [] }),
  JSON.stringify({ closes: { ZZZQ: Object.fromEntries(Array.from({ length: weeks }, (_, i) => [addDays(FRIDAY, i * 7), (101 + i) * times])) } }),
)!;

type Lines = (TabCell | undefined)[][];
const tab = (cells: Lines) => ({ name: 'Here', cells, looks: [{}, { format: '0.00' }], widths: [], hidden: [], merged: [] }) as unknown as Tab;
/** A table as it comes from Google, with its first weeks, and other prices than MarketMonitor's to tell them apart. */
const theirs = (weeks: number, f = WEEKLY(), more = 0.01): Lines => [
  [{ v: 'Date', f }, { v: 'Close' }],
  ...Array.from({ length: weeks }, (_, i) => [{ v: friday(i) }, { v: 101 + i + more, s: 1 }]),
];
/** The tab on the day after so many weeks. */
function grown(t: Tab, weeks: number, prices = pricesOf()): Tab {
  const cells = { at: (_: string, r: number, c: number) => t.cells[r - 1]?.[c - 1] as never, size: () => ({ rows: t.cells.length, cols: 9 }) };
  return growTables([t], new Calc(cells, Math.floor(friday(weeks - 1)) + 1.5, pricesFor({ made: '2027-01-01T00:00:00Z' }, prices)))[0];
}
const priceIn = (t: Tab, col = 2) => t.cells.slice(1).map((line) => line[col - 1]?.v);
const daysIn = (t: Tab, col = 1) => t.cells.slice(1).map((line) => line[col - 1]?.v);

describe('a table that a formula fills', () => {
  it('keeps what Google had, and goes on from there', () => {
    const start = tab(theirs(3));
    const next = grown(start, 5);
    expect(priceIn(next)).toEqual([101.01, 102.01, 103.01, 104, 105]);
    expect(daysIn(next)).toEqual([0, 1, 2, 3, 4].map(friday));
    expect(next.cells[4]).toEqual([{ v: friday(3), grown: true }, { v: 104, grown: true, s: 1 }]);
    expect(next.cells.slice(0, 4)).toEqual(start.cells);
    // Nothing is new the second time.
    expect(grown(next, 5)).toBe(next);
    expect(priceIn(grown(next, 6))).toEqual([101.01, 102.01, 103.01, 104, 105, 106]);
    expect(grown(start, 3)).toBe(start);
  });

  it('comes in whole when Google had nothing, with dates that look like dates', () => {
    const next = grown(tab([[{ v: '#N/A', f: WEEKLY() }]]), 2);
    expect(next.cells).toEqual([
      [{ v: '#N/A', f: WEEKLY() }, { v: 'Close', grown: true }],
      [{ v: friday(0), grown: true, s: 2 }, { v: 101, grown: true }],
      [{ v: friday(1), grown: true, s: 2 }, { v: 102, grown: true }],
    ]);
    expect(next.looks[2]).toEqual({ format: 'd/mm/yyyy' });
  });

  it('is all new after a share is split, so that its earlier prices fit', () => {
    expect(priceIn(grown(tab(theirs(3)), 5, pricesOf(0.5)))).toEqual([50.5, 51, 51.5, 52, 52.5]);
  });

  it('is all new under another formula, also when nothing is known of it yet', () => {
    const typed = (f: string) => ({ ...tab(theirs(3, f)), changed: { A1: { f: WEEKLY() } } }) as Tab;
    expect(priceIn(grown(typed(WEEKLY('ZZZQ')), 4))).toEqual([101, 102, 103, 104]);
    const next = grown(typed(WEEKLY('NYSE:QZZX')), 4);
    expect([next.cells[0], priceIn(next)]).toEqual([[{ v: 'Date', f: WEEKLY('NYSE:QZZX') }, { v: 'Close' }], [undefined, undefined, undefined]]);
    expect(grown(next, 4)).toBe(next);
    // What Google had stays under its own.
    const old = tab(theirs(3, WEEKLY('NYSE:QZZX')));
    expect(grown(old, 4)).toBe(old);
  });

  it('keeps what was put there when the prices are gone again', () => {
    const next = grown(tab(theirs(2)), 5);
    expect(priceIn(grown(next, 5, pricesOf(1, 3)))).toEqual([101.01, 102.01, 103, 104, 105]);
    expect(grown(next, 5, readPrices('{"saved":"2027-07-01","prices":[]}')!)).toBe(next);
  });

  it('doesn’t write over what somebody typed', () => {
    const typed = tab([...theirs(2), [], [{ v: 'My notes' }]]);
    // One line fits above it, and two don't.
    expect(priceIn(grown(typed, 3))).toEqual([101.01, 102.01, 103, undefined]);
    expect(grown(typed, 4)).toBe(typed);
    const beside = tab([[{ v: 'Date', f: WEEKLY() }, { v: 7, f: '3+4' }]]);
    expect(grown(beside, 4)).toBe(beside);
  });

  it('is shorter when it is asked for less, and gone with its formula', () => {
    const next = grown(tab(theirs(2)), 5);
    const later = { ...next, cells: [[{ v: 'Date', f: WEEKLY(undefined, 'DATE(2027,1,22)') }, { v: 'Close' }], ...next.cells.slice(1)] } as Tab;
    // The week before it stays, because Google's own can start a little earlier.
    expect(priceIn(grown(later, 5)).filter((v) => v !== undefined)).toEqual([103, 104, 105]);
    const gone = { ...next, cells: [[undefined, { v: 'Close' }], ...next.cells.slice(1)] } as Tab;
    expect(priceIn(grown(gone, 5))).toEqual([101.01, 102.01, undefined, undefined, undefined]);
  });

  it('closes the gap that a new row makes, and fills in one that was taken out', () => {
    const next = grown(tab(theirs(2)), 5);
    const [a, b] = [[...next.cells.slice(0, 5), [], ...next.cells.slice(5)], [...next.cells.slice(0, 4), ...next.cells.slice(5)]];
    for (const cells of [a, b]) expect(priceIn(grown({ ...next, cells } as Tab, 5)).filter((v) => v !== undefined)).toEqual([101.01, 102.01, 103, 104, 105]);
  });

  it('can be inside IFERROR, but a formula that takes one price from it has no table', () => {
    expect(priceIn(grown(tab([[{ v: '', f: `IFERROR(${WEEKLY()},"")` }]]), 2))).toEqual([101, 102]);
    const one = tab([[{ f: `INDEX(${WEEKLY()},2,2)` }]]);
    expect(grown(one, 2)).toBe(one);
  });

  it('is known by its cells, also in the master file', () => {
    const next = grown(tab(theirs(1)), 3);
    const table = { row: 1, col: 1 };
    expect([[4, 1], [4, 2], [2, 1], [1, 2], [1, 1], [4, 3], [5, 1]].map(([row, col]) => tableOf(next, row, col))).toEqual([table, table, table, table, undefined, undefined, undefined]);
    // What is typed below it isn't in it.
    expect(tableOf(tab([...theirs(2), [], [{ v: 'My notes' }]]), 5, 1)).toBeUndefined();
    expect(readTabs(JSON.parse(writeTabs([next])))[0].cells).toEqual(next.cells);
  });
});
