import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLedger } from '../../../src/data/ledger';
import { writeEntries, type PhoneEntry } from '../../../src/data/entries';
import { lock, newKey, openKey, unlock } from '../../../src/data/locked';
import { readToolCopy, sheetDataOf } from '../../../src/data/toolCopy';
import { demoComputer, type DemoComputer } from '../files/demo';
import { readBook, writeBook } from '../model/book';
import { fromSerial } from '../model/dates';
import { figuresOf } from '../model/figures';
import { phoneWaiting, putIn } from '../model/fromPhone';
import { readyForGoogle, waiting } from '../model/googleSync';
import { makeXlsx } from '../model/makeXlsx';
import { withShown } from '../model/planHide';
import { tick, typeTicks, typeChanges } from '../model/planTypes';
import { addYear } from '../model/planYears';
import { placeShares } from '../model/sharesTab';
import { madeFrom } from '../model/spreadsheet';
import { enterCells, placeOf, readTyped, tabsForGoogle } from '../model/tabEdit';
import { copyTab, renameTab } from '../model/tabList';
import { insertColumns, setWidths } from '../model/tabRows';
import { cellIn } from '../model/tabs';
import { inside, workbookIn } from '../model/workbooks';
import { openWorkbook } from '../model/xlsx';
import { LIST } from '../sample/investments';
import { fakeClose, fakePast, fakePrices } from '../sample/shares';
import { fakeRows } from '../sample/world';
import { appSheet } from '../sample/app';
import { Session } from './session';

const SETTINGS = { folder: 'C:\\Dropbox\\Money', statements: ['C:\\Dropbox\\Money\\Statements'] };
const december = fakeRows().filter((r) => r.date >= '2026-12-01').length;

async function begun(pc: DemoComputer = demoComputer(), now?: () => Date) {
  const s = new Session(pc, now);
  await s.start();
  await s.begin(SETTINGS, (await pc.downloads())[0]);
  return { pc, s };
}

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => void vi.useRealTimers());

describe('first use', () => {
  it('makes the master file from a copy of the sheet, then finds the new statements', async () => {
    const pc = demoComputer();
    const s = new Session(pc);
    await s.start();
    expect(s.get().phase).toBe('first-use');
    await expect(s.begin(SETTINGS, null)).rejects.toThrow(/Choose a copy/);
    await s.begin(SETTINGS, (await pc.downloads())[0]);
    expect(s.get()).toMatchObject({ phase: 'ready', busy: null, save: { is: 'saved' }, trouble: [] });
    expect(s.get().check!.comparison.months.every((m) => !m.differences.length)).toBe(true);
    expect(s.get().news!.fresh).toBe(december);
    expect(pc.saved!.text).toContain('"rows"');
  });

  it('opens the master file that is there already, on a second PC', async () => {
    const { pc, s } = await begun();
    s.add();
    await s.finish();
    const other = new Session(pc);
    await other.start();
    expect(other.get().phase).toBe('ready');
    expect(other.get().book.rows).toHaveLength(s.get().book.rows.length);
    expect(other.get().news).toBeNull();
  });

  it('asks for the folder again when the master file is gone', async () => {
    const { pc } = await begun();
    pc.saved = null;
    const again = new Session(pc);
    await again.start();
    expect(again.get()).toMatchObject({ phase: 'first-use', why: expect.stringContaining('no master file in C:\\Dropbox\\Money') });
  });

  it('stops, and says why, when the master file can’t be read', async () => {
    const { pc } = await begun();
    pc.saved = { text: '{"rows": [', stamp: '9' };
    const again = new Session(pc);
    await again.start();
    expect(again.get()).toMatchObject({ phase: 'stuck', why: expect.stringContaining('backups folder') });
  });
});

describe('a copy of Google while the tool leads', () => {
  /** A copy in which Google has one bank row in another category. */
  const changedCopy = () => {
    const rows = fakeRows('2025-01');
    const at = rows.findIndex((r) => r.date.startsWith('2026-05') && r.category === 'Groceries');
    return appSheet(rows.map((r, i) => (i === at ? { ...r, category: 'Gifts' } : r)), { from: '2025-01' }).bytes;
  };
  const figures = (s: Session) => {
    const { book } = s.get();
    const { months, at } = figuresOf(book);
    return months.map((m) => book.plan.map((c) => at(m, c.key)));
  };

  it('is compared, and changes nothing until you ask for that', async () => {
    const { pc, s } = await begun();
    s.enter([{ when: '2027-01', key: 'groceries', entry: 650 }], 'typing');
    const [before, was, part] = [s.get().book, figures(s), pc.appPart];
    pc.read = async () => changedCopy();
    const [sheet] = await pc.downloads();
    await s.loadSheet(sheet);
    const { check, book } = s.get();
    expect(check!.apart).toMatchObject({ added: 0, moved: false, changed: [{ was: 'Groceries', row: { category: 'Gifts' } }], tabs: [] });
    // What was typed here waits to go to Google, but the copy lacks it still.
    expect(check!.apart!.cells.map((c) => [c.when, c.key])).not.toContainEqual(['2027-01', 'groceries']);
    expect(figures(s)).toEqual(was);
    expect(book.tabs).toEqual(before.tabs);
    expect(book.changed).toEqual(before.changed);
    expect(pc.appPart).toBe(part);
    await s.loadSheet(sheet, true);
    expect(s.get().check!.apart).toBeUndefined();
    expect(figures(s)).not.toEqual(was);
    expect(s.get().book.entered['2027-01'].groceries).toBe(650);
    await s.undo();
    expect(figures(s)).toEqual(was);
  }, 20_000);

  it('says which rows and changes Google has by now', async () => {
    const { pc, s } = await begun();
    const [sheet] = await pc.downloads();
    const row = s.get().book.rows.find((r) => r.sheetRow)!;
    // As if this row and this forecast were pasted after the tool had them.
    s.plan((b) => ({ ...b, rows: b.rows.map((r) => (r.id === row.id ? { ...r, sheetRow: undefined } : r)), changed: { '2027-01': { groceries: { was: 1 } } } }), 'typing');
    await s.loadSheet(sheet);
    expect(s.get().book.rows.find((r) => r.id === row.id)!.sheetRow).toBe(row.sheetRow);
    expect(s.get().book.changed).toEqual({});
    expect(s.get().check!.apart).toMatchObject({ added: 0, changed: [], cells: [], tabs: [] });
  });

  it('shows cells that are otherwise in other tabs, and leaves the investments alone too', async () => {
    const { pc, s } = await begun();
    const [sheet, investments] = await pc.downloads();
    // This one isn't in Google, and nothing says that it was changed here.
    s.plan((b) => ({ ...b, tabs: b.tabs.map((t) => (t.name === 'Later' ? { ...t, cells: t.cells.map((line, r) => (r === 1 ? [{ ...line[0], v: 99 }, ...line.slice(1)] : line)) } : t)) }), 'typing');
    await s.loadSheet(sheet);
    expect(s.get().check!.apart!.tabs).toEqual([{ tab: 'Later', cell: 'A2', mine: expect.objectContaining({ v: 99 }), google: expect.objectContaining({ v: 50 }) }]);
    await s.loadForApp();
    const had = s.get().book.workbooks[0].tabs;
    expect(had.length).toBeGreaterThan(0);
    await s.loadSheet(investments);
    expect(s.get().checks[s.get().book.workbooks[0].key].apart).toEqual([]);
    expect(s.get().book.workbooks[0].tabs).toEqual(had);
  });

  it('remembers who leads, on every PC', async () => {
    const { pc, s } = await begun();
    s.lead('alone');
    await s.finish();
    expect(readBook(pc.saved!.text).leads).toBe('alone');
    s.lead('tool');
    expect(s.get().book.leads).toBeUndefined();
  });
});

