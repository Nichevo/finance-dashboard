import { describe, expect, it } from 'vitest';
import { googleCopy } from '../sample/files';
import { loadedBook } from '../sample/loaded';
import { FAKE_SHARES, fakeClose, fakePrices } from '../sample/shares';
import { fakeRows } from '../sample/world';
import type { Book } from './book';
import { monthRange } from './dates';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { enterWorth, worthAt } from './holdingEdit';
import { changeShares, fillIn, fromPrices, isPriced, lastDue, pricedAt, sumOn, wentBack, worthOn } from './priced';
import { readPrices, wantedPrices, type Prices } from './prices';
import { placeShares } from './sharesTab';
import { openWorkbook } from './xlsx';

/** Every value up to December 2026 is typed in. */
const loaded = loadedBook();
const { shares } = placeShares(loaded, FAKE_SHARES);
const book: Book = { ...loaded, shares };
const holding = (key: string, b = book) => b.holdings.find((h) => h.key === key)!;
/** The prices as they are at noon on a day, on this PC. */
const pricesAt = (day: string, b = book): Prices => readPrices(fakePrices(wantedPrices(b, null).symbols, new Date(`${day}T12:00:00`)))!;
const month = '2027-01';
const JAN = pricesAt('2027-01-25');
const at = (b: Book, key: string, m = month) => worthAt(b, m, key);
const names = (cells: { when: string; key: string }[]) => cells.map((c) => `${c.when} ${c.key}`);
const sum = (day: string, rateDay = day) =>
  Math.round((22 * fakeClose('ZZZQ', day) + 12.5 * fakeClose('QZZX', day) + 120) / fakeClose('NZDUSD=X', rateDay) * 100) / 100;

describe('what shares come to', () => {
  it('adds up their prices, each in New Zealand dollars', () => {
    // The 21st is a Thursday, and what American shares cost by then is their close of the day before.
    expect(sumOn(book, JAN, holding('$ us shares'), '2027-01-21')).toEqual({ n: sum('2027-01-20'), missing: [] });
    const day = '2027-01-21';
    const dunes = (95 * fakeClose('ZZDS.AX', day)) / fakeClose('NZDAUD=X', '2027-01-20');
    expect(worthOn(JAN, { symbol: 'ZZDS.AX', units: 95 }, day)).toBeCloseTo(dunes, 8);
    expect(sumOn(book, JAN, holding('$ index fund'), day).n).toBeCloseTo(4200 * fakeClose('ZZKL.NZ', day) + dunes, 1);
    expect(sumOn(book, JAN, holding('$ usd'), day)).toEqual({ n: fakeClose('NZDUSD=X', '2027-01-20'), missing: [] });
  });

  it('has no sum when a price is missing, and says which one', () => {
    const b: Book = { ...book, shares: [...shares, { in: '$ us shares', name: 'New one', symbol: 'NOSUCH', units: 1 }] };
    expect(sumOn(b, JAN, holding('$ us shares'), '2027-01-21')).toEqual({ missing: [expect.objectContaining({ symbol: 'NOSUCH' })] });
    expect(fillIn(b, JAN, '2027-01-25').filled.map((c) => c.key)).not.toContain('$ us shares');
  });

  it('knows which ones have a price', () => {
    expect(book.holdings.filter((h) => isPriced(book, h)).map((h) => h.key)).toEqual(['$ index fund', '$ us shares', '$ usd', '$ aud']);
  });
});

