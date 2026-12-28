import { describe, expect, it } from 'vitest';
import { emptyBook } from './book';
import { areTogether, arrange, arrangedAfter, columnIn, columnName, dayIn, headsOf, listFor, listsIn, runsOf, shownWith, viewIn, type ListView, type Rule, type Sorting } from './lists';
import { calcOf } from './tabCalc';
import { enterTab, placeOf, readTyped } from './tabEdit';
import type { LineStep } from './rowSteps';
import { tabsAfter } from './tabRows';
import type { Tab } from './tabs';

const EMPTY: Tab = { name: 'Shed', cells: [], looks: [{}, { bold: true }], widths: {}, hidden: { rows: [], cols: [] }, frozen: { rows: 0, cols: 0 } };

/** A tab with these lines from the first row on, their cells with a | between them. */
function tabWith(lines: string[], { bold = [], name = 'Shed' }: { bold?: string[]; name?: string } = {}): Tab {
  const entries = lines.flatMap((line, r) => line.split('|').flatMap((text, c) => (text.trim() ? [{ row: r + 1, col: c + 1, ...readAs(text.trim()) }] : [])));
  return enterTab(enterTab({ ...EMPTY, name }, entries), bold.map((cell) => ({ ...placeOf(cell), look: { bold: true } })));
}
const readAs = (text: string) => {
  const { look, ...to } = readTyped(text);
  return { to, ...(look ? { look } : {}) };
};
const calcFor = (...tabs: Tab[]) => calcOf({ ...emptyBook(), tabs }, 46_000);

const TOOLS = tabWith([
  'What is in the shed',
  '||=SUM(C4:C10)',
  'Tool|Shelf|Paid|Bought|Left',
  'Saw|Top|$40.00|3/02/2024|=C4/2',
  'rake|Floor|$25.00|14/05/2021|=C5/2',
  'Hammer 10|top|$18.50|1/12/2025|=C6/2',
  'Hammer 9||$12.00||=C7/2',
  'Ladder|Floor|$120.00|20/01/2026|=C8/0',
  'Hose|Wall|a gift|2/03/2024|0',
  'Spade|Floor||9/09/2019|=C10/2',
  '',
  '',
  'Sold',
  'Tool|To|For',
  'Mower|Ana|$90.00',
  'Axe|Ben|$15.00',
  'Total||=SUM(C15:C16)',
]);
const calc = calcFor(TOOLS);
const [LIST, SOLD] = listsIn(TOOLS, calc);
const view = (rules: Rule[], sorts: Sorting[] = [], list = LIST): ListView => ({ list, heads: headsOf(TOOLS, calc, list), rules, sorts });
const rows = (rules: Rule[], sorts: Sorting[] = []) => arrange(TOOLS, calc, view(rules, sorts)).rows;

