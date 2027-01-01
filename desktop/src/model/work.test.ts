import { describe, expect, it } from 'vitest';
import { CAT_FOOD, googleCopy, statementFolder, wiseZip } from '../sample/files';
import { TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { behind } from './behind';
import { emptyBook, makeTxn, spent, type Book } from './book';
import { monthRange } from './dates';
import { figuresOf } from './figures';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle, waiting } from './googleSync';
import { readFile } from './statements';
import { addUp } from './totals';
import { choose, diskName, monthSpan, monthSummary, newsIn, takeIn } from './work';
import { openWorkbook } from './xlsx';

const all = fakeRows();
const want = new Map(all.map((r) => [makeTxn(r.kind, r.raw).id, r.category]));
const start = mergeGoogle(emptyBook(), readGoogleCopy(openWorkbook(googleCopy(all).bytes), TODAY), 'copy.xlsx', '').book;
const files = statementFolder(all).flatMap((f) => readFile(f.name, f.bytes));
const december = all.filter((r) => r.date >= '2026-12-01');
const done = takeIn(start, files, '2027-01-02T09:00:00Z');

describe('new statement files', () => {
  it('says what they would add before adding anything', () => {
    const n = newsIn(start, [...files].reverse());
    expect(n.fresh).toBe(december.length);
    expect(n.tables.map((t) => [t.kind, t.fresh])).toEqual((['card', 'account', 'wise'] as const).map((k) => [k, december.filter((r) => r.kind === k).length]));
    const card = n.tables[0];
    expect(card.known).toBeGreaterThan(0);
    expect(card.from >= '2026-12-01' && card.to <= '2026-12-31').toBe(true);
    expect(card.files).toHaveLength(4);
    expect(n.problems).toEqual([]);
  });

  it('gives the files’ own dates when there is nothing new in them', () => {
    const zip = wiseZip(all, '2026-10-01', '2026-10-31');
    const n = newsIn(start, readFile(zip.name, zip.bytes));
    expect(n).toMatchObject({ fresh: 0, tables: [{ kind: 'wise', fresh: 0, files: [zip.name] }] });
    expect(n.tables[0].from).toMatch(/^2026-10/);
  });

  it('fills in what it is sure of, and leaves the rest to you', () => {
    expect(done.rows).toHaveLength(all.length);
    const added = done.rows.filter((r) => !r.sheetRow);
    expect(added).toHaveLength(december.length);
    for (const r of added) if (r.category !== undefined) expect([r.who, r.category, r.by]).toEqual([r.who, want.get(r.id), 'tool']);
    expect(waiting(done).length).toBeGreaterThan(0);
  });

  it('remembers a file that added nothing, for its balance', () => {
    const again = takeIn(done, files, '2027-02-02T09:00:00Z');
    expect(again.rows).toBe(done.rows);
    expect(new Set(again.statements.map((s) => diskName(s.file))).size).toBe(12);
  });
});

describe('settling a row', () => {
  it('fills in the same payee’s other rows as well', () => {
    const same = waiting(done).filter((r) => r.match.startsWith('PAPER LANTERN'));
    expect(same).toHaveLength(2);
    const c = choose(done, same[0].id, 'Lunches');
    expect(c.also.map((r) => [r.id, r.category, r.by])).toEqual([[same[1].id, 'Lunches', 'tool']]);
    expect(c.book.rows.find((r) => r.id === same[0].id)).toMatchObject({ category: 'Lunches', by: 'you' });
    expect(waiting(c.book)).toHaveLength(waiting(done).length - 2);
    // Nothing else moved.
    expect(c.book.rows.filter((r, i) => r !== done.rows[i])).toHaveLength(2);
  });

  it('counts in the forecasts that look back at its month', () => {
    const [r] = waiting(done).filter((x) => x.kind === 'card' && x.amount > 0);
    const ahead = (b: Book) => b.forecast['2027-01'].groceries;
    const before = figuresOf(done);
    expect(before.over).toBe('2026-12');
    // The average of the last twelve months, with December's own rows in it.
    expect(ahead(done)).toBeCloseTo(before.sum(monthRange('2026-01', '2026-12'), 'groceries') / 12, 6);
    const c = choose(done, r.id, 'Groceries');
    const more = [r, ...c.also].reduce((n, x) => n + spent(x), 0);
    expect(ahead(c.book) - ahead(done)).toBeCloseTo(more / 12, 6);
    // What was expected of December itself stays.
    expect(c.book.forecast['2026-12']).toEqual(start.forecast['2026-12']);
  });

  it('takes “not counted” as an answer', () => {
    const [r] = waiting(done);
    const c = choose(done, r.id, '');
    expect(waiting(c.book).some((x) => x.id === r.id)).toBe(false);
  });
});

describe('a month at a glance', () => {
  const settled = waiting(done).reduce((b: Book, r) => (b.rows.find((x) => x.id === r.id)!.category === undefined ? choose(b, r.id, want.get(r.id)!).book : b), done);
  const s = monthSummary(settled, '2026-12');

  it('adds up spending and income, next to the forecast', () => {
    const out = december.filter((r) => r.kind === 'card').reduce((n, r) => n + Number(r.raw[6]), 0);
    expect(s.income.actual).toBe(12400);
    expect(s.spending.actual).toBeGreaterThan(out);
    expect(s.spending.forecast).toBeGreaterThan(0);
    // It is the average of the twelve months before it.
    expect(s.lines.find((l) => l.name === 'Groceries')!.forecast).toBeCloseTo(start.forecast['2026-12'].groceries, 6);
    expect(s.lines.find((l) => l.name === 'Lunches')).toMatchObject({ forecast: 220, income: false });
    // Past months were closed in the sheet, so they have no forecast.
    expect(monthSummary(settled, '2026-11').spending.forecast).toBeNull();
  });

  it('counts what the planning tab adds to the rows, also when there are none', () => {
    const november = monthSummary(settled, '2026-11').lines;
    expect(november.find((l) => l.name === 'Pets')).toMatchObject({ actual: CAT_FOOD, rows: 0 });
    const rows = behind(settled, figuresOf(settled), 'groceries', ['2026-11']).parts[0].rows.reduce((n, r) => n + spent(r), 0);
    expect(november.find((l) => l.name === 'Groceries')!.actual).toBeCloseTo(rows - CAT_FOOD, 6);
  });

  it('lists categories the planning tab doesn’t have', () => {
    expect(s.others.map((o) => o.name)).toContain('Transfers');
    expect(s.lines.some((l) => l.name === 'Transfers')).toBe(false);
  });

  it('shows the rows behind a figure, biggest first', () => {
    const rows = behind(settled, figuresOf(settled), 'groceries', ['2026-12']).parts[0].rows;
    expect(rows).toHaveLength(s.lines.find((l) => l.name === 'Groceries')!.rows);
    expect(Number(rows[0].raw[6])).toBeGreaterThanOrEqual(Number(rows[1].raw[6]));
  });

  it('knows which months there are', () => {
    expect(monthSpan(settled)).toEqual({ first: '2025-10', last: '2028-12', lastWithRows: '2026-12' });
    // Older figures are typed in.
    expect(monthSpan({ ...settled, typed: { '2019-04': { fuel: 90 } } })!.first).toBe('2019-04');
    expect(monthSpan(emptyBook())).toBeNull();
    expect(addUp(emptyBook().rows).size).toBe(0);
  });
});