describe('notes about companies', () => {
  const tab = (name: string, heads: string[], ...rows: string[][]) => ({ ...withoutCells, name, cells: [heads, ...rows].map((line) => line.map((v) => (v ? { v } : undefined))) });
  const withoutCells = { looks: [{}], widths: [], merged: [] };
  const note = { Company: 'Example Co', Kind: 'Summary', Headline: 'A good year', Detail: '=1+1', Period: 'FY2026', Source: 'https://example.com/report', 'Written by': 'Claude' };

  it('go in when you say so, once, and the writer gets a list without amounts', async () => {
    const { pc, s } = await begun();
    s.plan((b) => ({ ...b, tabs: [...b.tabs, tab('Company notes', ['Company', 'Ticker', 'Date', 'Kind', 'Headline', 'Detail', 'Source', 'Period', 'Written by'], ['Example Co', '', '2026-01-02', 'Event', 'New chief', '', '', '', 'Me']), tab('Company figures', ['Company', 'Period', 'Metric', 'Value'])] as typeof b.tabs }), 'two tabs');
    await s.finish();
    expect(JSON.parse(pc.companies!).notes).toEqual([['Example Co', 'Event', '', '2026-01-02', 'New chief']]);
    pc.notes = [{ name: 'New notes 2027-01-03.json', text: JSON.stringify({ notes: [note, { ...note, Kind: 'Event', Headline: 'New chief', Period: '', Date: '2/01/2026' }, { Company: 'No headline' }], figures: [{ company: 'Example Co', period: 'FY2026', metric: 'Employees', value: 120 }] }) }, { name: 'New notes half.json', text: '{"notes": [' }];
    await s.refresh();
    const { files, why } = s.get().notes;
    expect(files.map((f) => [f.notes.notes.length, f.notes.figures.length])).toEqual([[1, 1]]);
    expect(why).toContain('New notes half.json');
    s.takeNotes(files[0].notes, [files[0].name]);
    const cells = (name: string) => s.get().book.tabs.find((t) => t.name === name)!.cells;
    expect(cells('Company notes')[2].map((c) => c?.v)).toEqual(['Example Co', undefined, undefined, 'Summary', 'A good year', '=1+1', 'https://example.com/report', 'FY2026', 'Claude']);
    expect(cells('Company figures')[1].map((c) => c?.v)).toEqual(['Example Co', 'FY2026', 'Employees', 120]);
    await s.refresh();
    expect(s.get().notes.files).toEqual([]);
    await s.undo();
    expect(s.get().notes.files).toHaveLength(1);
  });
});

describe('a month’s work', () => {
  it('adds rows, settles them, copies them for Google and marks them pasted', async () => {
    const { pc, s } = await begun();
    s.add();
    expect(s.get().news).toBeNull();
    const left = waiting(s.get().book);
    expect(s.get().toast).toMatchObject({ undo: true, text: `Added ${december} rows. ${left.length} rows need a category.` });
    for (const r of left) if (s.get().book.rows.find((x) => x.id === r.id)!.category === undefined) s.choose(r.id, 'Gifts');
    expect(waiting(s.get().book)).toEqual([]);
    const start = s.get().book.google!.blocks.card!.nextRow;
    const ready = readyForGoogle(s.get().book, 'card').length;
    expect(await s.copyRows('card', start)).toBe(true);
    expect(pc.copied[0].split('\n')).toHaveLength(ready);
    s.pasted('card', start);
    expect(readyForGoogle(s.get().book, 'card')).toEqual([]);
    expect(await s.copyRows('card', start)).toBe(false);
  });

  it('goes back a step, and finds the files again', async () => {
    const { s } = await begun();
    const before = s.get().book;
    s.add();
    const [r] = waiting(s.get().book);
    s.choose(r.id, 'Gifts');
    await s.undo();
    expect(s.get().book.rows.find((x) => x.id === r.id)!.category).toBeUndefined();
    await s.undo();
    expect(s.get().book).toBe(before);
    expect(s.get().news!.fresh).toBe(december);
    expect(s.get().past).toEqual([]);
    await s.undo();
    expect(s.get().book).toBe(before);
  });

  it('offers a chosen file or pasted text next to what it found', async () => {
    const { s } = await begun();
    s.addText('Hello,World\n1,2');
    expect(s.get().toast).toMatchObject({ bad: true, text: expect.stringContaining('isn’t a statement') });
    s.addText('Date Processed,Date of Transaction,Unique Id,Tran Type,Reference,Description,Amount\n2027/01/03,2027/01/02,2027010301,DEBIT,1,CORNER CAFE,4.50\n');
    expect(s.get().news!.fresh).toBe(december + 1);
    await s.addFile();
    expect(s.get().news!.fresh).toBe(december + 1);
  });

  it('keeps going when one file can’t be opened', async () => {
    const pc = demoComputer();
    const read = pc.read;
    let first = '';
    pc.read = async (path) => {
      if (/091244/.test(path) && (!first || first === path)) {
        first = path;
        throw new Error('it is open in another program');
      }
      return read(path);
    };
    const { s } = await begun(pc);
    expect(s.get().trouble).toEqual([expect.stringMatching(/^Export\d+\.csv: it is open in another program$/)]);
    expect(s.get().news!.tables.map((t) => t.kind)).toEqual(['card', 'account', 'wise']);
  });

  it('keeps going when one folder isn’t there, and reads a file in two of them once', async () => {
    const pc = demoComputer();
    const { statementFiles, read } = pc;
    const opened: string[] = [];
    pc.statementFiles = async (folder) => {
      if (folder === 'D:\\Gone') throw new Error('The folder D:\\Gone isn’t there right now.');
      return statementFiles(SETTINGS.statements[0]);
    };
    pc.read = async (path) => {
      opened.push(path);
      return read(path);
    };
    const s = new Session(pc);
    await s.begin({ ...SETTINGS, statements: ['D:\\Gone', ...SETTINGS.statements, SETTINGS.folder] }, (await pc.downloads())[0]);
    expect(s.get().trouble).toEqual(['The folder D:\\Gone isn’t there right now.']);
    expect(s.get().news!.fresh).toBe(december);
    expect(new Set(opened).size).toBe(opened.length);
  });
});