describe('finding the lists in a tab', () => {
  it('starts below the headings, and leaves out titles above them and totals below', () => {
    expect(listsIn(TOOLS, calc)).toEqual([
      { head: 3, first: 4, last: 10 },
      { head: 14, first: 15, last: 16 },
    ]);
  });

  it('takes a total right below the headings for one too', () => {
    const tab = tabWith(['Tool|Paid', 'All of it|=SUM(B3:B5)', 'Saw|40', 'Rake|25', 'Hose|30', 'Average|=AVERAGE(B3:B5)', 'Most|=MAX(B3:B5)']);
    expect(listsIn(tab, calcFor(tab))).toEqual([{ head: 1, first: 3, last: 5 }]);
  });

  it('doesn’t take a running total or a share of the whole for a total', () => {
    const tab = tabWith(['Tool|Paid|So far|Share', 'Saw|40|=SUM(B$2:B2)|=B2/SUM(B$2:B$4)', 'Rake|25|=SUM(B$2:B3)|=B3/SUM(B$2:B$4)', 'Hose|30|=SUM(B$2:B4)|=B4/SUM(B$2:B$4)']);
    expect(listsIn(tab, calcFor(tab))).toEqual([{ head: 1, first: 2, last: 4 }]);
  });

  it('knows a list without headings, and one that is only a column of words', () => {
    const tab = tabWith(['My numbers', '1|20', '2|30', '', 'Names', 'Ana', 'Ben', '', 'One thing'], { bold: ['A5'] });
    expect(listsIn(tab, calcFor(tab))).toEqual([
      { head: 0, first: 2, last: 3 },
      { head: 5, first: 6, last: 7 },
    ]);
  });

  it('takes the row with a word above most columns, and not the one with groups of them', () => {
    const tab = tabWith(['|Then|||Now', 'Tool|Paid|Shelf|Shop|Worth', 'Saw|40|Top|Ana|30', 'Rake|25|Floor|Ben|10']);
    expect(listsIn(tab, calcFor(tab))).toEqual([{ head: 2, first: 3, last: 4 }]);
  });

  it('doesn’t count rows where formulas come to nothing', () => {
    const tab = tabWith(['Tool|Paid|Half', 'Saw|40|=IF(B2="","",B2/2)', 'Rake|25|=IF(B3="","",B3/2)', '||=IF(B4="","",B4/2)', '||=IF(B5="","",B5/2)']);
    expect(listsIn(tab, calcFor(tab))).toEqual([{ head: 1, first: 2, last: 3 }]);
  });

  it('finds the one that a cell is about', () => {
    const lists = [LIST, SOLD];
    const at = (row: number | null, col: number) => listFor(TOOLS, calc, lists, row, col);
    expect([at(5, 2), at(3, 2), at(1, 2), at(15, 2), at(17, 1), at(40, 1)]).toEqual([LIST, LIST, LIST, SOLD, SOLD, SOLD]);
    // All of a column is about the longest list that has something in it.
    expect([at(null, 1), at(null, 4), at(15, 4), at(5, 9), at(null, 9)]).toEqual([LIST, LIST, null, null, null]);
  });

  it('calls a column by its heading, also where a list goes on below a gap', () => {
    const tab = tabWith(['Tool|Paid', 'Saw|40', 'Rake|25', '', 'Hose|30|x', 'Axe|10|y']);
    const [c, lists] = [calcFor(tab), listsIn(tab, calcFor(tab))];
    expect(lists.map((l) => columnName(tab, c, lists, l, 2))).toEqual(['Paid', 'Paid']);
    expect(columnName(tab, c, lists, lists[1], 3)).toBe('Column C');
  });
});

describe('what is in a column', () => {
  it('has everything once, in order, with what is empty last', () => {
    expect(columnIn(TOOLS, calc, LIST, 2)).toEqual({
      col: 2, kind: 'text',
      values: [{ text: 'Floor', key: 'floor', n: 3 }, { text: 'Top', key: 'top', n: 2 }, { text: 'Wall', key: 'wall', n: 1 }, { text: '', key: '', n: 1 }],
    });
  });

  it('says what kind of thing it has', () => {
    const paid = columnIn(TOOLS, calc, LIST, 3);
    expect([paid.kind, paid.format, paid.values.map((v) => v.text)]).toEqual(['number', '"$"#,##0.00', ['$12.00', '$18.50', '$25.00', '$40.00', '$120.00', 'a gift', '']]);
    expect(columnIn(TOOLS, calc, LIST, 4).kind).toBe('date');
    expect(columnIn(TOOLS, calc, LIST, 5).values.at(-1)!.text).toBe('#DIV/0!');
  });

  it('only has what the other columns leave', () => {
    const rules: Rule[] = [{ col: 2, only: ['floor'] }, { col: 1, words: 'saw' }];
    expect(columnIn(TOOLS, calc, LIST, 1, rules).values.map((v) => v.text)).toEqual(['Ladder', 'rake', 'Spade']);
  });
});

