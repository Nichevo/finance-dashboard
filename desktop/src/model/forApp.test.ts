import { beforeAll, describe, expect, it } from 'vitest';
import { buildLedger, type Ledger } from '../../../src/data/ledger';
import { lock, newKey, openKey, unlock } from '../../../src/data/locked';
import { readToolCopy, sheetDataOf } from '../../../src/data/toolCopy';
import { onTrack } from '../../../src/model/onTrack';
import { project, whatIfDefs } from '../../../src/model/future';
import { planOf } from '../../../src/model/planOf';
import { defaultsOf } from '../../../src/model/scenario';
import { appSheet, fieldOf } from '../sample/app';
import { investmentsCopy } from '../sample/investments';
import { TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { emptyBook, makeTxn, type Book } from './book';
import { copyForApp, onTrackIn, planHeadersIn, readForApp, workbooksOf, type AppPart } from './forApp';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { planIn, runsOut } from './graphs';
import { pathOf } from './planRisks';
import { sharesCopy } from '../sample/shares';
import { enter } from './planEdit';
import { addYear } from './planYears';
import { enterCells } from './tabEdit';
import { enterWorth } from './holdingEdit';
import { openWorkbook } from './xlsx';

const LOADED = '2026-12-24T09:00:00.000Z';
const of = (file: string) => ({ file, at: LOADED });
const open = (bytes: Uint8Array) => openWorkbook(bytes);

let book: Book;
let part: AppPart;
/** The app's own view of the sheet, and of the copy that the tool made from it. */
let sheet: Ledger;
let tool: Ledger;

const ledgerOf = (b: Book, p: AppPart) => buildLedger(sheetDataOf(readToolCopy(JSON.stringify(copyForApp(b, p, LOADED)))));

beforeAll(async () => {
  const wb = open(appSheet(fakeRows()).bytes);
  book = mergeGoogle(emptyBook(), readGoogleCopy(wb, TODAY), 'copy.xlsx', TODAY).book;
  part = (await readForApp((await readForApp(null, wb, of('copy.xlsx')))!, open(investmentsCopy().bytes), of('funds.xlsx')))!;
  sheet = buildLedger(sheetDataOf({ app: 'Finance Tool', version: 1, made: LOADED, from: {}, sheet: part.sheet }));
  tool = ledgerOf(book, part);
});

describe('what the app reads', () => {
  it('is found with the app’s own settings', () => {
    expect(sheet.months.length).toBe(39);
    expect(sheet.years.map((y) => y.year)).toEqual([2025, 2026, 2027, 2028]);
    expect(sheet.goals.map((y) => y.year)).toEqual([2026, 2027]);
    expect(sheet.lastActual).toEqual({ year: 2026, month: 11 });
    expect(part.sheet.columns.price_a_unit.find((x) => x.startsWith('$'))).toBe('$0.2885');
    expect(part.sheet.datasets.later[1]).toEqual(['50', '$52,000', '5.0%']);
  });

  it('says what is missing, and from where', () => {
    expect(part.sheet.missing).toEqual([
      { key: 'not_there', reason: 'no column headed "Not there" in Plan' },
      { key: 'fees', reason: 'nothing in Fees!A1:B20 (check the tab name and range)' },
    ]);
  });

  it('knows its workbooks by their tabs, and keeps what the others had', async () => {
    expect(workbooksOf(part).map((w) => [w.key, w.from?.file])).toEqual([['', 'copy.xlsx'], ['funds_workbook', 'funds.xlsx']]);
    const newer = (await readForApp(part, open(investmentsCopy(111).bytes), of('newer.xlsx')))!;
    expect(newer.sheet.datasets.funds.at(-1)![2]).toBe('111.00');
    expect(newer.sheet.datasets.later).toEqual(part.sheet.datasets.later);
    expect(newer.sheet.signature).not.toBe(part.sheet.signature);
    const again = (await readForApp(newer, open(appSheet(fakeRows()).bytes), of('again.xlsx')))!;
    expect(again.sheet.datasets.funds.at(-1)![2]).toBe('111.00');
    expect(again.from).toEqual({ '': of('again.xlsx'), funds_workbook: of('newer.xlsx') });
  });

  it('is nothing for another spreadsheet, or without the settings', async () => {
    expect(await readForApp(part, open(sharesCopy().bytes), of('shares.xlsx'))).toBeNull();
    expect(await readForApp(null, open(investmentsCopy().bytes), of('funds.xlsx'))).toBeNull();
  });
});

describe('the copy for the app', () => {
  it('has every figure that the sheet has', () => {
    const off: string[] = [];
    const rows = [
      ...sheet.months.map((m) => [`${m.year}-${m.month}`, m.row, tool.monthRow(m.year, m.month)!.row] as const),
      ...sheet.years.map((y) => [`${y.year}`, y.row, tool.yearRow(y.year)!.row] as const),
      ...sheet.goals.map((y) => [`budget ${y.year}`, y.row, tool.goalRow(y.year)!.row] as const),
    ];
    const plan = Object.entries(part.sheet.found).filter(([, at]) => at.startsWith("'Plan'")).map(([key]) => key);
    expect(plan.length).toBeGreaterThan(40);
    for (const key of plan) {
      for (const [when, a, b] of rows) {
        // The made-up sheet has no years for these.
        if (when.length === 4 && ['price_a_unit', 'units'].includes(key)) continue;
        const [theirs, ours] = [sheet.num(key, a), tool.num(key, b)];
        if (Math.abs(theirs - ours) >= 0.01) off.push(`${key} ${when}: ${theirs} ${ours}`);
      }
    }
    expect(off).toEqual([]);
    expect(tool.months.map((m) => tool.text('comment', m.row))).toEqual(sheet.months.map((m) => sheet.text('comment', m.row)));
  });

  it('has every bank row in its own place', () => {
    for (const key of ['card_text', 'card_category', 'account_category', 'card_month', 'account_month', 'wise_month']) expect(tool.data.columns[key], key).toEqual(sheet.data.columns[key]);
    const numbers = (l: Ledger, key: string) => l.data.columns[key].slice(1).map((_, i) => Math.round(l.num(key, i + 1) * 100));
    for (const key of ['card_amount', 'account_amount', 'wise_dollars']) expect(numbers(tool, key), key).toEqual(numbers(sheet, key));
    expect(tool.lastActual).toEqual(sheet.lastActual);
  });

  it('has what was changed in the tool, and what that changes', () => {
    const changed = ledgerOf(enter(book, [{ when: '2027-03', key: 'groceries', entry: 5000 }]), part);
    const at = (l: Ledger, key: string) => l.num(key, l.monthRow(2027, 3)!.row);
    const more = 5000 - at(tool, 'groceries');
    expect(at(changed, 'food') - at(tool, 'food')).toBeCloseTo(more, 2);
    expect(at(changed, 'left_over') - at(tool, 'left_over')).toBeCloseTo(-more, 2);
    const year = (l: Ledger) => l.num('groceries', l.yearRow(2027)!.row);
    expect(year(changed) - year(tool)).toBeGreaterThanOrEqual(more - 0.01);
    expect(changed.data.signature).not.toBe(tool.data.signature);
  });

  it('has bank rows that aren’t in the sheet yet', () => {
    const raw = ['2026/12/03', '2026/12/04', 'z1', 'DEBIT', '1234', 'CORNER SHOP', '12.30'];
    const more = ledgerOf({ ...book, rows: [...book.rows, makeTxn('card', raw, { category: 'Groceries', by: 'you' })] }, part);
    expect(more.lastActual).toEqual({ year: 2026, month: 12 });
    const last = more.data.columns.card_text.indexOf('CORNER SHOP');
    expect(last).toBe(more.data.columns.card_text.length - 1);
    expect(['card_month', 'card_text', 'card_amount', 'card_category'].map((k) => more.text(k, last))).toEqual(['Dec/2026', 'CORNER SHOP', '12.30', 'Groceries']);
  });

  it('has the other tabs of the sheet, worked out again after a change', () => {
    // On the day that the sheet was copied, because how old things are is worked out anew every day.
    const datasets = (b: Book) => copyForApp(b, part, TODAY).sheet.datasets;
    expect(datasets(book)).toEqual(part.sheet.datasets);
    const changed = enterCells(book, 'Later', [{ row: 2, col: 2, to: { v: 60000 } }, { row: 3, col: 2, to: { f: 'B2*(1+C2)+Plan!B1' } }, { row: 4, col: 3, to: { f: '1/0' } }]);
    expect(datasets(changed).later.slice(1, 4)).toEqual([['50', '$60,000', '5.0%'], ['51', '$63,000', '5.0%'], ['52', part.sheet.datasets.later[3][1]]]);
    // Those of another workbook are as they were.
    expect(datasets(changed).funds).toEqual(part.sheet.datasets.funds);
    expect(copyForApp(changed, part, LOADED).sheet.signature).not.toBe(copyForApp(book, part, LOADED).sheet.signature);
  });

  it('keeps what only the sheet knows', () => {
    // The tool goes on from the sheet as it was, with these cells of it changed.
    const but = (field: string, change: (cells: string[]) => void): AppPart => {
      const cells = [...part.sheet.columns[field]];
      change(cells);
      return { ...part, sheet: { ...part.sheet, columns: { ...part.sheet.columns, [field]: cells } } };
    };
    const [first, second] = sheet.months.map((m) => m.row);
    const budget = sheet.goalRow(2027)!.row;
    const year = tool.yearRow(2027)!.row;
    const detail = ledgerOf(book, but('units', (c) => { c[budget] = '$1,234'; }));
    expect(detail.num('units', detail.goalRow(2027)!.row)).toBe(1234);
    // A total that starts later than what it adds up.
    const late = ledgerOf(book, but('left_over', (c) => { c[first] = ''; }));
    expect([first, second].map((r) => late.text('left_over', r) !== '')).toEqual([false, true]);
    expect(late.num('left_over', year)).toBe(tool.num('left_over', year));
    // A bank row that the tool passes over, and a sum below the last one.
    const rows = ledgerOf({ ...book, rows: book.rows.filter((t) => !(t.kind === 'card' && t.sheetRow === 4)) }, but('card_text', (c) => { c[3] = 'no date'; c.push('', 'Spent'); }));
    expect(rows.data.columns.card_text[3]).toBe('no date');
    expect(rows.data.columns.card_text.at(-1)).toBe('Spent');
  });

  it('leaves a month empty that has no plan yet', () => {
    const last = sheet.months.at(-1)!;
    const columns = Object.fromEntries(Object.entries(part.sheet.columns).map(([k, c]) => [k, k === 'month' || !part.sheet.found[k].startsWith("'Plan'") ? c : c.map((x, r) => (r === last.row ? '' : x))]));
    const bare = { ...part, sheet: { ...part.sheet, columns } };
    const when = `${last.year}-${String(last.month).padStart(2, '0')}`;
    const later = ledgerOf({ ...book, entered: Object.fromEntries(Object.entries(book.entered).filter(([m]) => m !== when)) }, bare);
    expect(later.text('left_over', later.monthRow(last.year, last.month)!.row)).toBe('');
    const planned = ledgerOf(book, bare);
    expect(planned.num('left_over', planned.monthRow(last.year, last.month)!.row)).toBe(tool.num('left_over', last.row));
  });

  it('has a year that was added in the tool', () => {
    const longer = ledgerOf(addYear(book), part);
    expect(longer.months.length).toBe(sheet.months.length + 12);
    expect(longer.years.at(-1)!.year).toBe(2029);
    expect(longer.num(fieldOf('Groceries'), longer.yearRow(2029)!.row)).toBeGreaterThan(1000);
    expect(longer.num(fieldOf('Groceries'), longer.goalRow(2027)!.row)).toBe(7200);
  });

  it('goes to the app under lock', async () => {
    const key = newKey();
    const text = JSON.stringify(copyForApp(book, part, LOADED));
    const locked = await lock(text, await openKey(key));
    expect(locked.length).toBeLessThan(text.length / 4);
    const data = sheetDataOf(readToolCopy(await unlock(locked, await openKey(key))));
    expect(data.loadedAt).toBe(LOADED);
    expect(data.config.settings.years_marker).toBe('By year:');
    expect(() => readToolCopy('{"app":"Something else"}')).toThrow('isn’t a copy');
    expect(() => readToolCopy(text.replace('"version":1', '"version":2'))).toThrow('newer');
  });
});

describe('the answer about retirement', () => {
  const NOW = new Date(LOADED);
  const both = (b: Book) => {
    const ledger = ledgerOf(b, part);
    const plan = planOf(ledger, NOW)!;
    const [headers, name] = [planHeadersIn(part), 'Stop early'];
    const place = planIn(b.tabs.find((t) => t.name === name)!, headers)!;
    return { plan, app: project(plan, defaultsOf(whatIfDefs(plan)), ledger.data.config), here: pathOf(b, name, headers, place.worth[0].col, NOW)! };
  };

  it('is the same on the FIRE screen as on Future in the app', () => {
    // The plan as it is, with a return of 9%, and one that spends all of it.
    const returns = (v: number) => enterCells(book, 'Stop early', [{ row: 4, col: 2, to: { v } }]);
    for (const b of [book, returns(0.09), enterCells(book, 'Stop early', [{ row: 8, col: 2, to: { v: 47 } }])]) {
      const { app, here } = both(b);
      expect(app.path.map((p) => p.age)).toEqual(here.ages);
      app.path.forEach((p, i) => expect(Math.abs(p.balance - here.now[i])).toBeLessThan(1));
      expect(app.runsOut).toBe(runsOut(here.ages, here.now));
    }
    expect([both(book).plan.ret, both(returns(0.09)).plan.ret]).toEqual([0.05, 0.09]);
  });
});

describe('“On track?” in the tool', () => {
  const NOW = new Date(LOADED);
  /** What the app itself makes of its copy. */
  const inApp = (b: Book) => {
    const ledger = ledgerOf(b, part);
    return onTrack(ledger, planOf(ledger, NOW)!);
  };

  it('is the same as in the app', () => {
    const track = onTrackIn(book, part, NOW)!;
    expect(track).toEqual(inApp(book));
    expect([track.year, track.month, track.points.length]).toEqual([2026, 11, 13]);
    expect(track.expected).toBeGreaterThan(track.points[0].plan!);
  });

  it('goes by what is typed here', () => {
    const [was, h] = [onTrackIn(book, part, NOW)!, book.holdings.find((x) => x.name === 'US shares')!];
    const more = enterWorth(book, [{ when: '2026-11', key: h.key, entry: 50_000 }], LOADED);
    expect(onTrackIn(more, part, NOW)!.actual).toBeGreaterThan(was.actual + 30_000);
    expect(onTrackIn(more, part, NOW)).toEqual(inApp(more));
    // A return of 9% in the plan by age, in place of 5%.
    const faster = enterCells(book, 'Stop early', [{ row: 4, col: 2, to: { v: 0.09 } }]);
    expect(onTrackIn(faster, part, NOW)!.gap).toBeLessThan(was.gap);
  });

  it('is nothing without a plan by age', () => {
    const { plan, ...datasets } = part.sheet.datasets;
    expect(plan.length).toBeGreaterThan(40);
    const without = { ...part, sheet: { ...part.sheet, datasets } };
    expect(onTrackIn({ ...book, tabs: [] }, without, NOW)).toBeNull();
    expect(planHeadersIn(part)).toEqual({ age: 'age', year: 'year', investments: 'at the start', added: 'put in', expenses: 'spent' });
    expect(planHeadersIn(null)).toEqual({});
  });
});
