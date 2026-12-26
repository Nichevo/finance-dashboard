import { describe, expect, it } from 'vitest';
import { appSheet } from '../sample/app';
import { TODAY } from '../sample/loaded';
import { THINGS_AT_HOME as THINGS } from '../sample/whatIfs';
import { fakeRows } from '../sample/world';
import { partNow } from './appSettings';
import { emptyBook, readBook, writeBook, type Book } from './book';
import { copyForApp, planTabIn, readForApp, thingsTabIn, type AppPart } from './forApp';
import { readGoogleCopy, type GoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { awayIn, inBar } from './resets';
import { Fault } from './sheetFormula';
import { calcOf } from './tabCalc';
import { enterCells, placeOf, readTyped, tabsForGoogle } from './tabEdit';
import { addTab, copyTab, formulaRenamed, freeName, missing, removeTab, renameTab, tabsNamed, usedBy, wrongTabName } from './tabList';
import { insertColumns, insertRows, setWidths } from './tabRows';
import { cellIn, type Tab } from './tabs';
import { openWorkbook } from './xlsx';

const NOW = 46357.4;
const wb = openWorkbook(appSheet(fakeRows()).bytes);
const copy = readGoogleCopy(wb, TODAY);
const load = (book: Book, google = copy) => mergeGoogle(book, google, 'copy.xlsx', TODAY);
const book = load(emptyBook()).book;
const part = (await readForApp(null, wb, { file: 'copy.xlsx', at: '2026-12-01T00:00:00Z' } as never)) as AppPart;

const names = (b: Pick<Book, 'tabs'>) => b.tabs.map((t) => t.name);
const tabOf = (b: Pick<Book, 'tabs'>, name: string) => b.tabs.find((t) => t.name === name)!;
const at = (b: Pick<Book, 'tabs'>, tab: string, cell: string) => cellIn(tabOf(b, tab), placeOf(cell).row, placeOf(cell).col);
const value = (b: Book, tab: string, cell: string) => {
  const v = calcOf(b, NOW).value(tab, placeOf(cell).row, placeOf(cell).col);
  return v instanceof Fault ? v.name : v;
};
function type(b: Book, tab: string, cells: Record<string, string>): Book {
  return enterCells(b, tab, Object.entries(cells).map(([cell, text]) => {
    const { look, ...to } = readTyped(text, tabOf(b, tab).looks[at(b, tab, cell)?.s ?? 0]);
    return { ...placeOf(cell), to: Object.keys(to).length ? to : null, look };
  }));
}
/** What Google has once this was done there. What is only for the tool isn't in it. */
function google(how: (b: Book) => Book): GoogleCopy {
  const { tabs, behind } = how({ ...emptyBook(), tabs: copy.tabs, behind: copy.behind });
  return { ...copy, behind, tabs: tabs.map(({ changed: _c, steps: _s, was: _w, made: _m, wide: _v, dressed: _d, ...t }): Tab => t) };
}
/** Pasted cells have no looks of their own. */
const bare = (t: Tab): Tab => ({ ...t, cells: t.cells.map((line) => line.map((c) => c && { ...(c.f === undefined ? {} : { f: c.f }), ...(c.v === undefined ? {} : { v: c.v }) })) });

describe('the name of a tab', () => {
  it('changes in a formula, and nothing else does', () => {
    expect(formulaRenamed("Later!B4+'Later'!B5+LATER!$B$6:B7+Latest!B4+B4&\"Later!B4\"", 'Later', 'After')).toBe('After!B4+After!B5+After!$B$6:B7+Latest!B4+B4&"Later!B4"');
    expect(formulaRenamed("SUM('Things at home'!D4:D15)", THINGS, "Jo's things")).toBe("SUM('Jo''s things'!D4:D15)");
    expect(formulaRenamed("'Jo''s things'!A1+'Not Jo''s things'!A1", "Jo's things", 'Q1')).toBe("'Q1'!A1+'Not Jo''s things'!A1");
    expect(formulaRenamed('REF!A1+#REF!+A1', 'REF', 'True')).toBe("'True'!A1+#REF!+A1");
    expect(tabsNamed("Later!B4+'Jo''s things'!A1&\"No!B4\"+#REF!+B4")).toEqual(['Later', "Jo's things"]);
  });

  it('can’t be one that is there, here or in Google', () => {
    expect(wrongTabName(book, 'Picnic')).toBeNull();
    expect(wrongTabName(book, '  ')).toMatch('needs a name');
    for (const name of ['later', ' LATER ', 'Plan', 'Bank']) expect(wrongTabName(book, name)).toMatch('called that already');
    expect(wrongTabName(book, 'LATER', 'Later')).toBeNull();
    expect(wrongTabName(removeTab(book, 'Later'), 'Later')).toMatch('Google still has');
    const renamed = renameTab(book, 'Later', 'After');
    expect(wrongTabName(renamed, 'Later')).toMatch('Google still has');
    // It can have its own name back.
    expect(wrongTabName(renamed, 'Later', 'After')).toBeNull();
    expect(wrongTabName(emptyBook(), 'AppConfig')).toMatch('settings');
    expect([freeName(book, 'Later'), freeName(addTab(book, 'Later 2'), 'Later'), freeName(addTab(book, 'Later 2'), 'Later 2')]).toEqual(['Later 2', 'Later 3', 'Later 3']);
  });
});

describe('a new tab', () => {
  const mine = type(addTab(book, ' Picnic ', 'Later'), 'Picnic', { A1: 'Ferry', B1: '$900', A3: 'Food', B3: '=B1/2', B4: "=SUM(B1:B3)+'Loan faster'!B1" });

  it('comes behind the one that is open, and works like the others', () => {
    expect(names(mine)).toEqual(names(book).flatMap((n) => (n === 'Later' ? [n, 'Picnic'] : [n])));
    expect(value(mine, 'Picnic', 'B4')).toBe(1350 + Number(value(book, 'Loan faster', 'B1')));
    expect(value(type(mine, 'Notes', { A9: '=Picnic!B3' }), 'Notes', 'A9')).toBe(450);
    expect(names(addTab(book, 'Last'))).toEqual([...names(book), 'Last']);
  });

  it('goes to Google as a tab to add, and then in one piece', () => {
    const paste = tabsForGoogle(insertRows(mine, 'Picnic', 2, 1, 2))!;
    expect(paste.tabs).toEqual([{ is: 'add', tab: 'Picnic' }]);
    expect(paste.lines).toEqual([]);
    expect(paste.blocks).toEqual([{ tab: 'Picnic', from: 'A1', to: 'B5', cells: 5, text: "Ferry\t900\n\t\n\t\nFood\t=B1/2\n\t=SUM(B1:B4)+'Loan faster'!B1" }]);
    expect(tabsForGoogle(addTab(book, 'Picnic'))).toMatchObject({ tabs: [{ is: 'add' }], blocks: [], empty: [] });
  });

  it('stays when a fresh copy doesn’t have it, and follows what the sheet has got since', () => {
    const again = load(insertColumns(mine, 'Loan faster', 2, 1, 2), google((b) => insertRows(b, 'Loan faster', 1, 1, 1))).book;
    expect(names(again)).toEqual(names(mine));
    expect(at(again, 'Picnic', 'B4')!.f).toBe("SUM(B1:B3)+'Loan faster'!C1");
    expect(tabsForGoogle(again)!.tabs).toEqual([{ is: 'add', tab: 'Picnic' }]);
    expect(names(load(addTab(book, 'Empty')).book)).toContain('Empty');
  });

  it('is an ordinary one once Google has it, and keeps the looks that it has here', () => {
    const empty = load(mine, google((b) => addTab(b, 'Picnic')));
    expect(empty.tabClashes).toEqual([]);
    expect(tabsForGoogle(empty.book)).toMatchObject({ tabs: [], blocks: [{ tab: 'Picnic', from: 'A1', to: 'B1' }, { from: 'A3', to: 'B3' }, { from: 'B4' }] });
    const pasted = google((b) => ({ ...b, tabs: [...b.tabs, bare(tabOf(mine, 'Picnic'))] }));
    const done = load(empty.book, pasted);
    expect(done.tabClashes).toEqual([]);
    expect(tabsForGoogle(done.book)).toBeNull();
    const look = (b: Book) => tabOf(b, 'Picnic').looks[at(b, 'Picnic', 'B1')!.s ?? 0];
    expect(look(mine).format).toBe('"$"#,##0.00');
    expect(look(done.book)).toEqual(look(mine));
    // Also with the copy after that, and where the sheet has another number now.
    const later = load(done.book, google((b) => ({ ...b, tabs: [...b.tabs, tabOf(type({ ...b, tabs: [bare(tabOf(mine, 'Picnic'))] }, 'Picnic', { B1: '950' }), 'Picnic')] })));
    expect([at(later.book, 'Picnic', 'B1')!.v, look(later.book)]).toEqual([950, look(mine)]);
    expect(tabOf(later.book, 'Picnic').made).toEqual({ isThere: true });
    // When it is removed there, it is gone here too.
    expect(names(load(later.book).book)).not.toContain('Picnic');
  });

  it('has to be added again when it was removed there with something still to paste', () => {
    const there = load(mine, google((b) => ({ ...b, tabs: [...b.tabs, bare(tabOf(mine, 'Picnic'))] }))).book;
    const again = load(type(there, 'Picnic', { A4: 'All' })).book;
    expect(tabsForGoogle(again)).toMatchObject({ tabs: [{ is: 'add', tab: 'Picnic' }], blocks: [{ from: 'A1', to: 'B4', cells: 6 }] });
  });
});

describe('a copy of a tab', () => {
  const mine = type(copyTab(book, 'Loan faster', 'Loan slower'), 'Loan slower', { B5: '$50' });

  it('has everything of the first one, and only looks at itself', () => {
    expect(names(mine).indexOf('Loan slower')).toBe(names(mine).indexOf('Loan faster') + 1);
    expect(value(copyTab(book, 'Loan faster', 'Same'), 'Same', 'B20')).toBe(value(book, 'Loan faster', 'B20'));
    expect(Number(value(mine, 'Loan slower', 'B20'))).toBeGreaterThan(Number(value(mine, 'Loan faster', 'B20')));
    expect(tabOf(mine, 'Loan slower')).toMatchObject({ widths: tabOf(book, 'Loan faster').widths, frozen: tabOf(book, 'Loan faster').frozen });
  });

  it('stays in the list when it is a plan by age, with the names of its variables', () => {
    const named: Book = { ...book, variables: { 'Stop early': { 'Stop at age': { name: 'Freedom' } } } };
    const plan = copyTab(named, 'Stop early', 'Stop later');
    expect([...awayIn(plan, part)]).not.toContain('Stop later');
    expect(plan.variables['Stop later']).toEqual(named.variables['Stop early']);
    expect(inBar(plan, part)).toEqual(inBar(book, part));
  });

  it('goes to Google as a copy, with only what is different to paste', () => {
    expect(tabsForGoogle(mine)).toEqual({ tabs: [{ is: 'add', tab: 'Loan slower', like: 'Loan faster' }], lines: [], blocks: [{ tab: 'Loan slower', from: 'B5', to: 'B5', cells: 1, text: '50' }], empty: [] });
    // What wasn't in Google yet has to be done in both of them.
    const two = tabsForGoogle(copyTab(type(insertRows(book, 'Loan faster', 7, 1, 7), 'Loan faster', { A7: 'Here' }), 'Loan faster', 'Loan slower'))!;
    expect(two.lines).toEqual(['Loan faster', 'Loan slower'].map((tab) => ({ tab, steps: [{ at: 7, n: 1 }] })));
    expect(two.blocks.map((b) => `${b.tab} ${b.from}`)).toEqual(['Loan faster A7', 'Loan slower A7']);
  });

  it('stays the way that it is when the first one changes in Google before the copy is made there', () => {
    const first = type(insertRows(book, 'Loan faster', 7, 1, 7), 'Loan faster', { A7: 'Here' });
    const both = copyTab(first, 'Loan faster', 'Loan slower');
    // Google has the row now, and what was typed in it, and something else was changed there.
    const again = load(both, google((b) => type(insertRows(b, 'Loan faster', 7, 1, 7), 'Loan faster', { A7: 'Here', B3: '15' }))).book;
    expect(at(again, 'Loan slower', 'B3')!.v).toBe(20);
    expect(tabsForGoogle(again)).toEqual({ tabs: [{ is: 'add', tab: 'Loan slower', like: 'Loan faster' }], lines: [], blocks: [{ tab: 'Loan slower', from: 'B3', to: 'B3', cells: 1, text: '20' }], empty: [] });
  });

  it('is an ordinary one once Google has it', () => {
    const there = load(mine, google((b) => copyTab(b, 'Loan faster', 'Loan slower')));
    expect(there.tabClashes).toEqual([]);
    expect(tabsForGoogle(there.book)).toMatchObject({ tabs: [], blocks: [{ tab: 'Loan slower', from: 'B5' }] });
  });

  it('is a new tab when the first one is gone', () => {
    const lost = load(mine, google((b) => removeTab(b, 'Loan faster'))).book;
    expect(tabsForGoogle(lost)!.tabs).toEqual([{ is: 'add', tab: 'Loan slower' }]);
    expect(tabsForGoogle(lost)!.blocks[0]).toMatchObject({ from: 'A1' });
    expect(value(lost, 'Loan slower', 'B20')).toBe(value(mine, 'Loan slower', 'B20'));
  });
});

describe('another name for a tab', () => {
  const mine = renameTab(type(book, THINGS, { B6: 'Teapot' }), THINGS, 'Our things');

  it('goes into every formula, and into what the app reads', () => {
    const later = renameTab(book, 'Loan faster', "Jo's loan");
    expect(at(later, 'Stop early', 'B6')!.f).toContain("+'Jo''s loan'!B1");
    expect(value(later, 'Stop early', 'B6')).toBe(value(book, 'Stop early', 'B6'));
    const now = (b: Book) => partNow(b, part, 46_000);
    expect(thingsTabIn(now(book))).toBe(THINGS);
    expect(thingsTabIn(now(mine))).toBe('Our things');
    expect(copyForApp(mine, now(mine), TODAY).sheet.datasets.assets[3][1]).toBe('Teapot');
    expect(planTabIn(now(renameTab(book, 'Stop early', 'Freedom')))).toBe('Freedom');
    expect(inBar(mine, now(mine)).map((b) => b.tab)).toEqual(['Stop early', 'Our things']);
  });

  it('keeps what goes by the name', () => {
    const own: Book = { ...book, away: { Later: true }, bar: { Notes: true }, variables: { 'Stop early': { a: { name: 'b' } } }, resets: [{ tab: 'Stop early' } as never] };
    const next = [['Later', 'After'], ['Notes', 'Words'], ['Stop early', 'Freedom']].reduce((b, [from, to]) => renameTab(b, from, to), own);
    expect(next).toMatchObject({ away: { After: true }, bar: { Words: true }, variables: { Freedom: { a: { name: 'b' } } }, resets: [{ tab: 'Freedom' }] });
  });

  it('goes to Google first, and is done again after a copy with the old name', () => {
    expect(tabsForGoogle(mine)).toMatchObject({ tabs: [{ is: 'rename', tab: THINGS, to: 'Our things' }], blocks: [{ tab: 'AppConfig', text: 'Our things' }, { tab: 'Our things', from: 'B6' }] });
    const again = load(renameTab(mine, 'Loan faster', 'Owings'));
    expect(again.tabClashes).toEqual([]);
    expect(names(again.book)).toEqual(names(renameTab(mine, 'Loan faster', 'Owings')));
    expect(at(again.book, 'Stop early', 'B6')!.f).toContain('+Owings!B1');
    expect(tabsForGoogle(again.book)!.tabs).toHaveLength(2);
    const done = load(again.book, google((b) => renameTab(renameTab(b, THINGS, 'Our things'), 'Loan faster', 'Owings')));
    expect(tabsForGoogle(done.book)!.tabs).toEqual([]);
    expect(done.tabClashes).toEqual([]);
  });

  it('is nothing to do when it gets its old name back, or was only made here', () => {
    expect(renameTab(renameTab(book, 'Later', 'After'), 'After', 'Later').tabs).toEqual(book.tabs);
    expect(tabsForGoogle(renameTab(addTab(book, 'New'), 'New', 'Newer'))!.tabs).toEqual([{ is: 'add', tab: 'Newer' }]);
  });

  it('goes along to a copy that Google doesn’t have yet', () => {
    const both = renameTab(copyTab(book, 'Loan faster', 'Loan slower'), 'Loan faster', 'Owings');
    expect(tabsForGoogle(both)!.tabs).toEqual([{ is: 'rename', tab: 'Loan faster', to: 'Owings' }, { is: 'add', tab: 'Loan slower', like: 'Owings' }]);
    for (const b of [load(both), load(both, google((x) => renameTab(x, 'Loan faster', 'Owings')))]) expect(tabsForGoogle(b.book)!.blocks).toEqual([]);
  });
});

describe('taking a tab away', () => {
  it('says what would miss it', () => {
    expect(missing(book, 'Loan faster')).toEqual({ tabs: ['Stop early'], byApp: false });
    expect(missing(book, THINGS)).toEqual({ tabs: [], byApp: true });
    expect(usedBy(book, 'Later')).toEqual([]);
    // The planning tab can look at it where the tool has a figure of its own.
    const looks = { ...book, google: { ...book.google!, looksAt: { Plan: ['Loan faster'], Bank: [] } } };
    expect(missing(looks, 'Loan faster').tabs).toEqual(['Plan', 'Stop early']);
    expect(missing(renameTab(looks, 'Loan faster', 'Owings'), 'Owings').tabs).toEqual(['Plan', 'Stop early']);
  });

  it('knows which tabs the planning tab looks at', () => {
    expect(copy.looksAt).toMatchObject({ Bank: [] });
    expect(Object.keys(copy.looksAt)).toHaveLength(2);
  });

  it('stays away until Google doesn’t have it either', () => {
    const mine = removeTab(book, 'Later');
    expect(names(mine)).not.toContain('Later');
    expect(tabsForGoogle(mine)!.tabs).toEqual([{ is: 'remove', tab: 'Later' }]);
    const again = load(mine).book;
    expect([names(again), again.gone]).toEqual([names(mine), ['Later']]);
    const done = load(again, google((b) => removeTab(b, 'Later'))).book;
    expect([names(done), done.gone, tabsForGoogle(done)]).toEqual([names(mine), [], null]);
    expect(value(removeTab(book, 'Loan faster'), 'Stop early', 'B6')).toBe('#REF!');
  });

  it('goes by the name that Google has, and is nothing to do for one that was only made here', () => {
    const renamed = removeTab(renameTab(copyTab(book, 'Later', 'Later 2'), 'Later', 'After'), 'After');
    expect(tabsForGoogle(renamed)!.tabs).toEqual([{ is: 'add', tab: 'Later 2', like: 'Later' }, { is: 'remove', tab: 'Later' }]);
    expect(names(load(renamed).book)).toEqual(names(renamed));
    expect(tabsForGoogle(load(renamed).book)!.blocks.map((b) => b.tab)).toEqual(['AppConfig']);
    expect(removeTab(addTab(book, 'New'), 'New')).toEqual(book);
  });
});

it('comes back from the master file the same', () => {
  const mine = removeTab(renameTab(setWidths(copyTab(addTab(book, 'New'), 'Later', 'Later 2'), 'Later 2', { 1: 300 }), 'Notes', 'Words'), 'Rates now');
  expect(readBook(writeBook(mine))).toEqual(mine);
});