describe('showing a part of a list', () => {
  it('goes by what is ticked, whatever the capitals', () => {
    expect(rows([{ col: 2, only: ['top'] }])).toEqual([4, 6]);
    expect(rows([{ col: 2, only: ['wall', ''] }])).toEqual([7, 9]);
    expect(rows([{ col: 2, only: [] }])).toEqual([]);
  });

  it('goes by words, amounts and days', () => {
    expect(rows([{ col: 1, words: ' HAM 1 ' }])).toEqual([6]);
    expect(rows([{ col: 3, from: 25 }])).toEqual([4, 5, 8]);
    expect(rows([{ col: 3, from: 12, to: 25 }])).toEqual([5, 6, 7]);
    expect(rows([{ col: 4, from: dayIn('2024', false)!, to: dayIn('Dec 2025', true)! }])).toEqual([4, 6, 9]);
  });

  it('wants all of it at once, and nothing when nothing is asked', () => {
    expect(rows([{ col: 2, only: ['floor'] }, { col: 3, to: 100 }])).toEqual([5]);
    expect(rows([{ col: 2, words: ' ' }])).toEqual([4, 5, 6, 7, 8, 9, 10]);
  });

  it('leaves out what the sheet hides itself', () => {
    const tab = { ...TOOLS, hidden: { rows: [6, 9], cols: [] } };
    expect(arrange(tab, calc, view([{ col: 2, only: ['Top', 'Wall'] }]))).toMatchObject({ rows: [4], of: 5 });
    expect(columnIn(tab, calc, LIST, 2).values.map((v) => [v.text, v.n])).toEqual([['Floor', 3], ['Top', 1], ['', 1]]);
    // Unless it is shown here, and so does what is hidden here.
    expect(arrange({ ...tab, show: { rows: { 4: false, 6: true } } }, calc, view([{ col: 2, only: ['Top', 'Wall'] }]))).toMatchObject({ rows: [6], of: 5 });
  });

  it('takes a day with a time for that day', () => {
    const tab = enterTab(tabWith(['Tool|Used', 'Saw|1/02/2026', 'Rake|2/02/2026']), [{ ...placeOf('B2'), to: { v: dayIn('1/2/2026', true)! + 0.75 } }]);
    const c = calcFor(tab);
    expect(arrange(tab, c, { list: listsIn(tab, c)[0], heads: [], rules: [{ col: 2, to: dayIn('1/2/2026', true)! }], sorts: [] }).rows).toEqual([2]);
  });
});