describe('filling values in', () => {
  it('waits for the day of the values, and for prices of that day', () => {
    expect([lastDue(book, '2027-01-20'), lastDue(book, '2027-01-21')]).toEqual(['2026-12', '2027-01']);
    expect(fillIn(book, pricesAt('2027-01-20'), '2027-01-20').book).toBe(book);
    // The tool was opened again later, but the prices are still from before that day.
    expect(fillIn(book, pricesAt('2027-01-20'), '2027-01-25').book).toBe(book);
    expect(pricedAt(book, JAN, holding('$ us shares'), '2027-02', '2027-01-25')).toBeUndefined();
  });

  it('fills in what has shares and the exchange rates, and nothing else', () => {
    const { book: b, filled } = fillIn(book, JAN, '2027-01-25');
    expect(names(filled)).toEqual(['2027-01 $ index fund', '2027-01 $ us shares', '2027-01 $ usd', '2027-01 $ aud']);
    expect([at(b, '$ us shares'), at(b, '$ usd'), at(b, '$ retirement fund')]).toEqual([sum('2027-01-20'), fakeClose('NZDUSD=X', '2027-01-20'), null]);
    // They still have to go to the Google sheet.
    expect(Object.keys(b.changed[month])).toEqual(['$ index fund', '$ us shares', '$ usd', '$ aud']);
    expect(fromPrices(b, month, '$ us shares')).toEqual({ n: sum('2027-01-20') });
    // The next time there is nothing left to do.
    expect(fillIn(b, pricesAt('2027-01-30'), '2027-01-30').book).toBe(b);
  });

  it('fills in every month that was missed', () => {
    const { filled } = fillIn(book, pricesAt('2027-03-02'), '2027-03-02');
    expect(names(filled).filter((c) => c.endsWith('us shares'))).toEqual(['2027-01 $ us shares', '2027-02 $ us shares']);
  });

  it('never changes what you typed, and doesn’t fill in again what you emptied', () => {
    const typed = enterWorth(book, [{ when: month, key: '$ us shares', entry: 12000 }], '2027-01-21');
    expect(at(fillIn(typed, JAN, '2027-01-25').book, '$ us shares')).toBe(12000);
    const { book: b } = fillIn(book, JAN, '2027-01-25');
    const changed = enterWorth(b, [{ when: month, key: '$ us shares', entry: null }, { when: month, key: '$ usd', entry: 0.6 }], '2027-01-25');
    const again = fillIn(changed, pricesAt('2027-01-30'), '2027-01-30').book;
    expect([again, fromPrices(again, month, '$ usd')]).toEqual([changed, undefined]);
  });

  it('follows the prices until the day is over', () => {
    const early = fillIn(book, pricesAt('2027-01-21'), '2027-01-21').book;
    expect(fromPrices(early, month, '$ index fund')).toMatchObject({ open: true });
    const later = fillIn(early, JAN, '2027-01-25');
    expect([later.filled, later.before]).toEqual([[], early]);
    expect(later.book.worth[month]).toEqual(fillIn(book, JAN, '2027-01-25').book.worth[month]);
    expect(fromPrices(later.book, month, '$ index fund')!.open).toBeUndefined();
    // What was typed over it stays.
    const typed = enterWorth(early, [{ when: month, key: '$ index fund', entry: 1 }], '2027-01-21');
    expect(at(fillIn(typed, JAN, '2027-01-25').book, '$ index fund')).toBe(1);
  });

  it('waits for the price of a fund, which comes days later', () => {
    const b: Book = { ...book, shares: [...shares, { in: '$ retirement fund', name: 'NZ Share', symbol: 'NZ-SHARE.SIMP', units: 1000 }] };
    const worth = (day: string) => Math.round(1000 * fakeClose('NZ-SHARE.SIMP', day) * 100) / 100;
    // On Friday the 22nd, the newest price is the one of the 20th.
    const early = fillIn(b, pricesAt('2027-01-22', b), '2027-01-22').book;
    expect([at(early, '$ retirement fund'), fromPrices(early, month, '$ retirement fund')?.open]).toEqual([worth('2027-01-20'), true]);
    expect(fromPrices(early, month, '$ us shares')?.open).toBeUndefined();
    const later = fillIn(early, pricesAt('2027-01-25', b), '2027-01-25').book;
    expect([at(later, '$ retirement fund'), fromPrices(later, month, '$ retirement fund')?.open]).toEqual([worth('2027-01-21'), undefined]);
    expect(fillIn(later, pricesAt('2027-01-29', b), '2027-01-29').book).toBe(later);
  });

  it('leaves out an exchange rate that isn’t kept any more', () => {
    const old: Book = { ...book, worth: Object.fromEntries(Object.entries(book.worth).map(([m, { '$ aud': aud, ...rest }]) => [m, m < '2026-02' ? { ...rest, '$ aud': aud } : rest])) };
    expect(fillIn(old, JAN, '2027-01-25').filled.map((c) => c.key)).toEqual(['$ index fund', '$ us shares', '$ usd']);
  });

  it('goes back to a book without them, where they stay away', () => {
    const { book: b, before } = fillIn(book, JAN, '2027-01-25');
    expect([before.worth, before.changed]).toEqual([book.worth, book.changed]);
    expect(fillIn(before, JAN, '2027-01-25').book).toBe(before);
    // Going back further than that doesn't bring them back either.
    const further = wentBack(book, b);
    expect(further.worth).toEqual(book.worth);
    expect(fillIn(further, JAN, '2027-01-25').book).toBe(further);
    expect(wentBack(book, book)).toBe(book);
  });
});