describe('the planning table', () => {
  it('takes what is typed, saves it, and can go back', async () => {
    const { pc, s } = await begun();
    const before = s.get().book;
    s.enter([{ when: '2027-01', key: 'groceries', entry: 650 }], 'Groceries for January 2027', 'Typed.');
    expect(s.get()).toMatchObject({ save: { is: 'waiting' }, toast: { text: 'Typed.', undo: true }, past: [{ label: 'Groceries for January 2027' }] });
    s.enter([{ when: '2027-01', key: 'groceries', entry: 650 }], 'the same again');
    expect(s.get().past).toHaveLength(1);
    s.shape([{ do: 'move', key: 'lunches', under: '= fun' }], 'moving Lunches');
    await s.finish();
    const saved = readBook(pc.saved!.text);
    expect([saved.entered['2027-01'].groceries, saved.plan.find((c) => c.key === 'lunches')!.under]).toEqual([650, '= fun']);
    await s.undo();
    expect(s.get().toast!.text).toBe('Undid moving Lunches.');
    await s.undo();
    expect(s.get().book).toBe(before);
  });

  it('refuses a formula that would need its own figure', async () => {
    const { s } = await begun();
    const type = (when: string, key: string, entry: string) => s.enter([{ when, key, entry }], 'typing');
    expect(type('2027-01', 'groceries', '[fuel]*2')).toBeNull();
    const { book } = s.get();
    expect(type('2027-01', 'fuel', '[groceries] + 1')).toMatch(/^That would go round in a circle/);
    expect(s.get().book).toBe(book);
    // The month before doesn't need this one.
    expect(type('2027-01', 'fuel', '[groceries] last month')).toBeNull();
    expect(s.get().book).not.toBe(book);
  });

  it('keeps all of it when a fresh copy of the sheet is loaded', async () => {
    const { pc, s } = await begun();
    s.lead('google');
    s.enter([{ when: '2027-01', key: 'groceries', entry: 650 }], 'typing');
    s.shape([{ do: 'rename', key: 'lunches', name: 'Eating out' }], 'another name');
    const { plan, changed } = s.get().book;
    await s.loadSheet((await pc.downloads())[0]);
    expect(s.get().book).toMatchObject({ plan, changed });
    expect(s.get().check).toMatchObject({ added: 0, changed: [], gone: 0, clashes: [] });
    expect(s.get().check!.comparison.months.every((m) => !m.differences.length)).toBe(true);
  });

  it('compares the other tabs with a fresh copy, and keeps what was typed into them', async () => {
    const { pc, s } = await begun();
    s.lead('google');
    const [sheet] = await pc.downloads();
    expect(s.get().check!.tabs).toMatchObject({ kept: 1, differences: [] });
    expect(s.get().check!.tabs.checked).toBeGreaterThan(400);
    const cell = (row: number, col: number) => cellIn(s.get().book.tabs.find((t) => t.name === 'Stop early'), row, col);
    s.plan((b) => enterCells(b, 'Stop early', [{ row: 8, col: 2, to: { v: 55 } }, { row: 1, col: 9, to: { f: 'B8*2' } }]), 'typing');
    await s.loadSheet(sheet);
    expect([cell(8, 2)!.v, cell(1, 9)!.f]).toEqual([55, 'B8*2']);
    // The copy is compared as it is, without what was typed here.
    expect(s.get().check).toMatchObject({ tabClashes: [], tabs: { differences: [] } });
    // As if the sheet had 58 when this was typed, and has something else now.
    s.plan((b) => ({ ...b, tabs: b.tabs.map((t) => (t.changed ? { ...t, changed: { ...t.changed, B8: { v: 58 } } } : t)) }), 'typing');
    await s.loadSheet(sheet);
    expect(s.get().check!.tabClashes).toEqual([{ tab: 'Stop early', cell: 'B8', mine: { v: 55 }, google: { v: 59 } }]);
    expect(cell(8, 2)!.v).toBe(59);
  });

  it('keeps new columns and tabs when it is opened again, and when a fresh copy doesn’t have them yet', async () => {
    const { pc, s } = await begun();
    const before = s.get().book;
    s.plan((b) => insertColumns(b, 'Loan faster', 3, 1, 2), 'putting a column into Loan faster');
    s.plan((b) => setWidths(b, 'Loan faster', { 3: 180 }), 'the width of column C in Loan faster');
    s.plan((b) => enterCells(b, 'Loan faster', [{ row: 7, col: 3, to: { v: 'Words' } }]), 'typing');
    s.plan((b) => copyTab(b, 'Loan faster', 'Loan slower'), 'copying Loan faster');
    s.plan((b) => renameTab(b, 'Stop early', 'Stop later'), 'renaming Stop early');
    const { tabs } = s.get().book;
    await s.finish();
    const other = new Session(pc);
    await other.start();
    expect(other.get().book.tabs).toEqual(tabs);
    await other.loadSheet((await pc.downloads())[0]);
    const now = other.get().book;
    expect(now.tabs.map((t) => t.name)).toEqual(tabs.map((t) => t.name));
    expect(tabsForGoogle(now)).toEqual(tabsForGoogle(s.get().book));
    expect(tabsForGoogle(now)).toMatchObject({
      tabs: [{ is: 'rename', tab: 'Stop early', to: 'Stop later' }, { is: 'add', tab: 'Loan slower', like: 'Loan faster' }],
      lines: [{ tab: 'Loan faster', steps: [{ at: 3, n: 1, cols: true }] }, { tab: 'Loan slower', steps: [{ at: 3, n: 1, cols: true }] }],
    });
    expect(now.tabs.find((t) => t.name === 'Loan slower')!.wide).toEqual({ 3: 180 });
    expect(other.get().check).toMatchObject({ tabClashes: [], tabs: { differences: [] } });
    for (let n = 0; n < 5; n++) s.undo();
    expect(s.get().book).toBe(before);
  });

  it('adds a year, hides a column and changes the expense types, each as one step', async () => {
    const { pc, s } = await begun();
    const before = s.get().book;
    s.plan(addYear, 'adding 2029', 'Added 2029.');
    s.plan((b) => withShown(b, figuresOf(b), 'pets', false), 'hiding Pets');
    s.shape(typeChanges(s.get().book.plan, tick(typeTicks(s.get().book.plan), '= must-haves', ['parking'], true)), 'changing the expense types');
    s.plan((b) => b, 'nothing');
    expect(s.get().past.map((p) => p.label)).toEqual(['adding 2029', 'hiding Pets', 'changing the expense types']);
    await s.finish();
    const saved = readBook(pc.saved!.text);
    expect([saved.until, saved.show, saved.plan.find((c) => c.key === '= must-haves')!.adds]).toEqual(['2029', { pets: false }, expect.arrayContaining(['parking'])]);
    await s.loadSheet((await pc.downloads())[0]);
    expect(s.get().book).toMatchObject({ until: '2029', show: { pets: false }, changed: saved.changed, shape: saved.shape });
    for (let n = 0; n < 4; n++) await s.undo();
    expect(s.get().book).toBe(before);
  });

  it('closes an earlier message with Undo, because that button would now take back something else', async () => {
    const { s } = await begun();
    const type = (entry: number) => s.enter([{ when: '2027-01', key: 'groceries', entry }], 'typing');
    s.plan(addYear, 'adding 2029', 'Added 2029.');
    type(650);
    expect(s.get().toast).toBeNull();
    s.tell('That didn’t work.', { bad: true });
    type(660);
    expect(s.get().toast).toMatchObject({ text: 'That didn’t work.', bad: true });
  });

  it('puts a block for the sheet on the clipboard, or says why it can’t', async () => {
    const { pc, s } = await begun();
    expect([await s.copyText('=J16*1.03'), pc.copied]).toEqual([true, ['=J16*1.03']]);
    pc.copy = async () => Promise.reject(new Error('another program has it'));
    expect(await s.copyText('650')).toBe(false);
    expect(s.get().toast).toMatchObject({ bad: true, text: 'That couldn’t be copied: another program has it' });
  });
});

describe('a new version of the tool', () => {
  it('is only installed once the last change is saved', async () => {
    const { pc, s } = await begun();
    await s.newVersions.useKey('github_pat_EXAMPLE');
    s.add();
    pc.writeBook = async () => Promise.reject(new Error('The disk is full.'));
    await s.update();
    expect(pc.installed).toBe(false);
    expect(s.get().versions.why).toMatch(/isn’t saved/);
  });

  it('comes after a change that wasn’t saved yet', async () => {
    const { pc, s } = await begun();
    await s.newVersions.useKey('github_pat_EXAMPLE');
    const { stamp } = pc.saved!;
    s.add();
    await s.update();
    expect(pc.saved!.stamp).not.toBe(stamp);
    expect(pc.installed).toBe(true);
  });
});

