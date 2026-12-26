import { beforeAll, describe, expect, it } from 'vitest';
import { appSheet } from '../sample/app';
import { TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { partNow } from './appSettings';
import { emptyBook, type Book } from './book';
import { planFor, planHeadersIn, readForApp, type AppPart } from './forApp';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { planIn, runsOut } from './graphs';
import { chanceOf, growingIn, pathOf, risksIn, risksOf, type Risks } from './planRisks';
import { calcOf, sheetTime } from './tabCalc';
import { enterCells, placeOf, readTyped } from './tabEdit';
import { spendingRows, withSpending } from './tryOut';
import { openWorkbook } from './xlsx';

const NOW = new Date(TODAY);
const PLAN = 'Stop early';
let book: Book;
let part: AppPart;
/** The same, with more in the plan: pay, a pension and a legacy, and what is usually spent. */
let full: Book;
let fullPart: AppPart;

const type = (b: Book, cells: Record<string, string>) => enterCells(b, PLAN, Object.entries(cells).map(([cell, text]) => {
  const { look, ...to } = readTyped(text);
  return { ...placeOf(cell), to, ...(look ? { look } : {}) };
}));
/** The app's settings with other values in them. */
const withSettings = (b: Book, to: Record<string, string>): Book => Object.entries(to).reduce((now, [key, v]) => {
  const { cells } = now.tabs.find((t) => t.name === 'AppConfig')!;
  const at = cells.findIndex((line) => line[0]?.v === 'setting' && line[1]?.v === key);
  const row = (at < 0 ? cells.length : at) + 1;
  return enterCells(now, 'AppConfig', [{ row, col: 1, to: { v: 'setting' } }, { row, col: 2, to: { v: key } }, { row, col: 10, to: { v } }]);
}, b);
const partOf = (b: Book) => partNow(b, part, sheetTime(NOW));
const rowsOfPlan = Array.from({ length: 46 }, (_, i) => i + 11);

beforeAll(async () => {
  const wb = openWorkbook(appSheet(fakeRows()).bytes);
  book = mergeGoogle(emptyBook(), readGoogleCopy(wb, TODAY), 'copy.xlsx', TODAY).book;
  part = (await readForApp(null, wb, { file: 'copy.xlsx', at: TODAY }))!;
  full = type(book, {
    H10: 'Pay packet', I10: 'State money', J10: 'Legacy', K10: 'Usual costs',
    ...Object.fromEntries(rowsOfPlan.flatMap((r) => [
      [`G${r}`, `=C${r}+D${r}-E${r}+F${r}+I${r}+J${r}`],
      [`H${r}`, `=IF(A${r}<55,60000,IF(A${r}<$B$8,20000,0))`],
      [`I${r}`, `=IF(A${r}>=70,15000,0)`],
      [`J${r}`, r === 26 ? '90000' : '0'],
      [`K${r}`, '1000'],
    ])),
    // The plan has last year in it as well.
    A11: '44', B3: '44', B11: '2025',
  });
  // The app reads the new columns too.
  const row = full.tabs.find((t) => t.name === 'AppConfig')!.cells.findIndex((line) => line.some((c) => c?.v === 'A10:G56')) + 1;
  full = withSettings(enterCells(full, 'AppConfig', [{ row, col: 5, to: { v: 'A10:K56' } }]), {
    plan_columns: 'age=Age; year=Year; investments=At the start; added=Put in; expenses=Spent; income=Pay packet; pension=State money; inheritance=Legacy; model=Usual costs',
    plan_compare_spending: 'all_spending',
    pension_planning_age: '67',
  });
  fullPart = partOf(full);
});

interface Plan {
  age: number;
  to?: number;
  rate?: number;
  /** What happens to the money at the start of a year. */
  at?: (age: number, worth: number) => number;
  /** What is spent, from what the plan has. */
  spent?: (n: number, i: number) => number;
  /** From this age on. */
  pension?: number;
  legacy?: number;
}
/** The made-up plan, worked out here once more. */
function byHand(b: Book, { age, rate = 0.05, at = (_, n) => n, spent = (n) => n, pension = Infinity, legacy = 0 }: Plan): number[] {
  const calc = calcOf(b, sheetTime(NOW));
  const [cost, start] = [5, 6].map((row) => calc.value(PLAN, row, 2) as number);
  const first = calc.value(PLAN, 3, 2) as number;
  const out: number[] = [];
  let worth = start;
  for (let a = first; a <= first + 45; a++) {
    worth = at(a, worth);
    if (a >= age) out.push(worth);
    const isWorking = a < 59;
    const goes = spent(isWorking ? 0 : cost * 1.02 ** (a - first), a - age);
    const comes = isWorking ? 12000 : 0;
    worth += comes - goes + (worth + comes / 2 - goes / 2) * rate + (a >= pension ? 15000 : 0) + (a === first + 15 ? legacy : 0);
  }
  return out;
}
const close = (a: number[], b: number[]) => {
  expect(a).toHaveLength(b.length);
  a.forEach((n, i) => expect(n).toBeCloseTo(b[i], 3));
};
const caseOf = (risks: Risks, key: string) => risks.cases.find((c) => c.key === key)!;

describe('how the money of a plan grows', () => {
  const growing = (b: Book) => {
    const tab = b.tabs.find((t) => t.name === PLAN)!;
    return growingIn(b, tab, planHeadersIn(part), pathOf(b, PLAN, planHeadersIn(part), 3, NOW)!, NOW);
  };

  it('is found from the plan itself', () => {
    const { growth, flow } = growing(book)!;
    expect(growth).toHaveLength(45);
    growth.forEach((g) => expect(g).toBeCloseTo(1.05, 6));
    // $12,000 in a year, and half a year's return on it.
    expect(flow[0]).toBeCloseTo(12000 * 1.025, 3);
    expect(flow.findIndex((n) => n < 0)).toBe(14);
  });

  it('starts where the plan does, when its first years come from forecasts', () => {
    const { growth, flow } = growing(type(book, { C12: '110000', C13: '140000' }))!;
    growth.forEach((g) => expect(g).toBeCloseTo(1.05, 6));
    expect(flow[1]).toBeCloseTo(140_000 - 110_000 * 1.05, 3);
    expect(flow[2]).toBeCloseTo(12000 * 1.025, 3);
  });

  it('is nothing when each year is typed in, or is worked out in another way', () => {
    expect(growing(type(book, Object.fromEntries(rowsOfPlan.map((r) => [`C${r}`, String(r * 1000)]))))).toBeNull();
    expect(growing(type(book, { C30: '=G29*3' }))).toBeNull();
  });
});

describe('the plan with one thing changed at a time', () => {
  it('has what makes sense for the plan that there is', () => {
    const risks = risksOf(book, part, NOW)!;
    expect(risks.cases.map((c) => `${c.name}: ${c.says}`)).toEqual([
      'As it is now: 5% return a year',
      'Costs rise faster: 1.5% a year more than the plan has',
      'Lower returns: 1% a year less',
      'Markets fall at 59: 40% in the year that you stop working',
    ]);
    expect([risks.at, risks.ages[0], risks.ages.length]).toEqual([80, 45, 46]);
    risks.cases.forEach((c) => {
      expect(c.then).toBe(c.worth[35]);
      expect(c.gone).toBe(runsOut(risks.ages, c.worth));
    });
  });

  it('is worked out by the plan’s own formulas', () => {
    const risks = risksOf(book, part, NOW)!;
    close(caseOf(risks, 'now').worth, byHand(book, { age: 45 }));
    close(caseOf(risks, 'costs').worth, byHand(book, { age: 45, spent: (n, i) => n * 1.015 ** i }));
    close(caseOf(risks, 'fall').worth, byHand(book, { age: 45, at: (age, n) => (age === 59 ? n * 0.6 : n) }));
  });

  it('takes one from the growth of every year for lower returns, until the money is gone', () => {
    const { growth, flow } = growingIn(book, book.tabs.find((t) => t.name === PLAN)!, planHeadersIn(part), pathOf(book, PLAN, planHeadersIn(part), 3, NOW)!, NOW)!;
    const { worth, gone } = caseOf(risksOf(book, part, NOW)!, 'return');
    expect(worth[1]).toBeCloseTo(worth[0] * (growth[0] - 0.01) + flow[0], 6);
    expect(gone!).toBeLessThan(risksOf(book, part, NOW)!.cases[0].gone!);
    expect(new Set(worth.slice(gone! - 45)).size).toBe(1);
  });

  it('knows about pay, a pension, a legacy and what was spent before', () => {
    const { plan } = planFor(full, fullPart, NOW)!;
    expect([plan.partAge, plan.fullAge, plan.pensionAge, plan.start]).toEqual([55, 59, 70, 1]);
    const risks = risksOf(full, fullPart, NOW)!;
    expect(risks.cases.map((c) => c.key)).toEqual(['now', 'inherit', 'gap', 'costs', 'return', 'fall', 'pension']);
    // This year is the first one, and not last year.
    expect(risks.ages[0]).toBe(45);
    const its = { age: 45, pension: 70, legacy: 90000 };
    close(caseOf(risks, 'now').worth, byHand(full, its));
    close(caseOf(risks, 'inherit').worth, byHand(full, { ...its, legacy: 0 }));
    close(caseOf(risks, 'pension').worth, byHand(full, { ...its, pension: 67 }));
    close(caseOf(risks, 'fall').worth, byHand(full, { ...its, at: (age, n) => (age === 55 ? n * 0.6 : n) }));
    expect([caseOf(risks, 'fall').says, caseOf(risks, 'pension').name, caseOf(risks, 'pension').says]).toEqual(['40% in the year that you go part-time', 'Pension from 67', 'Instead of 70']);
  });

  it('goes on with what the last years really cost, from when there are no forecasts', () => {
    const { ledger } = planFor(full, fullPart, NOW)!;
    const last = ledger.num('all_spending', ledger.yearRow(2025)!.row);
    const before = caseOf(risksOf(full, fullPart, NOW)!, 'gap');
    expect(before.says).toBe(`$${(Math.round((last - 1000) / 100) * 100).toLocaleString('en-NZ')} a year more than the plan has, as in 2025`);
    const first = Math.max(...ledger.years.map((y) => y.year)) + 1;
    close(before.worth, byHand(full, { age: 45, pension: 70, legacy: 90000, spent: (n, i) => (2026 + i >= first ? n + last - 1000 : n) }));
    // Someone who tries out spending more is that much closer to it.
    const tab = full.tabs.find((t) => t.name === PLAN)!;
    const place = planIn(tab, planHeadersIn(fullPart))!;
    const plan = pathOf(full, PLAN, planHeadersIn(fullPart), place.worth[0].col, NOW)!;
    const tried = (more: number) => risksOf(withSpending(full, PLAN, 5, spendingRows(tab, plan, 5), more), fullPart, NOW, more)!;
    expect(caseOf(tried(2000), 'gap').says).toBe(`$${(Math.round((last - 3000) / 100) * 100).toLocaleString('en-NZ')} a year more than that, as in 2025`);
    expect(caseOf(tried(last - 1000), 'gap')).toBeUndefined();
  });

  it('takes the figures of the app’s settings', () => {
    expect(risksOf(full, partOf(withSettings(full, { pension_planning_age: '70' })), NOW)!.cases.map((c) => c.key)).not.toContain('pension');
    expect(risksOf(book, part, NOW)!.chance!.spread).toBe(0.15);
  });

  it('can be worked out bit by bit, and is nothing without a plan', () => {
    const steps = risksIn(full, fullPart, NOW);
    let n = 0;
    while (!steps.next().done) n++;
    expect(n).toBeGreaterThan(7);
    expect(risksOf({ ...book, tabs: [] }, part, NOW)).toBeNull();
    expect(risksOf(type(book, { A10: 'Something' }), part, NOW)).toBeNull();
  });
});

describe('returns that go up and down', () => {
  const ages = Array.from({ length: 41 }, (_, i) => 60 + i);
  /** So much a year goes out of a million, at 5% a year. */
  const spend = (out: number) => {
    const growing = { growth: ages.slice(1).map(() => 1.05), flow: ages.slice(1).map(() => -out) };
    const now = [1_000_000];
    growing.growth.forEach((g, i) => now.push(now[i] * g - out));
    return { growing, now, ages };
  };
  const chance = (out: number, spread = 0.15, runs?: number) => {
    const { growing, ...plan } = spend(out);
    return chanceOf(plan, growing, spread, runs);
  };

  it('is the plan itself when they don’t', () => {
    const still = chance(30_000, 0, 10);
    [still.low, still.mid, still.high].forEach((line) => close(line, spend(30_000).now));
    expect([still.lasts, still.gone, still.mean]).toEqual([1, null, expect.closeTo(0.05, 9)]);
    // At 5%, this is gone at 81.
    const gone = chance(80_000, 0, 10);
    expect([gone.lasts, gone.gone]).toEqual([0, runsOut(ages, spend(80_000).now)]);
    expect(Math.min(...gone.low)).toBe(0);
  });

  it('has fewer runs that last when more goes out, or when returns differ more', () => {
    const lasts = [20_000, 40_000, 60_000].map((out) => chance(out).lasts);
    expect(lasts[0]).toBeGreaterThan(0.9);
    expect(lasts[0] > lasts[1] && lasts[1] > lasts[2]).toBe(true);
    expect(chance(40_000, 0.05).lasts).toBeGreaterThan(chance(40_000, 0.25).lasts);
    const { low, mid, high } = chance(40_000);
    ages.forEach((_, i) => expect(low[i] <= mid[i] && mid[i] <= high[i]).toBe(true));
  });

  it('never has more runs that last when a little more goes out', () => {
    // Each run has its own returns, whatever happened in the runs before it. So no run gets better.
    const lasts = Array.from({ length: 41 }, (_, i) => chance(30_000 + i * 500, 0.15, 300).lasts);
    lasts.slice(1).forEach((n, i) => expect(n, `${30_500 + i * 500} a year`).toBeLessThanOrEqual(lasts[i]));
    expect(lasts[0]).toBeGreaterThan(lasts[40]);
  });

  it('says the same each time', () => {
    expect(chance(40_000)).toEqual(chance(40_000));
    expect(risksOf(book, part, NOW)!.chance).toEqual(risksOf(book, part, NOW)!.chance);
  });
});
