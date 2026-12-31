import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import { emptyBook, type Book } from './book';
import { budgetAt, figuresOf } from './figures';
import { worthsOf } from './holdings';
import { summaryOf, wealthIn } from './summary';

const book = loadedBook();
const f = figuresOf(book);
const at = (month: string, b: Book = book) => summaryOf(b, b === book ? f : figuresOf(b), month)!;
const row = (key: string, month = '2026-11', b?: Book) => at(month, b).rows.find((r) => r.key === key)!;

describe('the key figures of a month', () => {
  it('have what came in, what was spent on what, what was put away and what is left', () => {
    expect(at('2026-11').rows.map((r) => `${r.isPart ? '- ' : ''}${r.name}${r.isOff ? ', off' : ''}`)).toEqual(['All income', 'All spending', '- Home', '- Food', '- Car', '- Fun', '- Life', '- Loan, off', 'Savings', 'Left over']);
    expect(row('= all spending').month.came).toBe(f.at('2026-11', '= all spending'));
    expect(row('= all spending').share!.month).toBeCloseTo(f.at('2026-11', '= all spending')! / f.at('2026-11', '= all income')!, 9);
  });

  it('have parts that come to all spending together', () => {
    for (const month of ['2026-04', '2026-11']) {
      const { rows } = at(month);
      for (const span of ['month', 'soFar', 'year'] as const) {
        const parts = rows.filter((r) => r.isPart).reduce((n, r) => n + r[span].came, 0);
        expect(parts).toBeCloseTo(rows.find((r) => r.key === '= all spending')![span].came, 6);
      }
    }
  });

  it('go against as much of the year’s budget as there are months', () => {
    const [food, all] = [row('= food', '2026-04'), budgetAt(book, '2026', '= food')!];
    expect([food.month.budget, food.soFar.budget, food.year.budget]).toEqual([all / 12, all / 3, all]);
    expect(food.soFar.came).toBeCloseTo(f.sum(['2026-01', '2026-02', '2026-03', '2026-04'], '= food'), 6);
    expect(food.year.came).toBeCloseTo(f.sum(f.months.filter((m) => m.startsWith('2026')), '= food'), 6);
  });

  it('are those of the last month that is over, until the next one is', () => {
    expect([at('2026-12').month, at('2026-10').month]).toEqual(['2026-11', '2026-10']);
    expect([summaryOf(book, f, '2020-01'), summaryOf(emptyBook(), figuresOf(emptyBook()), '2026-12')]).toEqual([null, null]);
  });

  it('say so when there is no budget', () => {
    expect([at('2026-11').hasBudget, at('2025-11').hasBudget]).toEqual([true, false]);
    expect(row('= food', '2025-11').month.budget).toBeUndefined();
  });
});

it('your wealth in a month goes beside that of the month before', () => {
  const w = worthsOf(book, f);
  const [now, before] = [wealthIn(book, w, '2026-11')!, wealthIn(book, w, '2026-10')!];
  expect(now.more).toBeCloseTo(now.worth - before.worth, 6);
  expect(wealthIn(book, w, '2028-01')).toBeUndefined();
});