describe('the holdings', () => {
  it('take values for the months up to this one, and what is expected after it', async () => {
    const { pc, s } = await begun(undefined, () => new Date(2027, 0, 1, 8, 30));
    expect(s.today()).toBe('2027-01-01');
    const before = s.get().book;
    const key = '$ index fund';
    s.worth([{ when: '2027-01', key, entry: 31000 }, { when: '2027-02', key, entry: 32000 }], 'typing Index fund', 'Typed.');
    expect(s.get()).toMatchObject({ toast: { text: 'Typed.', undo: true }, past: [{ label: 'typing Index fund' }] });
    await s.finish();
    const saved = readBook(pc.saved!.text);
    expect([saved.worth['2027-01'][key], saved.worth['2027-02'], saved.expect['2027-02'][key]]).toEqual([31000, undefined, 32000]);
    // The sheet doesn't have them yet, so they stay when a fresh copy is loaded.
    await s.loadSheet((await pc.downloads())[0]);
    expect(s.get().book).toMatchObject({ worth: { '2027-01': { [key]: 31000 } }, expect: { '2027-02': { [key]: 32000 } }, changed: saved.changed });
    await s.undo();
    await s.undo();
    expect(s.get().book).toBe(before);
  });
});

describe('shares and prices', () => {
  /** Noon on a day in January, after which every value of that month is due. */
  const at = (day: number, month = 0) => new Date(2027, month, day, 12);
  /** The tool with prices beside it, and the day that it is. */
  async function priced(day = at(25)) {
    const clock = { now: day };
    const pc = demoComputer();
    pc.prices = async () => (pc.wanted.symbols.length ? fakePrices(pc.wanted.symbols, clock.now) : null);
    const { s } = await begun(pc, () => clock.now);
    const found = placeShares(s.get().book, (await s.sharesFrom())!.found).shares;
    const value = (key: string, month = '2027-01') => s.get().book.worth[month]?.[key];
    return { pc, s, clock, found, value };
  }

  it('asks for the exchange rates, and fills them in once there are prices', async () => {
    const { pc, s, value } = await priced();
    expect(pc.wanted).toEqual({ symbols: ['NZDAUD=X', 'NZDUSD=X'], since: {} });
    expect([s.get().prices, s.get().past]).toEqual([null, []]);
    await s.refresh();
    expect(s.get().toast).toMatchObject({ text: 'Filled in 2 values for January 2027 from share prices and exchange rates.', undo: true });
    const rate = value('$ usd');
    expect(rate).toBeGreaterThan(0.5);
    await s.undo();
    await s.refresh();
    // Undo means that you don't want them.
    expect([value('$ usd'), s.get().past]).toEqual([undefined, []]);
    s.usePrices('2027-01', '$ usd', 'using the price of USD');
    expect([value('$ usd'), s.get().past.map((p) => p.label)]).toEqual([rate, ['using the price of USD']]);
  });

  it('saves your shares, and fills in what they are worth', async () => {
    const { pc, s, found, value } = await priced();
    await s.price(found);
    expect(pc.wanted.symbols).toEqual(['NZDAUD=X', 'NZDUSD=X', 'QZZX', 'ZZDS.AX', 'ZZKL.NZ', 'ZZZQ']);
    await s.price(found);
    s.shares(found);
    expect(s.get().toast).toMatchObject({ text: 'Saved your shares, and filled in 2 values for January 2027.' });
    expect(value('$ us shares')).toBeGreaterThan(10_000);
    await s.finish();
    const saved = readBook(pc.saved!.text);
    expect([saved.shares, saved.worth['2027-01']['$ us shares']]).toEqual([found, value('$ us shares')]);
    expect(openWorkbook(pc.spreadsheets.get('Finance spreadsheet.xlsx')!).sheet('Shares')!.text(2, 2)).toBe('Kiwi Leaders Fund');
    // Without the shares it is empty again.
    await s.undo();
    expect([s.get().book.shares, value('$ us shares')]).toEqual([undefined, undefined]);
  });

  it('follows the prices of the day without asking, and fills in the next month as well', async () => {
    const { s, clock, found, value } = await priced(at(21));
    await s.price(found);
    await s.price(found);
    s.shares(found);
    const [early, steps] = [value('$ index fund'), s.get().past.length];
    clock.now = at(22);
    await s.refresh();
    expect(value('$ index fund')).not.toBe(early);
    expect(s.get().past).toHaveLength(steps);
    const last = value('$ index fund');
    clock.now = at(23, 1);
    await s.refresh();
    expect(s.get().toast!.text).toBe('Filled in 4 values for February 2027 from share prices and exchange rates.');
    expect([value('$ index fund'), typeof value('$ index fund', '2027-02')]).toEqual([last, 'number']);
  });

  it('says when the file can’t be read, and works without it', async () => {
    const { pc, s } = await priced();
    pc.prices = async () => '{"half';
    await s.refresh();
    expect(s.get()).toMatchObject({ prices: null, noPrices: 'The file with the prices can’t be read.', past: [] });
    pc.prices = async () => Promise.reject(new Error('The prices couldn’t be read: no access.'));
    await s.refresh();
    expect(s.get().noPrices).toBe('The prices couldn’t be read: no access.');
  });

  it('leaves everything as it is while another PC’s version waits for a choice', async () => {
    const { pc, s, value } = await priced();
    pc.saved = { ...pc.saved!, stamp: 'other' };
    s.enter([{ when: '2027-01', key: 'groceries', entry: 650 }], 'typing');
    await s.finish();
    expect(s.get().save.is).toBe('elsewhere');
    await s.price();
    expect([value('$ usd'), s.get().save.is]).toEqual([undefined, 'elsewhere']);
  });

  it('says so when that isn’t a sheet at all', async () => {
    const { pc, s } = await priced();
    pc.read = async () => new Uint8Array([1, 2, 3]);
    expect(await s.sharesFrom()).toBeNull();
    expect(s.get().toast).toMatchObject({ bad: true });
    pc.chooseFile = async () => null;
    expect(await s.sharesFrom()).toBeNull();
  });
});