describe('sorting a list', () => {
  it('sorts words, amounts and days, with what is empty last both ways', () => {
    expect(rows([], [{ col: 1 }])).toEqual([7, 6, 9, 8, 5, 4, 10]);
    expect(rows([], [{ col: 3 }])).toEqual([7, 6, 5, 4, 8, 9, 10]);
    expect(rows([], [{ col: 3, isDown: true }])).toEqual([8, 4, 5, 6, 7, 9, 10]);
    expect(rows([], [{ col: 4, isDown: true }])).toEqual([8, 6, 9, 4, 5, 10, 7]);
    // What can't be worked out comes after what can.
    expect(rows([], [{ col: 5 }]).at(-1)).toBe(8);
  });

  it('leaves rows that have the same as they were, or goes by what was sorted before', () => {
    expect(rows([], [{ col: 2 }])).toEqual([5, 8, 10, 4, 6, 9, 7]);
    expect(rows([], [{ col: 2 }, { col: 3, isDown: true }])).toEqual([8, 5, 10, 4, 6, 9, 7]);
  });

  it('sorts what is left of it', () => {
    expect(rows([{ col: 2, only: ['floor'] }], [{ col: 3, isDown: true }])).toEqual([8, 5, 10]);
  });

  it('keeps everything around the list in its place', () => {
    const all = Array.from({ length: 20 }, (_, i) => i + 1).filter((r) => r !== 6);
    const sorted = arrange(TOOLS, calc, view([], [{ col: 3 }]));
    expect(shownWith(all, sorted)).toEqual([1, 2, 3, 7, 5, 4, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  });
});

describe('rows that are shown in another order', () => {
  it('knows which are next to each other in the sheet', () => {
    expect([areTogether([6, 4, 5]), areTogether([4, 6]), areTogether([9])]).toEqual([true, false, true]);
    expect(runsOf([9, 4, 6, 5])).toEqual([[4, 6], [9, 9]]);
  });
});

describe('a view when rows and columns come and go', () => {
  const sorted = arrange(TOOLS, calc, view([{ col: 2, only: ['top', 'floor'] }], [{ col: 3 }]));
  const after = (step: LineStep, beside?: { row: number; isBehind: boolean }) => arrangedAfter(sorted, step, beside);

  it('shows a new row beside the one that it was put next to', () => {
    expect(sorted.rows).toEqual([6, 5, 4, 8, 10]);
    expect(after({ at: 6, n: 1 }, { row: 5, isBehind: true })).toMatchObject({ list: { head: 3, first: 4, last: 11 }, rows: [7, 5, 6, 4, 9, 11], of: 8 });
    expect(after({ at: 4, n: 2 }, { row: 4, isBehind: false })).toMatchObject({ list: { head: 3, first: 4, last: 12 }, rows: [8, 7, 4, 5, 6, 10, 12], of: 9 });
    expect(after({ at: 11, n: 1 }, { row: 10, isBehind: true })).toMatchObject({ list: { last: 11 }, rows: [6, 5, 4, 8, 10, 11] });
  });

  it('leaves new rows around the list out of it', () => {
    expect(after({ at: 4, n: 1 }, { row: 3, isBehind: true })).toMatchObject({ list: { head: 3, first: 5, last: 11 }, rows: [7, 6, 5, 9, 11] });
    expect(after({ at: 11, n: 1 }, { row: 11, isBehind: false })).toMatchObject({ list: { last: 10 }, rows: sorted.rows });
    expect(after({ at: 1, n: 1 }, { row: 1, isBehind: false })).toMatchObject({ list: { head: 4, first: 5, last: 11 }, rows: [7, 6, 5, 9, 11] });
  });

  it('goes on without rows that were taken out', () => {
    expect(after({ at: 5, n: 1, isOut: true })).toMatchObject({ list: { first: 4, last: 9 }, rows: [5, 4, 7, 9], of: 6 });
    expect(after({ at: 9, n: 4, isOut: true })).toMatchObject({ list: { first: 4, last: 8 }, rows: [6, 5, 4, 8] });
    expect(after({ at: 2, n: 12, isOut: true })).toBeNull();
  });

  it('follows its columns', () => {
    expect(after({ at: 1, n: 1, cols: true })).toMatchObject({ rules: [{ col: 3 }], sorts: [{ col: 4 }], heads: ['', 'Tool', 'Shelf', 'Paid', 'Bought', 'Left'] });
    expect(after({ at: 2, n: 1, cols: true, isOut: true })).toMatchObject({ rules: [], sorts: [{ col: 2 }], heads: ['Tool', 'Paid', 'Bought', 'Left'] });
    expect(after({ at: 2, n: 2, cols: true, isOut: true })).toBeNull();
  });

  it('is found again by its headings', () => {
    const was = view([{ col: 2, only: ['top'] }], [{ col: 3 }]);
    const found = (step: LineStep) => {
      const [tab] = tabsAfter([TOOLS], 'Shed', step);
      return viewIn(tab, calcFor(tab), was);
    };
    expect(viewIn(TOOLS, calc, was)).toEqual(was);
    expect(found({ at: 1, n: 2 })).toMatchObject({ list: { head: 5, first: 6, last: 12 }, rules: [{ col: 2 }] });
    expect(found({ at: 2, n: 1, cols: true })).toMatchObject({ rules: [{ col: 3 }], sorts: [{ col: 4 }] });
    expect(found({ at: 2, n: 1, cols: true, isOut: true })).toMatchObject({ rules: [], sorts: [{ col: 2 }] });
    expect(found({ at: 1, n: 10, isOut: true })).toBeNull();
    // A heading that got another name is still the same column.
    const renamed = enterTab(TOOLS, [{ ...placeOf('B3'), to: { v: 'Place' } }]);
    expect(viewIn(renamed, calcFor(renamed), was)).toMatchObject({ rules: [{ col: 2 }], sorts: [{ col: 3 }] });
  });
});

describe('days that are typed to look for', () => {
  it('can be a day, a month or a year', () => {
    const range = (text: string) => [dayIn(text, false), dayIn(text, true)];
    expect(range('3/02/2024')).toEqual([45325, 45325]);
    expect(range('Feb 2024')).toEqual([45323, 45351]);
    expect(range('2/2024')).toEqual([45323, 45351]);
    expect(range('December 2025')).toEqual([45992, 46022]);
    expect(range('2025')).toEqual([45658, 46022]);
    for (const text of ['', '12', 'soon', '13/2025', 'Foo 2025', '3000']) expect([text, dayIn(text, false)]).toEqual([text, null]);
  });
});
