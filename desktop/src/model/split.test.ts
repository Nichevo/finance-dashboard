import { describe, expect, it } from 'vitest';
import { googleCopy, statementFolder } from '../sample/files';
import { TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { checkAccount, checkWise, emptyBook, readBook, rowMonth, writeBook, type Book, type Txn } from './book';
import { readGoogleCopy } from './googleCopy';
import { copyForGoogle, markPasted, mergeGoogle } from './googleSync';
import { isPart, partsOf, split, wholeAmount, wholeId } from './split';
import { readFile, type Kind } from './statements';
import { matcherFor } from './suggest';
import { addUp, total } from './totals';
import { newsIn, takeIn } from './work';
import { openWorkbook } from './xlsx';

const all = fakeRows();
const start = mergeGoogle(emptyBook(), readGoogleCopy(openWorkbook(googleCopy(all).bytes), TODAY), 'copy.xlsx', '').book;
const files = statementFolder(all).flatMap((f) => readFile(f.name, f.bytes));
const book = takeIn(start, files, '2027-01-02T09:00:00Z');
const newest = (kind: Kind, fits: (r: Txn) => boolean = () => true) => book.rows.findLast((r) => r.kind === kind && !r.sheetRow && r.amount !== 0 && fits(r))!;
const bills = { card: newest('card', (r) => r.amount > 20), account: newest('account', (r) => r.amount < -20), wise: newest('wise', (r) => r.currency !== 'NZD' && r.amount < -5) };

/** Ten dollars for a gift, and the rest for the house. */
const inTwo = (b: Book, r: Txn) => split(b, r.id, [{ category: 'Gifts', amount: 10 }, { category: 'House', amount: Math.round((wholeAmount(r) - 10) * 100) / 100 }]);
const inThree = (r: Txn) => { const n = wholeAmount(r); return [{ category: 'Gifts', amount: 1.11 }, { category: 'House', amount: 2.22 }, { category: 'Fun', amount: Math.round((n - 3.33) * 100) / 100 }]; };
const sumOf = (b: Book, name: string, month: string) => total(addUp(b.rows), b.plan.find((c) => c.name === name)!, month);

describe('a payment that is split', () => {
  it('counts each part in its own category, on every kind of account', () => {
    for (const r of [bills.card, bills.account]) {
      const b = inTwo(book, r);
      const month = rowMonth(r);
      expect(b.rows).toHaveLength(book.rows.length + 1);
      expect(sumOf(b, 'Gifts', month) - sumOf(book, 'Gifts', month)).toBeCloseTo(10, 6);
      const parts = b.rows.filter(isPart);
      expect(parts.map((p) => [p.category, p.by, p.date, p.who])).toEqual([['Gifts', 'you', r.date, r.who], ['House', 'you', r.date, r.who]]);
      expect(parts.reduce((n, p) => n + p.amount, 0)).toBeCloseTo(r.amount, 6);
      expect(parts.map(wholeId)).toEqual([r.id, r.id]);
    }
    const parts = split(book, bills.wise.id, inThree(bills.wise)).rows.filter(isPart);
    expect(parts).toHaveLength(3);
    expect(parts.reduce((n, p) => n + p.nzd!, 0)).toBeCloseTo(bills.wise.nzd!, 6);
  });

  it('is split again from any of its parts, and goes back in one piece', () => {
    const two = inTwo(book, bills.card);
    const [, second] = two.rows.filter(isPart);
    const three = split(two, second.id, inThree(bills.card));
    expect(partsOf(three, three.rows.findLast(isPart)!.id).map((p) => p.category)).toEqual(['Gifts', 'House', 'Fun']);
    const one = split(three, three.rows.find(isPart)!.id, [{ category: 'Fun', amount: wholeAmount(bills.card) }]);
    expect(one.rows.map((r) => r.id)).toEqual(book.rows.map((r) => r.id));
    expect(one.rows.find((r) => r.id === bills.card.id)).toEqual({ ...bills.card, category: 'Fun', by: 'you' });
  });

  it('stays as it is when the parts don’t add up, or when Google has it', () => {
    const n = wholeAmount(bills.card);
    expect(split(book, bills.card.id, [{ category: 'Gifts', amount: 10 }, { category: 'House', amount: n }])).toBe(book);
    expect(split(book, bills.card.id, [{ category: 'Gifts', amount: n + 10 }, { category: 'House', amount: -10 }])).toBe(book);
    const old = book.rows.find((r) => r.sheetRow)!;
    expect(split(book, old.id, [{ category: 'Gifts', amount: wholeAmount(old) }])).toBe(book);
  });

  it('is known when a statement has it again, and the balances still match', () => {
    const b = Object.values(bills).reduce(inTwo, book);
    expect(newsIn(b, files).fresh).toBe(0);
    expect(checkAccount(b)).toEqual(checkAccount(book));
    expect(checkWise(b)).toEqual(checkWise(book));
  });

  it('is in the master file, which an older tool then leaves alone', () => {
    const b = Object.values(bills).reduce(inTwo, book);
    expect(readBook(writeBook(b)).rows).toEqual(b.rows);
    expect([book, b].map((x) => JSON.parse(writeBook(x)).version)).toEqual([6, 7]);
    expect(readBook(writeBook(b)).version).toBe(6);
  });

  it('teaches nothing about the next payment', () => {
    const b = inTwo(book, bills.card);
    const next = { ...bills.card, category: undefined };
    expect(matcherFor(b).suggest(next)).toEqual(matcherFor({ ...book, rows: book.rows.filter((r) => r.id !== bills.card.id) }).suggest(next));
  });
});

describe('a split payment and Google', () => {
  const b = Object.values(bills).reduce(inTwo, book);
  /** The sheet with these rows in it, read again. */
  const sheetWith = (x: Book) => readGoogleCopy(openWorkbook(googleCopy(x.rows.map((r) => ({ kind: r.kind, date: r.date, raw: r.raw, category: r.category ?? '', ...(r.month && { month: r.month }) })), { to: '2026-12' }).bytes), TODAY);

  it('is pasted as a row for each part', () => {
    const { text } = copyForGoogle(b, 'card')!;
    expect(text.split('\n').filter((l) => / \(\d\/2 of [\d.]+\)\t/.test(l))).toHaveLength(2);
    const pasted = markPasted(b, 'card');
    const parts = pasted.rows.filter((r) => r.kind === 'card' && isPart(r));
    expect(parts[1].sheetRow).toBe(parts[0].sheetRow! + 1);
  });

  it('comes back as the same parts', () => {
    const { book: again, added, gone, changed } = mergeGoogle(b, sheetWith(b), 'copy.xlsx', '');
    expect([again.rows.length, added, gone, changed]).toEqual([b.rows.length, 0, 0, []]);
    const parts = (x: Book) => x.rows.filter(isPart).map((r) => [r.id, r.category]).sort();
    expect(parts(again)).toEqual(parts(b));
  });

  it('counts once when only one of the two has it split', () => {
    const { book: whole, changed } = mergeGoogle(b, sheetWith(book), 'copy.xlsx', '');
    expect(whole.rows.map((r) => r.id).sort()).toEqual(book.rows.map((r) => r.id).sort());
    expect(changed.map((c) => c.was)).toEqual(['Gifts + House', 'Gifts + House', 'Gifts + House']);
    expect(mergeGoogle(book, sheetWith(b), 'copy.xlsx', '').book.rows.map((r) => r.id).sort()).toEqual(b.rows.map((r) => r.id).sort());
  });
});