describe('the spreadsheet copy', () => {
  const NAME = 'Finance spreadsheet.xlsx';

  it('is made when you leave the tool, and again only after a change', async () => {
    const { pc, s } = await begun();
    const write = vi.spyOn(pc, 'writeSpreadsheet');
    await s.finish();
    expect([...pc.spreadsheets.keys()]).toEqual([NAME]);
    expect(madeFrom(pc.spreadsheets.get(NAME)!)).toBe(pc.saved!.stamp);
    expect(s.get().copy).toEqual({ name: NAME, more: [], at: expect.any(Number), why: null });
    await s.finish();
    expect(write).toHaveBeenCalledTimes(1);
    pc.spreadsheets.clear();
    await s.checkCopy();
    expect(write).toHaveBeenCalledTimes(2);
    s.add();
    await s.finish();
    expect(write).toHaveBeenCalledTimes(3);
    expect(openWorkbook(pc.spreadsheets.get(NAME)!).sheet('Bank rows')!.lastRow).toBe(s.get().book.rows.length + 1);
    // Another PC finds that it is up to date.
    const other = new Session(pc);
    await other.start();
    await other.finish();
    expect(write).toHaveBeenCalledTimes(3);
    expect(other.get().copy.at).not.toBeNull();
  });

  it('never replaces one that was changed in another program', async () => {
    const { pc, s } = await begun();
    const mine = makeXlsx([{ name: 'Mine', rows: [] }], { program: 'LibreOffice', from: '' });
    pc.spreadsheets.set(NAME, mine);
    await s.finish();
    expect(pc.spreadsheets.get(NAME)).toBe(mine);
    expect([...pc.spreadsheets.keys()]).toEqual([NAME, 'Finance spreadsheet 2.xlsx']);
    expect(s.get().copy.name).toBe('Finance spreadsheet 2.xlsx');
  });

  it('says why it couldn’t be saved, and tries again next time', async () => {
    const { pc, s } = await begun();
    const write = pc.writeSpreadsheet;
    pc.writeSpreadsheet = async () => Promise.reject(new Error('It is open in another program.'));
    await s.finish();
    expect(s.get().copy).toEqual({ name: NAME, more: [], at: null, why: 'It is open in another program.' });
    // The master file is safe, so this isn't worth an alarm.
    expect(s.get()).toMatchObject({ save: { is: 'saved' }, toast: null });
    pc.writeSpreadsheet = write;
    await s.finish();
    expect(s.get().copy.why).toBeNull();
  });

  it('has room beside it for a list of its own, which never replaces one that you changed', async () => {
    const { pc, s } = await begun();
    const list = makeXlsx([{ name: 'What there is', rows: [] }], { program: 'Finance Tool', from: 'today' });
    expect([await s.saveOwn('For the insurer 2026-12-01', list), await s.saveOwn('For the insurer 2026-12-01', list)]).toEqual(Array(2).fill('For the insurer 2026-12-01.xlsx'));
    pc.spreadsheets.set('For the insurer 2026-12-01.xlsx', makeXlsx([{ name: 'Mine', rows: [] }], { program: 'LibreOffice', from: '' }));
    expect(await s.saveOwn('For the insurer 2026-12-01', list)).toBe('For the insurer 2026-12-01 2.xlsx');
    pc.writeSpreadsheet = async () => Promise.reject(new Error('It is open in another program.'));
    expect(await s.saveOwn('Another', list)).toBeNull();
    expect(s.get().toast).toMatchObject({ text: 'It is open in another program.' });
  });

  it('isn’t made from something that couldn’t be saved', async () => {
    const { pc, s } = await begun();
    s.add();
    pc.saved = { text: pc.saved!.text, stamp: 'theirs' };
    await s.finish();
    expect(s.get().save.is).toBe('elsewhere');
    expect(pc.spreadsheets.size).toBe(0);
  });
});

describe('another workbook', () => {
  const KEY = 'funds_workbook';
  const list = (s: Session) => workbookIn(s.get().book, KEY)!.tabs.find((t) => t.name === LIST)!;
  const units = (s: Session, name: string) => s.get().book.shares?.find((x) => x.name === name)?.units;
  /** The finance sheet and the investments, on a day with prices. */
  async function both() {
    const clock = { now: new Date('2027-01-21T09:00:00+13:00') };
    const pc = demoComputer();
    pc.prices = async () => (pc.wanted.symbols.length ? fakePrices(pc.wanted.symbols, clock.now) : null);
    const { s } = await begun(pc, () => clock.now);
    const file = (await pc.downloads()).find((f) => f.name.startsWith('Investments'))!;
    await s.loadSheet(file);
    return { pc, s, file, clock };
  }
  const type = (s: Session, cell: string, text: string, label = 'typing') =>
    s.inside(KEY).plan((b) => enterCells(b, LIST, [{ ...placeOf(cell), to: readTyped(text, undefined, true) }]), label);

  it('comes in beside the finance sheet, with its shares, and can be undone', async () => {
    const { pc, s, file } = await both();
    expect(s.get()).toMatchObject({ busy: null, checks: { [KEY]: { file: file.name, tabs: { differences: [] } } } });
    expect(s.get().book.google!.file).toBe('Sample finances.xlsx');
    expect([units(s, 'Zedcorp'), units(s, 'US dollars')]).toEqual([22, 120]);
    // One of its tabs has prices by week since the start of a year, and another one the rate and the price of a fund at the end of each month.
    expect(pc.wanted).toEqual({ symbols: ['NZ-SHARE.SIMP', 'NZDAUD=X', 'NZDUSD=X', 'QZZX', 'ZZDS.AX', 'ZZKL.NZ', 'ZZZQ'], since: { 'NZ-SHARE.SIMP': '2000-01-01', 'NZDUSD=X': '2026-07-16', ZZZQ: '2025-12-22' } });
    s.undo();
    expect([s.get().book.workbooks, s.get().book.shares]).toEqual([[], undefined]);
  });

  it('is saved with the rest, and has a spreadsheet copy of its own', async () => {
    const { pc, s, clock } = await both();
    await s.price();
    await s.finish();
    expect([...pc.spreadsheets.keys()]).toEqual(['Finance spreadsheet.xlsx', 'Finance spreadsheet (Investments).xlsx']);
    expect(s.get().copy).toMatchObject({ name: 'Finance spreadsheet.xlsx', more: ['Finance spreadsheet (Investments).xlsx'], why: null });
    const write = vi.spyOn(pc, 'writeSpreadsheet');
    const other = new Session(pc, () => clock.now);
    await other.start();
    await other.finish();
    expect(write).not.toHaveBeenCalled();
    expect(list(other)).toEqual(list(s));
  });

  it('gives Holdings the number of shares that is typed there', async () => {
    const { s } = await both();
    const f = cellIn(list(s), 8, 3)!.f!;
    type(s, 'C8', `=${f.replace(/^22\*/, '30*')}`);
    expect(units(s, 'Zedcorp')).toBe(30);
    s.undo();
    expect(units(s, 'Zedcorp')).toBe(22);
  });

  it('asks for the price of something new', async () => {
    const { pc, s } = await both();
    type(s, 'C11', '=10*GOOGLEFINANCE("NYSE:ZZNW")');
    await vi.waitFor(() => expect(pc.wanted.symbols).toContain('ZZNW'));
    const want = vi.spyOn(pc, 'wantPrices');
    type(s, 'C2', '8100');
    expect(want).not.toHaveBeenCalled();
  });

  it('goes on with a table of prices, week after week, and saves it', async () => {
    const { pc, s, clock } = await both();
    const lines = (x = s) => workbookIn(x.get().book, KEY)!.tabs.find((t) => t.name === 'Prices by week')!.cells;
    pc.pastPrices = async () => fakePast(pc.wanted.since, clock.now);
    await s.price();
    // The copy has the weeks up to 18 December, and that of 15 January is the last one that is over.
    const grown = lines().filter((line) => line[0]?.grown);
    expect(grown.map((line) => fromSerial(line[0]!.v as number))).toEqual(['2026-12-25', '2027-01-01', '2027-01-08', '2027-01-15']);
    expect(grown[3][1]).toMatchObject({ v: fakeClose('ZZZQ', '2027-01-15'), grown: true });
    // It isn't something that you did.
    expect([s.get().past.at(-1)?.label, tabsForGoogle(inside(s.get().book, KEY)!)]).toEqual(['loading Investments - sample.xlsx', null]);
    await s.finish();
    const other = new Session(pc, () => clock.now);
    await other.start();
    expect(lines(other).filter((line) => line[0]?.grown)).toHaveLength(4);
    clock.now = new Date('2027-01-24T09:00:00+13:00');
    await s.price();
    expect(lines().filter((line) => line[0]?.grown)).toHaveLength(5);
    // A new one is there as soon as its formula is, and goes with it.
    const type = (text: string) => s.inside(KEY).plan((b) => enterCells(b, 'Prices by week', [{ ...placeOf('E1'), to: text ? readTyped(text, undefined, true) : null }]), 'typing');
    type('=GOOGLEFINANCE("NASDAQ:ZZZQ","close",DATE(2027,1,1),TODAY(),"DAILY")');
    expect([lines()[0][5], lines()[1][5]].map((c) => c?.v)).toEqual(['Close', fakeClose('ZZZQ', '2027-01-01')]);
    type('');
    expect(lines().some((line) => line[4]?.v !== undefined || line[5]?.v !== undefined)).toBe(false);
  });

  it('goes on finding the shares when their tab gets a column and another name', async () => {
    const { pc, s, file } = await both();
    s.inside(KEY).plan((b) => renameTab(insertColumns(b, LIST, 2, 1, 1), LIST, 'My list'), 'renaming it');
    const mine = () => workbookIn(s.get().book, KEY)!.tabs.find((t) => t.name === 'My list')!;
    const has = String(cellIn(mine(), 8, 4)!.f);
    s.inside(KEY).plan((b) => enterCells(b, 'My list', [{ row: 8, col: 4, to: { f: has.replace(/^22\*/, '30*') } }]), 'typing');
    expect(units(s, 'Zedcorp')).toBe(30);
    pc.chooseFile = async () => ({ ...file, modified: file.modified + 1000 });
    expect(await s.sharesFrom()).toMatchObject({ isKept: true });
    expect([mine().was, mine().steps, units(s, 'Zedcorp')]).toEqual([LIST, [{ at: 2, n: 1, cols: true }], 30]);
  });

  it('keeps what was typed here when a fresh copy comes, also through the shares window', async () => {
    const { pc, s, file } = await both();
    type(s, 'C2', '8100');
    pc.chooseFile = async () => ({ ...file, modified: file.modified + 1000 });
    expect(await s.sharesFrom()).toMatchObject({ isKept: true });
    expect(cellIn(list(s), 2, 3)!.v).toBe(8100);
    expect(s.get().book.workbooks).toHaveLength(1);
  });
});