describe('changing the shares', () => {
  const filled = fillIn(book, JAN, '2027-01-25').book;
  const more = shares.map((s) => (s.symbol === 'ZZZQ' ? { ...s, units: 44 } : s));

  it('works the last value out again, unless you typed it', () => {
    const { book: b, filled: cells } = changeShares(filled, more, JAN, '2027-01-25');
    expect(names(cells)).toEqual(['2027-01 $ us shares']);
    expect(at(b, '$ us shares')).toBeCloseTo(sum('2027-01-20') + (22 * fakeClose('ZZZQ', '2027-01-20')) / fakeClose('NZDUSD=X', '2027-01-20'), 1);
    expect(at(b, '$ index fund')).toBe(at(filled, '$ index fund'));
    const typed = enterWorth(filled, [{ when: month, key: '$ us shares', entry: 12000 }], '2027-01-25');
    expect(at(changeShares(typed, more, JAN, '2027-01-25').book, '$ us shares')).toBe(12000);
  });

  it('fills it in later when a price isn’t there yet', () => {
    const { book: b } = changeShares(filled, [...shares, { in: '$ us shares', name: 'New one', symbol: 'NEW', units: 1 }], JAN, '2027-01-25');
    expect(at(b, '$ us shares')).toBeNull();
    const all = new Map(JAN.all).set('NEW', { symbol: 'NEW', currency: 'NZD', closes: { '2027-01-19': 100 } });
    expect(at(fillIn(b, { ...JAN, all }, '2027-01-25').book, '$ us shares')).toBeCloseTo(sum('2027-01-20') + 100, 2);
  });

  it('only gives another name when nothing else changes', () => {
    const { book: b } = changeShares(filled, shares.map((s) => ({ ...s, name: `${s.name} Ltd` })), JAN, '2027-01-25');
    expect([b.worth, b.shares![0].name]).toEqual([filled.worth, 'Kiwi Leaders Fund Ltd']);
  });
});

describe('a fresh copy of the sheet', () => {
  const { places } = googleCopy(fakeRows());
  const row = monthRange('2025-10', month).length + 3;
  const today = '2027-01-25T09:00:00Z';
  const filled = fillIn(book, JAN, '2027-01-25').book;
  const again = (b: Book, typed?: number) => {
    const wb = openWorkbook(googleCopy(fakeRows()).bytes);
    if (typed !== undefined) wb.sheet('Plan')!.set(row, places.worth['US shares'], { v: typed });
    return mergeGoogle(b, readGoogleCopy(wb, today), 'later.xlsx', today);
  };

  it('keeps the values and the shares until the sheet has them', () => {
    const { book: b, clashes } = again(filled);
    expect([b.shares, at(b, '$ us shares'), clashes]).toEqual([shares, at(filled, '$ us shares'), []]);
    expect(fromPrices(b, month, '$ us shares')).toBeDefined();
  });

  it('takes what you typed there instead, without asking', () => {
    const { book: b, clashes } = again(filled, 12345);
    expect([at(b, '$ us shares'), clashes]).toEqual([12345, []]);
    expect(at(fillIn(b, JAN, '2027-01-25').book, '$ us shares')).toBe(12345);
    // What you typed here yourself is still something to know about.
    const typed = enterWorth(filled, [{ when: month, key: '$ us shares', entry: 12000 }], '2027-01-25');
    expect(again(typed, 12345).clashes.map((c) => c.name)).toEqual(['US shares']);
  });
});