describe('the spare backup', () => {
  const NAS = '\\\\NAS\\Backups\\Money';

  it('is made in the folder you choose, and after each change', async () => {
    const { pc, s } = await begun();
    await s.finish();
    expect(pc.spare!.size).toBe(0);
    await s.chooseSpare();
    expect(s.get().settings).toMatchObject({ ...SETTINGS, spare: NAS, spared: expect.any(Number) });
    expect(await pc.settings()).toEqual(s.get().settings);
    expect([...pc.spare!.values()]).toEqual([pc.saved!.text]);
    expect(s.get().spare).toEqual({ busy: false, kept: { day: expect.any(String), days: 1 }, why: null });
    const keep = vi.spyOn(pc, 'keepSpare');
    await s.finish();
    expect(keep).not.toHaveBeenCalled();
    s.add();
    await s.finish();
    expect(keep).toHaveBeenCalledTimes(1);
    expect([...pc.spare!.values()]).toEqual([pc.saved!.text]);
    await s.useSpare(null);
    s.choose(waiting(s.get().book)[0].id, 'Gifts');
    await s.finish();
    expect(keep).toHaveBeenCalledTimes(1);
    expect(s.get().spare).toEqual({ busy: false, kept: null, why: null });
  });

  it('can be made while another setting is saved, without either being lost', async () => {
    let now = new Date('2027-01-05T09:00:00');
    const { pc, s } = await begun(demoComputer(), () => now);
    await s.chooseSpare();
    // Both take a moment, and end in the order in which they are let go.
    const held: (() => void)[] = [];
    const hold = () => new Promise<void>((go) => void held.push(go));
    const { keepSpare, saveSettings } = pc;
    pc.keepSpare = async () => (await hold(), keepSpare());
    pc.saveSettings = async (settings) => (await hold(), saveSettings(settings));
    now = new Date('2027-01-05T10:00:00');
    const spare = s.keepSpare(true);
    const app = s.useApp({ folder: 'C:\\Dropbox\\Apps\\Finance app', key: newKey() });
    await vi.waitFor(() => expect(held).toHaveLength(2));
    held[0]();
    // Time for the backup to say that it is made, while the setting is still being saved.
    for (let i = 0; i < 20; i++) await Promise.resolve();
    for (let i = 1; i < 3; i++) {
      await vi.waitFor(() => expect(held.length).toBeGreaterThan(i));
      held[i]();
    }
    await Promise.all([spare, app]);
    expect(await pc.settings()).toMatchObject({ app: { folder: 'C:\\Dropbox\\Apps\\Finance app' }, spared: now.getTime() });
    expect(s.get().settings).toEqual(await pc.settings());
  });

  it('says why it couldn’t be made, and catches up later', async () => {
    let now = new Date('2027-01-05T09:00:00');
    const { pc, s } = await begun(demoComputer(), () => now);
    await s.chooseSpare();
    const place = pc.spare!;
    pc.spare = null;
    s.add();
    await s.finish();
    // Everything is saved in its own place, so this isn't worth an alarm yet.
    expect(s.get()).toMatchObject({ save: { is: 'saved' }, spare: { why: expect.stringContaining('isn’t there right now') } });
    expect(s.get().toast?.bad).toBeUndefined();
    expect(s.isSpareLate()).toBe(false);
    now = new Date('2027-01-13T09:00:00');
    expect(s.isSpareLate()).toBe(true);
    // Opened again the next week, with the other place still off, and then on.
    const again = new Session(pc, () => now);
    await again.start();
    await vi.waitFor(() => expect(again.get().spare.why).toContain('right now'));
    expect(again.isSpareLate()).toBe(true);
    pc.spare = place;
    await again.refresh();
    await vi.waitFor(() => expect(again.get().spare.why).toBeNull());
    expect(again.isSpareLate()).toBe(false);
    expect([...place.values()]).toContain(pc.saved!.text);
  });

  it('never keeps the window open for long', async () => {
    const { pc, s } = await begun();
    await s.chooseSpare();
    let answer = () => {};
    pc.keepSpare = () => new Promise((_, no) => (answer = () => no(new Error('It took too long.'))));
    s.add();
    const done = vi.fn();
    void s.finish().then(done);
    await vi.advanceTimersByTimeAsync(2900);
    expect(done).not.toHaveBeenCalled();
    expect(s.get().save.is).toBe('saved');
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toHaveBeenCalled();
    // Another folder is chosen while it still waits for this one.
    pc.chooseFolder = async () => 'E:\\Spare';
    const next = s.chooseSpare();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.get().spare).toEqual({ busy: true, kept: null, why: null });
    pc.keepSpare = async () => ({ day: '2027-01-05', days: 1 });
    answer();
    await next;
    expect(s.get()).toMatchObject({ settings: { spare: 'E:\\Spare' }, spare: { busy: false, kept: { days: 1 }, why: null } });
  });
});

describe('what was typed on a phone', () => {
  const entry = (id: string): PhoneEntry => ({ id, at: '2026-12-24T09:00:00.000Z', is: 'plan', month: '2027-03', key: 'groceries', name: 'Groceries', amount: '50', how: 'more' });
  const waits = (s: Session) => phoneWaiting(s.get().book, s.get().phone.entries).map((e) => e.id);

  it('waits here, goes in once, and the next copy tells the phone', async () => {
    const { pc, s } = await begun();
    await s.chooseAppFolder();
    const { folder, key } = s.get().settings!.app!;
    const from = async (k: string, ...ids: string[]) => lock(writeEntries(ids.map(entry)), await openKey(k));
    // One phone still has the key of before.
    pc.phones = [await from(key, 'a', 'b'), await from(newKey(), 'old'), await from(key, 'c')];
    await s.refresh();
    expect([waits(s), s.get().phone.why]).toEqual([['a', 'b', 'c'], null]);
    const was = figuresOf(s.get().book).at('2027-03', 'groceries')!;
    s.plan((b) => putIn(b, s.get().phone.entries.slice(0, 2), s.today()), 'a test');
    expect(figuresOf(s.get().book).at('2027-03', 'groceries')).toBeCloseTo(was + 100, 2);
    await s.sync();
    expect(waits(s)).toEqual(['c']);
    const copy = readToolCopy(await unlock(new Uint8Array(pc.locked!), await openKey(key)));
    expect(sheetDataOf(copy).can!.done).toEqual(['a', 'b']);
    // Taking it back makes them wait again, also after opening the tool another time.
    await s.undo();
    await s.finish();
    const other = new Session(pc);
    await other.start();
    expect(waits(other)).toEqual(['a', 'b', 'c']);
    await other.useApp({ folder, key: newKey() });
    expect(waits(other)).toEqual([]);
  });

  it('says so when a file can’t be read', async () => {
    const { pc, s } = await begun();
    await s.chooseAppFolder();
    pc.phones = [(await lock('{"app":"Finance app","version":2,"entries":[]}', await openKey(s.get().settings!.app!.key)))];
    await s.refresh();
    expect(s.get().phone.why).toContain('newer finance app');
    expect(s.notSynced().join()).toContain('one of your phones');
  });
});

describe('the copy for the app', () => {
  /** What the app would show, with this key. */
  const inApp = async (pc: DemoComputer, key: string) => buildLedger(sheetDataOf(readToolCopy(await unlock(new Uint8Array(pc.locked!), await openKey(key)))));
  const files = (s: Session) => s.get().app.workbooks.map((w) => w.from?.file ?? null);

  it('goes to its folder under lock, and again after a change', async () => {
    const { pc, s } = await begun();
    expect(files(s)).toEqual(['Sample finances.xlsx', null]);
    await s.finish();
    expect(pc.locked).toBeNull();
    await s.chooseAppFolder();
    const { folder, key } = s.get().settings!.app!;
    expect(folder).toBe(await pc.appFolder());
    expect(s.get().app).toMatchObject({ busy: false, why: null, at: expect.any(Number) });
    const first = pc.locked;
    const before = await inApp(pc, key);
    // Nothing changed, so there is nothing to send.
    await s.finish();
    expect(pc.locked).toBe(first);
    s.enter([{ when: '2027-03', key: 'groceries', entry: 5000 }], 'a change');
    await s.finish();
    const after = await inApp(pc, key);
    const at = after.monthRow(2027, 3)!.row;
    expect(after.num('groceries', at)).toBe(5000);
    expect(after.num('left_over', at)).toBeLessThan(before.num('left_over', at));
  });

  it('takes along what the app reads in another workbook', async () => {
    const { pc, s } = await begun();
    await s.chooseAppFolder();
    const { key } = s.get().settings!.app!;
    expect((await inApp(pc, key)).data.datasets.funds).toBeUndefined();
    await s.loadForApp();
    expect(files(s)).toEqual(['Sample finances.xlsx', 'Investments - sample.xlsx']);
    expect((await inApp(pc, key)).data.datasets.funds.length).toBeGreaterThan(20);
    // Another session has them too, also after a fresh copy of the sheet.
    const other = new Session(pc);
    await other.start();
    expect(files(other)).toEqual(['Sample finances.xlsx', 'Investments - sample.xlsx']);
    await other.loadSheet((await pc.downloads())[0]);
    expect(files(other)).toEqual(['Sample finances.xlsx', 'Investments - sample.xlsx']);
    pc.chooseFile = async () => (await pc.downloads()).find((f) => f.name === 'Sample investments.xlsx')!;
    await other.loadForApp();
    expect(other.get().toast).toMatchObject({ bad: true, text: 'The app reads nothing in Sample investments.xlsx.' });
  });

  it('can have another key, and can stop', async () => {
    const { pc, s } = await begun();
    await s.chooseAppFolder();
    const { folder, key } = s.get().settings!.app!;
    const next = newKey();
    await s.useApp({ folder, key: next });
    expect((await inApp(pc, next)).months.length).toBeGreaterThan(12);
    await expect(inApp(pc, key)).rejects.toThrow('another key');
    const last = pc.locked;
    await s.useApp(null);
    s.add();
    await s.finish();
    expect(pc.locked).toBe(last);
  });

  it('never stands in the way of loading the sheet', async () => {
    const pc = demoComputer();
    pc.writeAppPart = async () => Promise.reject(new Error('The disk is full.'));
    const { s } = await begun(pc);
    expect(s.get()).toMatchObject({ phase: 'ready', app: { why: expect.stringContaining('The disk is full.') } });
    await s.loadSheet((await pc.downloads())[0]);
    expect(s.get().check!.file).toBe('Sample finances.xlsx');
  });

  it('says why it couldn’t be made, and tries again', async () => {
    const { pc, s } = await begun();
    const write = pc.writeLocked;
    pc.writeLocked = async () => Promise.reject(new Error('The folder isn’t there right now.'));
    await s.chooseAppFolder();
    expect(s.get().app).toMatchObject({ busy: false, why: 'The folder isn’t there right now.' });
    pc.writeLocked = write;
    await s.finish();
    expect(s.get().app.why).toBeNull();
    expect(pc.locked).not.toBeNull();
  });
});

describe('syncing', () => {
  it('brings everything up to date, and says when', async () => {
    let now = new Date('2027-01-05T09:00:00');
    const { pc, s } = await begun(demoComputer(), () => now);
    await s.chooseAppFolder();
    expect(s.get().sync).toEqual({ busy: false, at: null });
    s.enter([{ when: '2027-03', key: 'groceries', entry: 5000 }], 'a change');
    const [stamp, locked] = [pc.saved!.stamp, pc.locked];
    now = new Date('2027-01-05T12:50:00');
    const done = s.sync();
    expect(s.get().sync.busy).toBe(true);
    await done;
    expect(s.get()).toMatchObject({ sync: { busy: false, at: now.getTime() }, save: { is: 'saved' }, copy: { at: now.getTime() } });
    expect(pc.saved!.stamp).not.toBe(stamp);
    expect(pc.locked).not.toBe(locked);
    expect(s.get().toast?.bad).toBeUndefined();
    // Leaving the tool does the same.
    now = new Date('2027-01-05T14:00:00');
    await s.finish();
    expect(s.get().sync.at).toBe(now.getTime());
  });

  it('opens what another PC saved', async () => {
    const { pc, s } = await begun();
    const other = new Session(pc);
    await other.start();
    other.enter([{ when: '2027-03', key: 'groceries', entry: 5000 }], 'a change');
    await other.save();
    await s.sync();
    expect(s.get().book).toEqual(other.get().book);
    expect(s.get().save.is).toBe('saved');
  });

  it('says why when something can’t be done, and keeps the time of the last one that worked', async () => {
    let now = new Date('2027-01-05T09:00:00');
    const { pc, s } = await begun(demoComputer(), () => now);
    await s.sync();
    const { at } = s.get().sync;
    const write = pc.writeSpreadsheet;
    pc.writeSpreadsheet = async () => Promise.reject(new Error('It is open in another program.'));
    now = new Date('2027-01-05T10:00:00');
    s.add();
    await s.sync();
    expect(s.get()).toMatchObject({ sync: { busy: false, at }, toast: { bad: true, text: 'Not everything is synced. It is open in another program.' } });
    expect(s.notSynced()).toHaveLength(1);
    pc.writeSpreadsheet = write;
    await s.sync();
    expect([s.notSynced(), s.get().sync.at]).toEqual([[], now.getTime()]);
  });
});

describe('saving', () => {
  it('waits a moment, then saves once', async () => {
    const { pc, s } = await begun();
    const stamp = pc.saved!.stamp;
    s.add();
    s.choose(waiting(s.get().book)[0].id, 'Gifts');
    expect(s.get().save.is).toBe('waiting');
    expect(pc.saved!.stamp).toBe(stamp);
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.get().save.is).toBe('saved');
    expect(Number(pc.saved!.stamp)).toBe(Number(stamp) + 1);
  });

  it('never saves over a change from another PC by itself', async () => {
    const { pc, s } = await begun();
    s.add();
    const theirs = { text: pc.saved!.text, stamp: 'theirs' };
    pc.saved = theirs;
    await s.finish();
    expect(s.get().save.is).toBe('elsewhere');
    expect(pc.saved).toBe(theirs);
    // Keep mine:
    await s.save(true);
    expect(s.get().save.is).toBe('saved');
    expect(pc.saved.stamp).not.toBe('theirs');
  });

  it('can open the other version instead', async () => {
    const { pc, s } = await begun();
    s.add();
    pc.saved = { text: pc.saved!.text, stamp: 'theirs' };
    await s.finish();
    const mine = s.get().book.rows.length;
    await s.takeTheirs();
    expect(s.get()).toMatchObject({ save: { is: 'saved' }, past: [] });
    expect(s.get().book.rows.every((r) => r.sheetRow)).toBe(true);
    // Mine isn't lost: it's in the backups folder.
    expect(pc.aside.map((text) => readBook(text).rows.length)).toEqual([mine]);
  });

  it('opens a newer version by itself when there is nothing to lose', async () => {
    const { pc, s } = await begun();
    const other = new Session(pc);
    await other.start();
    other.add();
    await other.finish();
    await s.refresh();
    expect(s.get().book.rows).toHaveLength(other.get().book.rows.length);
    expect(pc.aside).toEqual([]);
    expect(s.get().toast!.text).toMatch(/newest version/);
  });

  it('says why it couldn’t save, and tries again', async () => {
    const { pc, s } = await begun();
    const write = pc.writeBook;
    pc.writeBook = async () => Promise.reject(new Error('The disk is full.'));
    s.add();
    await s.finish();
    expect(s.get().save).toEqual({ is: 'failed', why: 'The disk is full.' });
    pc.writeBook = write;
    await s.save();
    expect(s.get().save.is).toBe('saved');
  });
});

describe('closing with something that isn’t saved', () => {
  const cell = (s: Session) => s.get().book.entered['2027-01']?.groceries;
  const typing = (s: Session, entry: number) => void s.enter([{ when: '2027-01', key: 'groceries', entry }], 'typing');
  const opened = async (pc: DemoComputer) => {
    const s = new Session(pc);
    await s.start();
    return s;
  };

  it('saves it, and leaves nothing to ask about', async () => {
    const { pc, s } = await begun();
    typing(s, 650);
    await pc.close();
    expect(pc.notSaved).toEqual([]);
    const next = await opened(pc);
    expect([cell(next), next.get().unsaved]).toEqual([650, null]);
  });

  it('keeps it on this PC when it can’t be saved, and offers it the next time', async () => {
    const { pc, s } = await begun();
    const { writeBook } = pc;
    pc.writeBook = async () => Promise.reject(new Error('The folder isn’t there right now.'));
    typing(s, 650);
    await pc.close();
    pc.writeBook = writeBook;
    const next = await opened(pc);
    expect(cell(next)).not.toBe(650);
    expect(next.get().unsaved!.has.rows).toBe(s.get().book.rows.length);
    await next.useUnsaved();
    expect(next.get()).toMatchObject({ unsaved: null, save: { is: 'saved' } });
    expect(cell(next)).toBe(650);
    expect(readBook(pc.saved!.text).entered['2027-01'].groceries).toBe(650);
    expect(pc.notSaved).toEqual([]);
    await next.undo();
    expect(cell(next)).not.toBe(650);
  });

  it('keeps both versions when another PC changed the file', async () => {
    const { pc, s } = await begun();
    typing(s, 650);
    const theirs = { text: pc.saved!.text, stamp: 'theirs' };
    pc.saved = theirs;
    await pc.close();
    expect(pc.saved).toBe(theirs);
    const next = await opened(pc);
    const mine = next.get().unsaved!.text;
    await next.leaveUnsaved();
    expect(next.get().unsaved).toBeNull();
    expect([pc.saved, pc.aside, pc.notSaved]).toEqual([theirs, [mine], []]);
  });

  it('puts it in the backups folder when this PC can’t keep it', async () => {
    const { pc, s } = await begun();
    typing(s, 650);
    pc.saved = { text: pc.saved!.text, stamp: 'theirs' };
    pc.keepUnsaved = async () => Promise.reject(new Error('The disk is full.'));
    await pc.close();
    expect(pc.aside).toHaveLength(1);
  });

  it('stays on offer when it still can’t be saved', async () => {
    const { pc, s } = await begun();
    const { writeBook } = pc;
    typing(s, 650);
    pc.writeBook = async () => Promise.reject(new Error('The disk is full.'));
    await pc.close();
    const next = await opened(pc);
    await next.useUnsaved();
    expect(next.get()).toMatchObject({ save: { is: 'failed' }, unsaved: expect.anything() });
    expect(pc.notSaved).toHaveLength(1);
    pc.writeBook = writeBook;
    await next.save();
    expect(readBook(pc.saved!.text).entered['2027-01'].groceries).toBe(650);
  });
});

describe('earlier versions', () => {
  it('can be opened again, and Undo goes back to the present one', async () => {
    const { pc, s } = await begun();
    const start = s.get().book.rows.length;
    s.add();
    await s.finish();
    const { all, why } = await s.backups();
    expect([all.length > 0, why]).toEqual([true, null]);
    expect((await s.readBackup(all[0])).rows).toHaveLength(start);
    expect(await s.goBack(all[0])).toBe(true);
    expect(readBook(pc.saved!.text).rows).toHaveLength(start);
    // The statements are looked at again, so the rows that are gone are on offer.
    expect(s.get()).toMatchObject({ shrunk: null, news: { fresh: december } });
    await s.undo();
    await s.finish();
    expect(readBook(pc.saved!.text).rows).toHaveLength(start + december);
  });

  it('get a damaged master file going again', async () => {
    const { pc, s } = await begun();
    s.add();
    await s.finish();
    pc.saved = { text: '{"rows": [', stamp: '9' };
    const next = new Session(pc);
    await next.start();
    expect(next.get().phase).toBe('stuck');
    expect(await next.goBack((await next.backups()).all[0])).toBe(true);
    expect(next.get()).toMatchObject({ phase: 'ready', why: null, save: { is: 'saved' } });
  });

  it('say why when one can’t be read, and change nothing', async () => {
    const { pc, s } = await begun();
    s.add();
    await s.finish();
    const [first] = (await s.backups()).all;
    pc.backupFiles.set(first.name, '{');
    const { book } = s.get();
    expect(await s.goBack(first)).toBe(false);
    expect(s.get()).toMatchObject({ book, toast: { bad: true } });
  });

  it('are pointed to when the master file lost many of its rows', async () => {
    const { pc, s } = await begun();
    await s.chooseSpare();
    await s.finish();
    const { rows } = s.get().book;
    const spares = () => [...pc.spare!.values()].map((text) => readBook(text).rows.length);
    expect(s.get().settings!.rows).toBe(rows.length);
    pc.saved = { text: writeBook({ ...s.get().book, rows: [] }), stamp: '9' };
    const next = new Session(pc);
    await next.start();
    expect(next.get().shrunk).toEqual({ was: rows.length, now: 0 });
    // Leaving the window doesn't make it the normal number.
    await next.finish();
    expect(next.get().settings!.rows).toBe(rows.length);
    // The good copies stay as they are until it is clear which version is right.
    expect(spares()).toEqual([rows.length]);
    expect(next.notSynced()).toHaveLength(1);
    await next.acceptRows();
    expect(next.get()).toMatchObject({ shrunk: null, settings: { rows: 0 } });
    expect(spares()).toEqual([0]);
  });
});
