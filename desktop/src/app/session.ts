/**
 * Everything the screens show and everything they can do. It holds the master
 * file while the tool is open, saves it shortly after each change, and can go
 * back a step. The screens only draw what is in `State`.
 */
import { CONFIG_TAB } from '../../../src/config/appConfig';
import { readEntries, type PhoneEntry } from '../../../src/data/entries';
import { newKey, openKey, unlock, WrongKey } from '../../../src/data/locked';
import { ChangedElsewhere, type Computer, type FileInfo, type Kept, type Settings } from '../files/computer';
import { backupLabel, backupsIn, hasShrunk, inShort, type Backup, type InShort } from '../model/backups';
import { emptyBook, readBook, writeBook, type Book, type Double } from '../model/book';
import { compareWithGoogle, type Comparison } from '../model/compare';
import { monthLabel } from '../model/dates';
import { looksAround } from '../model/entry';
import { goesRound } from '../model/figures';
import { readGoogleCopy } from '../model/googleCopy';
import { copyForGoogle, markPasted, mergeGoogle, waiting, type Merged } from '../model/googleSync';
import { enterWorth, type WorthCell } from '../model/holdingEdit';
import { enter, type CellEntry } from '../model/planEdit';
import { changeShares, fillIn, putPrices, wentBack, type FilledIn } from '../model/priced';
import { readPrices, wantedPrices, type AskedFor, type Prices } from '../model/prices';
import { shape, type Change } from '../model/shape';
import type { Share } from '../model/shares';
import { findShares, type FoundShare } from '../model/sharesTab';
import { awayIn } from '../model/resets';
import { madeFrom, spreadsheetOf, workbookCopy } from '../model/spreadsheet';
import { readFile, readStatement, type Kind, type Statement } from '../model/statements';
import { split, type Part } from '../model/split';
import { choose, diskName, newsIn, takeIn, type News } from '../model/work';
import { calcOf, compareTabs, sheetTime, type TabComparison } from '../model/tabCalc';
import { openWorkbook, type Workbook } from '../model/xlsx';
import { companiesFor, workbookOf } from '../model/forApp';
import { afterLooking, apartIn, isOnlyCompared, withLeads, type Apart, type Leads } from '../model/leads';
import { beyondReach, countNotes, listForWriter, newIn, notesFrom, noteTabs, putNotes, readNotes, settleNotes, type Notes } from '../model/notes';
import { askedIn } from '../model/googlePrices';
import { growIn } from '../model/priceTables';
import { followShares } from '../model/linkedShares';
import { changeInside, inside, lookAtWorkbook, takeWorkbook, workbookIn, titlesOf, type WorkbookCheck } from '../model/workbooks';
import { AkahuRows, akahuUnknown, type AkahuState } from './akahu';
import { noNewVersions, NewVersions, type VersionState } from './newVersions';
import { AppCopy, noAppCopy, withSettings, type AppCopyState, type AppState } from './appCopy';

export type SaveState =
  | { is: 'saved'; at: number | null }
  | { is: 'waiting' | 'saving' }
  | { is: 'failed'; why: string }
  /** Another PC saved the file in the meantime. Nothing is saved until you say which one to keep. */
  | { is: 'elsewhere' };

/** What loading a copy of the Google sheet turned up. */
export interface SheetCheck {
  file: string;
  added: number;
  changed: Merged['changed'];
  gone: number;
  clashes: Merged['clashes'];
  tabClashes: Merged['tabClashes'];
  doubles: Double[];
  comparison: Comparison;
  /** The formulas in the other tabs. */
  tabs: TabComparison;
  /** What is otherwise in Google, when the copy was only looked at, and the notes about companies that are only there. */
  apart?: Apart;
  notes?: Notes;
}

export interface Toast {
  id: number;
  text: string;
  /** Shows an Undo button. */
  undo?: boolean;
  bad?: boolean;
}

/** What a table needs to change something: the session itself, or something in between. */
export interface Keeper {
  get: () => { book: Book };
  plan: (how: (book: Book) => Book, label: string, toast?: string) => void;
  tell: (text: string, more?: { undo?: boolean; bad?: boolean }) => void;
}

export interface State {
  phase: 'starting' | 'first-use' | 'ready' | 'stuck';
  /** Why it is stuck, or why it is asking for the folder again. */
  why: string | null;
  settings: Settings | null;
  book: Book;
  /** New statement rows that were found and aren't added yet. */
  news: News | null;
  /** Statement files that couldn't be read. */
  trouble: string[];
  looking: boolean;
  /** What it is reading, while it can't do anything else. */
  busy: string | null;
  past: { label: string; book: Book }[];
  save: SaveState;
  /** The spreadsheet copy: its name, when it was last found to be up to date, and why it isn't when that failed. `more` are those of the other workbooks. */
  copy: { name: string; more: string[]; at: number | null; why: string | null };
  /** What couldn't be saved when the tool closed the last time, until you say what to do with it. */
  unsaved: { name: string; at: number; text: string; has: InShort } | null;
  /** The number of bank rows before and now, when the master file lost many of them. */
  shrunk: { was: number; now: number } | null;
  /** The spare backups: what is there, or why the last one wasn't made. */
  spare: { busy: boolean; kept: Kept | null; why: string | null };
  /** The locked copy for the app. */
  app: AppState;
  /** Everything in the files from your phones, also what the tool has dealt with, and why some of it can't be read. */
  phone: { entries: PhoneEntry[]; why: string | null };
  /** New notes about companies, by the file that they came in, and why some can't be read. */
  notes: { files: { name: string; notes: Notes }[]; why: string | null };
  check: SheetCheck | null;
  /** The copies that were only looked at since the tool opened, by the workbook that each is of. The sheet itself has ''. */
  looked: Record<string, FileInfo>;
  /** The same for the other workbooks, by their key. */
  checks: Record<string, WorkbookCheck>;
  /** Prices of shares and exchange rates, or why there are none. Both are empty until MarketMonitor saves some. */
  prices: Prices | null;
  noPrices: string | null;
  /** `at` is when everything was last up to date: the master file, the spreadsheet copy and the copy for the app. */
  sync: { busy: boolean; at: number | null };
  /** What Akahu has, when you use that. It isn't part of the master file. */
  akahu: AkahuState;
  /** This version of the tool, and newer ones. */
  versions: VersionState;
  toast: Toast | null;
}

/** Statement files older than this were dealt with long ago, so they aren't read. */
const LOOK_BACK = 400 * 86_400_000;
const SAVE_AFTER = 1000;
const STEPS_BACK = 50;
const COPY = 'Finance spreadsheet';
/** A place that is switched off may take half a minute to say so. The window doesn't wait for that. */
const SPARE_WAIT = 3000;
/** After this long without a spare backup, it is worth a warning. */
const SPARE_LATE = 7 * 86_400_000;

/** What of a name can be in that of a spreadsheet copy, on any computer. */
const inFileName = (name: string) => name.replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim() || 'Other';

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const count = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en-NZ')} ${n === 1 ? one : more}`;

/** "2 values for January 2027" */
const valuesOf = (cells: WorthCell[]) => `${count(cells.length, 'value')}${new Set(cells.map((c) => c.when)).size > 1 ? '' : ` for ${monthLabel(cells[0].when)}`}`;

const dayOf = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

/** Reads a copy of the sheet into the book and checks every total against it. */
function readSheet(book: Book, wb: Workbook, file: FileInfo, now: Date): { book: Book; check: SheetCheck } {
  const { book: next, asGoogle, copy, ...merged } = mergeGoogle(book, readGoogleCopy(wb, dayOf(now)), file.name, now.toISOString());
  // The first time every row is new, which is nothing to report.
  const added = book.rows.length ? merged.added : 0;
  // Google worked out what depends on the day when the copy was made.
  const tabs = compareTabs(asGoogle, wb, sheetTime(new Date(file.modified)));
  return { book: next, check: { file: file.name, ...merged, added, doubles: copy.doubles, comparison: compareWithGoogle(asGoogle, copy), tabs } };
}

/** Only looks at a copy of the sheet, and says what is different in it. */
function lookAtSheet(book: Book, wb: Workbook, file: FileInfo, now: Date): { book: Book; check: SheetCheck } {
  const { book: merged, check } = readSheet(book, wb, file, now);
  return { book: afterLooking(book, merged), check: { ...check, clashes: [], tabClashes: [], apart: apartIn(book, { ...check, book: merged }, noteTabs(book)), notes: notesFrom(book, merged) } };
}

export class Session {
  private state: State = {
    phase: 'starting', why: null, settings: null, book: emptyBook(), news: null, trouble: [], looking: false, busy: null,
    past: [], save: { is: 'saved', at: null }, copy: { name: `${COPY}.xlsx`, more: [], at: null, why: null },
    unsaved: null, shrunk: null, spare: { busy: false, kept: null, why: null }, app: { ...noAppCopy(), part: null, workbooks: [] }, phone: { entries: [], why: null }, notes: { files: [], why: null }, check: null, looked: {}, checks: {}, prices: null, noPrices: null, sync: { busy: false, at: null }, akahu: akahuUnknown(), versions: noNewVersions(), toast: null,
  };
  private listeners = new Set<() => void>();
  /** The stamp of the version of the file that this one came from. */
  private stamp = '';
  /** The stamp of the version that the spreadsheet copy was made from. */
  private copied = '';
  /** What the last spare backup was made from. */
  private sparedFrom = '';
  private sparing: Promise<void> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<void> = Promise.resolve();
  /** The settings that are being saved. */
  private keeping: Promise<void> = Promise.resolve();
  private notStatements = new Set<string>();
  private toasts = 0;
  private readonly appCopy: AppCopy;
  readonly newVersions: NewVersions;
  readonly akahu: AkahuRows;

  constructor(readonly computer: Computer, private readonly now: () => Date = () => new Date()) {
    this.appCopy = new AppCopy(computer, now, (app) => this.set({ app }));
    this.newVersions = new NewVersions(computer, now, (versions) => this.set({ versions }));
    this.akahu = new AkahuRows(computer, now, (akahu) => this.set({ akahu }));
    computer.beforeClose(() => this.close());
  }

  readonly get = () => this.state;
  /** The day on this PC's own calendar. */
  readonly today = () => dayOf(this.now());
  /** The day and time as a sheet has them. */
  readonly time = () => sheetTime(this.now());
  readonly clock = () => this.now();
  readonly subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  };

  private set({ app, ...part }: Partial<Omit<State, 'app'>> & { app?: AppCopyState }) {
    const next = { ...this.state, ...part };
    // The settings of the app are in the book, and so is much of what they name.
    this.state = app || part.book ? { ...next, app: withSettings(app ?? next.app, next.book, this.time()) } : next;
    for (const f of this.listeners) f();
  }

  tell(text: string, more: { undo?: boolean; bad?: boolean } = {}) {
    this.set({ toast: { id: ++this.toasts, text, ...more } });
  }

  dismiss(id: number) {
    if (this.state.toast?.id === id) this.set({ toast: null });
  }

  // ---- opening ----

  async start() {
    this.set({ phase: 'starting', why: null });
    void this.newVersions.start().then((text) => text && this.tell(text));
    void this.akahu.start();
    try {
      const settings = await this.computer.settings();
      if (!settings) return this.set({ phase: 'first-use' });
      this.set({ settings });
      if (!(await this.open(settings.folder))) this.set({ phase: 'first-use', why: `There is no master file in ${settings.folder} any more. If it was moved, choose its new folder.` });
    } catch (e) {
      this.set({ phase: 'stuck', why: messageOf(e) });
    }
  }

  /** Opens the folder's master file. False when it doesn't have one. `first` are the settings when they are new. */
  private async open(folder: string, first?: Settings): Promise<boolean> {
    const saved = await this.computer.readBook(folder);
    if (!saved) return false;
    const book = readBook(saved.text);
    this.stamp = saved.stamp;
    this.set({ phase: 'ready', why: null, settings: first ?? this.state.settings, book, past: [], news: null, save: { is: 'saved', at: null } });
    this.countRows(book.rows.length);
    await this.findUnsaved(folder, saved.text);
    await this.appCopy.open(folder);
    await this.look();
    await this.readPhones();
    await this.readNews();
    await this.price();
    // What the last one missed, if the place for it was off then.
    void this.keepSpare();
    return true;
  }

  /** Looks whether the master file lost many of its rows since this PC last saved it. */
  private countRows(now: number) {
    const was = this.state.settings?.rows ?? 0;
    this.set({ shrunk: hasShrunk(was, now) ? { was, now } : null });
  }

  /** What is there after all is no question any more. */
  private async findUnsaved(folder: string, saved: string) {
    for (;;) {
      const left = await this.computer.unsaved(folder).catch(() => null);
      let has: InShort | null = null;
      try {
        has = left && left.text !== saved ? inShort(readBook(left.text)) : null;
      } catch {
        // A version that can't be read is of no use to anybody.
      }
      if (!left || has) return this.set({ unsaved: left && has && { ...left, has } });
      const isGone = await this.computer.dropUnsaved(left.name).then(() => true, () => false);
      if (!isGone) return this.set({ unsaved: null });
    }
  }

  /** First use: opens the master file in this folder, or makes one from a copy of the Google sheet. */
  async begin(settings: Settings, sheet: FileInfo | null): Promise<void> {
    this.set({ busy: 'Opening…' });
    try {
      if (!(await this.open(settings.folder, settings))) {
        if (!sheet) throw new Error('Choose a copy of your Google sheet first.');
        this.set({ busy: `Reading ${sheet.name}…` });
        const wb = openWorkbook(await this.computer.read(sheet.path));
        const { book, check } = readSheet(emptyBook(), wb, sheet, this.now());
        this.stamp = await this.computer.writeBook(settings.folder, writeBook(book), '');
        await this.appCopy.open(settings.folder);
        await this.appCopy.look(wb, sheet);
        this.set({ phase: 'ready', why: null, settings, book, check, past: [], save: { is: 'saved', at: this.now().getTime() } });
        await this.look();
        await this.price();
      }
      await this.keepSettings((is) => is);
    } finally {
      this.set({ busy: null });
    }
  }

  async useFolders(statements: string[]) {
    await this.keepSettings((is) => ({ ...is, statements }));
    await this.look();
  }

  /**
   * Changes a setting and saves them all. One at a time, each from what the one before left: a spare backup can be
   * ready at any moment, and what it writes down would otherwise undo something that is being chosen.
   */
  private keepSettings(how: (is: Settings) => Settings): Promise<void> {
    const kept = this.keeping.then(async () => {
      const settings = how(this.state.settings!);
      await this.computer.saveSettings(settings);
      this.set({ settings });
    });
    this.keeping = kept.catch(() => undefined);
    return kept;
  }

  // ---- statements ----

  /** Looks in the statement folders for files that haven't been added. */
  async look() {
    if (!this.state.settings || this.state.looking) return;
    this.set({ looking: true });
    try {
      const trouble: string[] = [];
      const files = new Map<string, FileInfo>();
      for (const folder of this.state.settings.statements) {
        try {
          // One folder can be inside another, so a file may turn up twice.
          for (const f of await this.computer.statementFiles(folder)) files.set(f.path, f);
        } catch (e) {
          trouble.push(messageOf(e));
        }
      }
      const added = new Map(this.state.book.statements.map((s) => [diskName(s.file), Date.parse(s.added)]));
      const oldest = this.now().getTime() - LOOK_BACK;
      const statements: Statement[] = [];
      for (const f of files.values()) {
        const key = `${f.path}|${f.modified}`;
        // A file that was saved again after it was added may have more rows in it now.
        if (f.modified < oldest || (added.get(f.name) ?? -1) >= f.modified || this.notStatements.has(key)) continue;
        try {
          const found = readFile(f.name, await this.computer.read(f.path));
          if (found.length) statements.push(...found);
          else this.notStatements.add(key);
        } catch (e) {
          trouble.push(`${f.name}: ${messageOf(e)}`);
        }
      }
      this.set({ trouble });
      this.offer(statements);
    } finally {
      this.set({ looking: false });
    }
  }

  /** Shows what the files would add. When that is nothing, they are only remembered, for their balances. */
  private offer(statements: Statement[]): News | null {
    if (!statements.length) {
      this.set({ news: null });
      return null;
    }
    const news = newsIn(this.state.book, statements);
    if (news.fresh) this.set({ news });
    else {
      this.set({ news: null, book: takeIn(this.state.book, statements, this.now().toISOString()) });
      this.saveSoon();
    }
    return news;
  }

  /** Adds the new rows that were found, and fills in what the tool is sure of. */
  add() {
    const { news, book } = this.state;
    if (!news) return;
    const next = takeIn(book, news.statements, this.now().toISOString());
    this.set({ news: null });
    const left = waiting(next).length;
    this.change(next, `adding ${count(news.fresh, 'row')}`, `Added ${count(news.fresh, 'row')}. ${left ? `${count(left, 'row needs', 'rows need')} a category.` : 'They all have a category.'}`);
  }

  async addFile() {
    const file = await this.computer.chooseFile('Choose a bank statement', 'statement');
    if (!file) return;
    try {
      this.offerOne(readFile(file.name, await this.computer.read(file.path)), file.name);
    } catch (e) {
      this.tell(messageOf(e), { bad: true });
    }
  }

  addText(text: string) {
    const s = readStatement(text, `Pasted ${this.now().toISOString().slice(0, 16).replace('T', ' ')}`);
    this.offerOne(s ? [s] : [], 'The pasted text');
  }

  private offerOne(statements: Statement[], name: string) {
    if (!statements.length) return this.tell(`${name} isn’t a statement the tool knows. It needs the bank’s own column names in it.`, { bad: true });
    // Files that were found and not added yet stay on offer.
    const news = this.offer([...(this.state.news?.statements.filter((s) => !statements.some((x) => x.file === s.file)) ?? []), ...statements]);
    if (news && !news.fresh) this.tell('Every row in it is here already.');
  }

  // ---- categories ----

  choose(id: string, category: string) {
    const row = this.state.book.rows.find((r) => r.id === id);
    if (!row) return;
    const { book, also } = choose(this.state.book, id, category);
    this.change(book, `${row.who}: ${category || 'not counted'}`, also.length ? `Filled in ${count(also.length, 'more row')} like it.` : undefined);
  }

  /** Splits a payment over these categories. One part puts it back in one piece. */
  split(id: string, parts: Part[]) {
    const row = this.state.book.rows.find((r) => r.id === id);
    if (row) this.plan((b) => split(b, id, parts), parts.length > 1 ? `${row.who} in ${count(parts.length, 'part')}` : `${row.who} in one piece`);
  }

  // ---- the planning table ----

  /** Changes the plan in one step, which Undo takes back as one. Nothing happens when `how` gives the same book back. */
  plan(how: (book: Book) => Book, label: string, toast?: string) {
    const next = how(this.state.book);
    if (next !== this.state.book) this.change(next, label, toast);
  }

  /** Types these into the planning table or the breakdowns. Says why when it can't, and then nothing has changed. */
  enter(cells: CellEntry[], label: string, toast?: string): string | null {
    const { book } = this.state;
    const next = enter(book, cells);
    // Only a formula that looks at another column can come round to where it started.
    const some = cells.filter(({ entry }) => entry !== null && looksAround(entry));
    if (some.length && goesRound(next, some) && !goesRound(book, some)) return 'That would go round in a circle, because the figure would need itself.';
    this.plan(() => next, label, toast);
    return null;
  }

  /** Changes the categories and groups that the planning table has. */
  shape(changes: Change[], label: string, toast?: string) {
    this.plan((b) => shape(b, changes), label, toast);
  }

  // ---- what everything is worth ----

  /** Types these values, or what is expected of them, into the holdings table. */
  worth(cells: WorthCell[], label: string, toast?: string) {
    this.plan((b) => enterWorth(b, cells, this.today()), label, toast);
  }

  // ---- shares and prices ----

  /**
   * Asks MarketMonitor for the prices that are needed, reads the ones that it has, and fills in the values that are due.
   * `more` are shares that aren't saved yet.
   */
  async price(more: Share[] = []) {
    let prices: Prices | null = null;
    let noPrices: string | null = null;
    try {
      const [text, past] = await Promise.all([this.computer.prices(), this.computer.pastPrices()]);
      prices = text === null ? null : readPrices(text, past);
      if (text !== null && !prices) noPrices = 'The file with the prices can’t be read.';
      const { book } = this.state;
      const wanted = wantedPrices({ ...book, shares: [...(book.shares ?? []), ...more] }, prices, this.asked(book));
      if (wanted.symbols.length) await this.computer.wantPrices(wanted);
    } catch (e) {
      noPrices = messageOf(e);
    }
    this.set({ prices, noPrices });
    this.growAll();
    if (prices) this.fill(fillIn(this.state.book, prices, this.today()));
  }

  /** What the formulas of the other workbooks ask the price of. */
  private asked(book: Book): AskedFor {
    const all = book.workbooks.map(({ key, tabs }) => askedIn(tabs, calcOf(inside(book, key)!, this.time())));
    const since: AskedFor['since'] = {};
    for (const [what, day] of all.flatMap((a) => Object.entries(a.since))) if (!(since[what] <= day)) since[what] = day;
    return { symbols: all.flatMap((a) => a.symbols), codes: all.flatMap((a) => a.codes), since };
  }

  /** Tables with prices get their newest lines. In Google they grow by themselves too, so that is no step to go back to. */
  private growAll() {
    const { book, prices, save } = this.state;
    if (save.is === 'elsewhere') return;
    const next = book.workbooks.reduce((b, { key }) => growIn(b, key, prices, this.time()), book);
    if (next === book) return;
    this.set({ book: next });
    this.saveSoon();
  }

  private fill({ book, before, filled }: FilledIn) {
    // While another PC's version waits for a choice, this one stays as it is.
    if (book === this.state.book || this.state.save.is === 'elsewhere') return;
    if (filled.length) {
      this.set({ book: before });
      return this.change(book, 'filling in prices', `Filled in ${valuesOf(filled)} from share prices and exchange rates.`);
    }
    // The day isn't over yet, so its prices changed a little. That is no step to go back to.
    this.set({ book });
    this.saveSoon();
  }

  /** Puts what the prices say in this cell, whatever is in it. */
  usePrices(month: string, key: string, label: string) {
    const { prices } = this.state;
    if (prices) this.plan((b) => putPrices(b, prices, [{ month, key }], this.today()).book, label);
  }

  shares(shares: Share[]) {
    const { book, filled } = changeShares(this.state.book, shares, this.state.prices, this.today());
    this.plan(() => book, 'changing your shares', `Saved your shares${filled.length ? `, and filled in ${valuesOf(filled)}` : ''}.`);
    void this.price();
  }

  /**
   * The shares in a copy of a sheet that has a line for each of them. Null when you didn't choose one, or it couldn't be
   * read. `isKept` means that the tool has all of that workbook now, and goes by it.
   */
  async sharesFrom(): Promise<{ file: string; found: FoundShare[]; isKept: boolean; isLooked: boolean } | null> {
    try {
      const file = await this.computer.chooseFile('Choose a copy of the sheet with your shares', 'spreadsheet');
      if (!file) return null;
      const wb = openWorkbook(await this.computer.read(file.path));
      const isKept = await this.takeOther(wb, file);
      return { file: file.name, found: findShares(wb), isKept, isLooked: Object.values(this.state.looked).includes(file) };
    } catch (e) {
      this.tell(messageOf(e), { bad: true });
      return null;
    }
  }

  // ---- the other workbooks ----

  /** Takes in a copy of another workbook that the app reads. False when it isn't one of those. */
  private async takeOther(wb: Workbook, file: FileInfo, anyway = false): Promise<boolean> {
    const key = workbookOf(this.state.app.part, wb);
    if (key === undefined) return false;
    if (!anyway && isOnlyCompared(this.state.book) && workbookIn(this.state.book, key)) {
      const { book, check } = lookAtWorkbook(this.state.book, key, wb, file);
      this.change(book, `looking at ${file.name}`);
      this.set({ checks: { ...this.state.checks, [key]: check }, looked: { ...this.state.looked, [key]: file } });
      return true;
    }
    const { book, check } = takeWorkbook(this.state.book, key, wb, file);
    await this.appCopy.look(wb, file, key);
    this.change(this.follow(book), `loading ${file.name}`);
    const { [key]: _, ...looked } = this.state.looked;
    this.set({ checks: { ...this.state.checks, [key]: check }, looked });
    await this.price();
    return true;
  }

  /** What Holdings has of your shares goes by the workbook that has a line for each of them. */
  private follow(book: Book): Book {
    return followShares(book, this.state.prices, this.today(), this.time());
  }

  /** Works on the tabs of one of the other workbooks as if they were all that there is. */
  inside(key: string): Keeper {
    return {
      get: () => ({ book: inside(this.state.book, key)! }),
      plan: (how, label, toast) => {
        const before = JSON.stringify(this.asked(this.state.book));
        this.plan((b) => {
          const next = changeInside(b, key, how);
          return next === b ? b : this.follow(growIn(next, key, this.state.prices, this.time()));
        }, label, toast);
        if (JSON.stringify(this.asked(this.state.book)) !== before) void this.price();
      },
      tell: (text, more) => this.tell(text, more),
    };
  }

  // ---- the Google sheet ----

  /**
   * Loads a fresh copy of the finance sheet, or of another workbook that the app reads. While the tool leads, it is only
   * looked at, and nothing here is replaced. `anyway` is for somebody who asked for Google's version after that.
   */
  async loadSheet(file: FileInfo, anyway = false) {
    this.set({ busy: `Reading ${file.name}…` });
    try {
      const wb = openWorkbook(await this.computer.read(file.path));
      if (await this.takeOther(wb, file, anyway)) return;
      if (!anyway && isOnlyCompared(this.state.book)) {
        const { book, check } = lookAtSheet(this.state.book, wb, file, this.now());
        this.change(book, `looking at ${file.name}`);
        return this.set({ check, looked: { ...this.state.looked, '': file } });
      }
      const { book, check } = readSheet(this.state.book, wb, file, this.now());
      await this.appCopy.look(wb, file);
      this.change(book, `loading ${file.name}`);
      const { '': _, ...looked } = this.state.looked;
      this.set({ check, looked });
      await this.price();
    } catch (e) {
      this.tell(messageOf(e), { bad: true });
    } finally {
      this.set({ busy: null });
    }
  }

  /** Says who has the last word from now on: the tool or Google. No figure changes by it. */
  lead(to: Leads) {
    const said = { tool: 'The tool leads now. A copy of Google is only compared with it.', google: 'Google leads now. A fresh copy of it replaces what is here.', alone: 'The tool is on its own now. Nothing asks for Google any more.' };
    this.plan((b) => withLeads(b, to), 'choosing who leads', said[to]);
  }

  /** Puts text on the clipboard. False when that didn't work. */
  async copyText(text: string): Promise<boolean> {
    try {
      await this.computer.copy(text);
      return true;
    } catch (e) {
      this.tell(`That couldn’t be copied: ${messageOf(e)}`, { bad: true });
      return false;
    }
  }

  /** Puts the rows that aren't in the sheet yet on the clipboard. */
  async copyRows(kind: Kind, startRow: number): Promise<boolean> {
    const p = copyForGoogle(this.state.book, kind, startRow);
    return p?.rows ? this.copyText(p.text) : false;
  }

  pasted(kind: Kind, startRow: number) {
    this.change(markPasted(this.state.book, kind, startRow), 'marking rows as pasted');
  }

  // ---- changing, going back and saving ----

  private change(book: Book, label: string, toast?: string) {
    const { book: was, past, toast: said } = this.state;
    // The Undo button of an earlier message would now take back this change, not the one it tells about.
    this.set({ book, past: [...past.slice(1 - STEPS_BACK), { label, book: was }], toast: said?.undo ? null : said });
    if (toast) this.tell(toast, { undo: true });
    this.saveSoon();
  }

  async undo() {
    const last = this.state.past[this.state.past.length - 1];
    if (!last) return;
    this.set({ book: wentBack(last.book, this.state.book), past: this.state.past.slice(0, -1), news: null });
    this.tell(`Undid ${last.label}.`);
    this.saveSoon();
    // Taking back "add rows" makes those files new again, and so it is with notes.
    await this.look();
    if (this.state.phase === 'ready') await this.readNews();
  }

  private saveSoon() {
    clearTimeout(this.timer);
    this.set({ save: { is: 'waiting' } });
    this.timer = setTimeout(() => void this.save(), SAVE_AFTER);
  }

  /** Saves now. `anyway` replaces a version that something else saved in the meantime. */
  save(anyway = false): Promise<void> {
    clearTimeout(this.timer);
    this.queue = this.queue.then(async () => {
      const { settings, book } = this.state;
      if (!settings) return;
      this.set({ save: { is: 'saving' } });
      try {
        this.stamp = await this.computer.writeBook(settings.folder, writeBook(book), anyway ? null : this.stamp);
        this.set({ save: this.state.book === book ? { is: 'saved', at: this.now().getTime() } : { is: 'waiting' } });
      } catch (e) {
        this.set({ save: e instanceof ChangedElsewhere ? { is: 'elsewhere' } : { is: 'failed', why: messageOf(e) } });
      }
    });
    return this.queue;
  }

  /**
   * Before the window closes. What isn't saved is kept on this PC first, because the window doesn't wait for a folder that
   * is off, and nobody is there any more to choose between two versions.
   */
  private async close() {
    const { phase, save, settings, book } = this.state;
    if (phase !== 'ready' || save.is === 'saved') return this.finish();
    const text = writeBook(book);
    const kept = await this.computer.keepUnsaved(settings!.folder, text).catch(() => null);
    await this.finish();
    if (this.state.save.is !== 'saved') {
      if (!kept) await this.computer.setAside(settings!.folder, text).catch(() => undefined);
    } else if (kept) await this.computer.dropUnsaved(kept).catch(() => undefined);
  }

  /** Saves what isn't saved yet, and brings the spreadsheet copy and the spare backup up to date. */
  async finish() {
    await this.queue;
    if (this.state.save.is === 'waiting' || this.state.save.is === 'failed') await this.save();
    const { phase, save, settings, book, shrunk } = this.state;
    // A master file that lost its rows mustn't take the place of what is still good in the copies.
    if (shrunk) return;
    if (phase === 'ready' && save.is === 'saved' && settings!.rows !== book.rows.length) await this.keepSettings((is) => ({ ...is, rows: book.rows.length })).catch(() => undefined);
    if (this.copied !== this.stamp) await this.makeCopy();
    await this.makeAppCopy();
    await this.listCompanies();
    await Promise.race([this.keepSpare(), new Promise((done) => setTimeout(done, SPARE_WAIT))]);
    if (this.state.phase === 'ready' && this.state.save.is === 'saved' && !this.notSynced().length) this.set({ sync: { ...this.state.sync, at: this.now().getTime() } });
  }

  /** Everything that also happens when you leave the tool and come back to it, now. */
  async sync() {
    if (this.state.phase !== 'ready' || this.state.sync.busy) return;
    this.set({ sync: { ...this.state.sync, busy: true } });
    try {
      await this.queue;
      // What isn't saved yet would keep a version from another PC from being noticed.
      if (this.state.save.is === 'waiting' || this.state.save.is === 'failed') await this.save();
      await this.refresh();
      // Somebody may have moved or changed the spreadsheet copy in the meantime.
      this.copied = '';
      await this.finish();
      const { spare } = this.state;
      const why = [...this.notSynced(), ...(spare.why ? [spare.why] : [])];
      if (why.length) this.tell(`Not everything is synced. ${why.join(' ')}`, { bad: true });
    } finally {
      this.set({ sync: { ...this.state.sync, busy: false } });
    }
  }

  /**
   * Why something isn't up to date. What is wrong with the master file has a message of its own above every screen, and a
   * spare backup may well be late, because the place for it isn't always on.
   */
  notSynced = (): string[] => {
    const { copy, app, phone, notes, trouble, noPrices, shrunk } = this.state;
    return [shrunk && 'Your master file has far fewer rows than before, so the copies of it wait for you.', copy.why, app.why, phone.why, notes.why, ...trouble, noPrices].filter((why) => why !== null);
  };

  /** Fetches the newest version of the tool, saves everything, and lets the installer take over. */
  async update() {
    await this.newVersions.install(async () => {
      await this.finish();
      const { phase, save } = this.state;
      if (phase === 'ready' && save.is !== 'saved') throw new Error('Your last change isn’t saved, so nothing was installed.');
    });
  }

  // ---- earlier versions ----

  /** Every earlier version that there is, newest first, and why some of them can't be seen. */
  async backups(): Promise<{ all: Backup[]; why: string | null }> {
    let why: string | null = null;
    const list = (spare: boolean) =>
      this.computer.backups(spare).catch((e: unknown) => {
        why = messageOf(e);
        return [];
      });
    const [beside, spare] = await Promise.all([list(false), this.state.settings?.spare ? list(true) : []]);
    return { all: backupsIn(beside, spare), why };
  }

  readBackup = async (b: Backup): Promise<Book> => readBook(await this.computer.readBackup(b.name, b.isSpare));

  /** Goes back to an earlier version. The one that is there now goes into the backups folder, whatever state it is in. */
  async goBack(b: Backup): Promise<boolean> {
    const { phase, settings } = this.state;
    const label = `going back to ${backupLabel(b).replace(/^[SE]/, (c) => c.toLowerCase())}`;
    try {
      const book = await this.readBackup(b);
      if (phase !== 'ready') {
        await this.computer.writeBook(settings!.folder, writeBook(book), null);
        await this.open(settings!.folder);
        this.tell(`Opened the version of ${backupLabel(b).replace(/^(Start|End) of /, '')}.`);
        return true;
      }
      return await this.swap(book, label, 'You have the earlier version again.');
    } catch (e) {
      this.tell(messageOf(e), { bad: true });
      return false;
    }
  }

  /** Puts another version in the place of this one, which Undo takes back. The one before is kept as a backup too. */
  private async swap(book: Book, label: string, toast: string): Promise<boolean> {
    await this.queue;
    if (this.state.save.is !== 'saved') await this.computer.setAside(this.state.settings!.folder, writeBook(this.state.book));
    this.change(book, label, toast);
    this.set({ news: null, shrunk: null });
    await this.save(true);
    await this.look();
    return this.state.save.is === 'saved';
  }

  /** The master file is right as it is, with fewer rows. */
  async acceptRows() {
    this.set({ shrunk: null });
    await this.keepSettings((is) => ({ ...is, rows: this.state.book.rows.length }));
    await this.finish();
  }

  /** Goes on with what couldn't be saved when the tool closed. */
  async useUnsaved() {
    const { unsaved } = this.state;
    if (!unsaved) return;
    try {
      if (await this.swap(readBook(unsaved.text), 'opening your unsaved changes', 'Your last changes are back, and saved.')) await this.dropUnsaved(unsaved.name);
    } catch (e) {
      this.tell(messageOf(e), { bad: true });
    }
  }

  /** Goes on without it. It stays in the backups folder. */
  async leaveUnsaved() {
    const { unsaved, settings } = this.state;
    if (!unsaved) return;
    try {
      await this.computer.setAside(settings!.folder, unsaved.text);
      await this.dropUnsaved(unsaved.name);
    } catch (e) {
      this.tell(messageOf(e), { bad: true });
    }
  }

  private async dropUnsaved(name: string) {
    await this.computer.dropUnsaved(name);
    await this.findUnsaved(this.state.settings!.folder, writeBook(this.state.book));
  }

  // ---- the spare backup ----

  /** Asks for the folder that the spare backups go in, and makes the first one. */
  async chooseSpare() {
    const settings = this.state.settings!;
    const spare = await this.computer.chooseFolder('Choose a folder for your spare backups', settings.spare ?? undefined);
    if (spare) await this.useSpare(spare);
  }

  /** Null stops making them. The ones that are there stay. */
  async useSpare(spare: string | null) {
    await this.keepSettings((is) => ({ ...is, spare, spared: null }));
    this.set({ spare: { busy: !!spare, kept: null, why: null } });
    // One that is still being made goes to the folder before this one.
    await this.sparing;
    await this.keepSpare(true);
  }

  /** Makes the spare backup, unless it was already made from what there is now. One at a time. */
  keepSpare(anyway = false): Promise<void> {
    this.sparing ??= this.makeSpare(anyway).finally(() => (this.sparing = undefined));
    return this.sparing;
  }

  private async makeSpare(anyway: boolean) {
    const { phase, settings, save, shrunk } = this.state;
    if (shrunk && !anyway) return;
    const from = `${this.stamp} ${this.copied}`;
    if (phase !== 'ready' || !settings?.spare || save.is !== 'saved' || (from === this.sparedFrom && !anyway)) return;
    this.set({ spare: { ...this.state.spare, busy: true } });
    // While it is busy, another folder can be chosen.
    const isStill = () => this.state.settings?.spare === settings.spare;
    try {
      const kept = await this.computer.keepSpare();
      if (!isStill()) return;
      this.sparedFrom = from;
      const spared = this.now().getTime();
      this.set({ spare: { busy: false, kept, why: null } });
      await this.keepSettings((is) => (is.spare === settings.spare ? { ...is, spared } : is));
    } catch (e) {
      if (isStill()) this.set({ spare: { ...this.state.spare, busy: false, why: messageOf(e) } });
    }
  }

  /** Whether there hasn't been a spare backup for a week, although there should be. */
  isSpareLate = () => {
    const { settings, spare } = this.state;
    return !!settings?.spare && !!spare.why && this.now().getTime() - (settings.spared ?? 0) > SPARE_LATE;
  };

  // ---- the copy for the app ----

  private async makeAppCopy() {
    const { phase, settings, save, book, prices, app } = this.state;
    if (phase === 'ready' && save.is === 'saved') await this.appCopy.make(settings?.app, book, app.part, this.stamp, prices);
  }

  /** Asks for the app's folder. The key stays the same, so that the app can still open the next one. */
  async chooseAppFolder() {
    const { app } = this.state.settings!;
    const folder = await this.computer.chooseFolder('Choose the folder that your app has in Dropbox', app?.folder ?? (await this.computer.dropbox()) ?? undefined);
    if (folder) await this.useApp({ folder, key: app?.key ?? newKey() });
  }

  /** Null stops making it. The one that is there stays. */
  async useApp(app: Settings['app']) {
    await this.keepSettings((is) => ({ ...is, app }));
    this.appCopy.forget();
    await this.makeAppCopy();
    await this.readPhones();
  }

  /** Makes it again, whatever is there. */
  async renewAppCopy() {
    this.appCopy.forget();
    await this.finish();
  }

  /** Loads another workbook that the app reads. */
  async loadForApp() {
    const file = await this.computer.chooseFile('Choose a copy of a workbook that the app reads', 'spreadsheet');
    if (!file) return;
    try {
      const wb = openWorkbook(await this.computer.read(file.path));
      if (wb.names.includes(CONFIG_TAB)) return await this.loadSheet(file);
      if (!(await this.takeOther(wb, file))) return this.tell(`The app reads nothing in ${file.name}.`, { bad: true });
      if (Object.values(this.state.looked).includes(file)) return this.tell(`Compared ${file.name}, and changed nothing. The Google screen says what is different.`);
      await this.finish();
      this.tell(`${file.name} is in the tool now, with all of its tabs.`);
    } catch (e) {
      this.tell(messageOf(e), { bad: true });
    }
  }

  // ---- what you typed on a phone ----

  /** Reads the files that your phones put next to the copy for the app. What is in them waits for you, on This month. */
  private async readPhones() {
    const app = this.state.settings?.app;
    if (!app) return this.set({ phone: { entries: [], why: null } });
    try {
      const [files, key] = await Promise.all([this.computer.phoneFiles(), openKey(app.key)]);
      let why: string | null = null;
      const entries: PhoneEntry[] = [];
      for (const bytes of files) {
        try {
          entries.push(...readEntries(await unlock(new Uint8Array(bytes), key)));
        } catch (e) {
          // One from before you took another key is of no use any more.
          if (!(e instanceof WrongKey)) why = `What you typed on one of your phones can’t be read: ${messageOf(e)}`;
        }
      }
      this.set({ phone: { entries, why } });
    } catch (e) {
      this.set({ phone: { ...this.state.phone, why: messageOf(e) } });
    }
  }

  // ---- notes about companies ----

  /** Reads the files with new notes. They go in when you say so. */
  private async readNews() {
    const { settings, book } = this.state;
    try {
      const done = new Set(book.notesFrom);
      let why: string | null = null;
      const files = (await this.computer.noteFiles(settings!.folder)).filter((f) => !done.has(f.name)).flatMap(({ name, text }) => {
        try {
          return [{ name, notes: readNotes(text) }];
        } catch (e) {
          why = `${name} can’t be read: ${messageOf(e)}`;
          return [];
        }
      });
      // What is here already isn't news.
      const fresh = files.map((f) => ({ ...f, notes: newIn(this.state.book, noteTabs(this.state.book), f.notes) })).filter((f) => countNotes(f.notes));
      this.set({ notes: { files: fresh, why } });
    } catch (e) {
      this.set({ notes: { files: [], why: `The new notes about companies can’t be read: ${messageOf(e)}` } });
    }
  }

  /** Puts notes in, or leaves them out, and remembers which files that was. */
  takeNotes(notes: Notes | null, files: string[] = []) {
    try {
      const fresh = notes && newIn(this.state.book, noteTabs(this.state.book), notes);
      const n = fresh ? countNotes(fresh) : 0;
      const next = (b: Book) => (files.length ? settleNotes(fresh ? putNotes(b, fresh) : b, files) : fresh ? putNotes(b, fresh) : b);
      const [far] = beyondReach(next(this.state.book));
      this.set({ notes: { ...this.state.notes, files: this.state.notes.files.filter((f) => !files.includes(f.name)) } });
      if (notes && !files.length && this.state.check) this.set({ check: { ...this.state.check, notes: { notes: [], figures: [] } } });
      this.plan(next, n ? 'putting in notes about companies' : 'leaving out notes about companies', !n ? 'Left the notes out.' : `Put in ${count(n, 'note')}.${far ? ` The app only reads ${far.tab} down to row ${far.to}. Change that in the app’s settings to see them all.` : ''}`);
    } catch (e) {
      this.tell(messageOf(e), { bad: true });
    }
  }

  /** What the last list for the writer was made from. */
  private listed = '';
  private async listCompanies() {
    const { phase, settings, save, book, app } = this.state;
    if (phase !== 'ready' || save.is !== 'saved' || !app.part || this.listed === this.stamp || !noteTabs(book).every((name) => book.tabs.some((t) => t.name === name))) return;
    try {
      await this.computer.writeCompanies(settings!.folder, listForWriter(book, companiesFor(book, app.part, this.now())));
      this.listed = this.stamp;
    } catch (e) {
      this.set({ notes: { ...this.state.notes, why: messageOf(e) } });
    }
  }

  // ---- the spreadsheet copy ----

  /**
   * Makes the spreadsheet copy, unless the one that is there was made from this version of the master file. A copy
   * that was changed in another program is somebody's work, so it stays as it is and the next one gets another name.
   */
  private makeCopy(): Promise<void> {
    this.queue = this.queue.then(async () => {
      const { phase, save, book, prices } = this.state;
      const from = this.stamp;
      if (phase !== 'ready' || save.is !== 'saved') return;
      const names: string[] = [];
      const now = this.now().toISOString();
      const make = async (what: string, copy: () => Uint8Array) => {
        for (let n = 1; ; n++) {
          const name = `${what}${n > 1 ? ` ${n}` : ''}.xlsx`;
          const there = await this.computer.readSpreadsheet(name);
          const its = there && madeFrom(there);
          if ((there && its === null) || names.includes(name)) continue;
          names.push(name);
          if (its !== from) await this.computer.writeSpreadsheet(name, copy());
          return;
        }
      };
      try {
        await make(COPY, () => spreadsheetOf(book, from, now, prices, awayIn(book, this.state.app.part)));
        for (const [key, title] of titlesOf(book.workbooks)) await make(`${COPY} (${inFileName(title)})`, () => workbookCopy(book, key, from, now, prices));
        this.copied = from;
        this.set({ copy: { name: names[0], more: names.slice(1), at: this.now().getTime(), why: null } });
      } catch (e) {
        this.set({ copy: { ...this.state.copy, why: messageOf(e) } });
      }
    });
    return this.queue;
  }

  /** Saves a spreadsheet of its own next to the master file. One by that name that was changed in another program stays as it is. */
  async saveOwn(what: string, bytes: Uint8Array): Promise<string | null> {
    try {
      for (let n = 1; ; n++) {
        const name = `${what}${n > 1 ? ` ${n}` : ''}.xlsx`;
        const there = await this.computer.readSpreadsheet(name);
        if (there && madeFrom(there) === null) continue;
        await this.computer.writeSpreadsheet(name, bytes);
        return name;
      }
    } catch (e) {
      this.tell(messageOf(e), { bad: true });
      return null;
    }
  }

  /** Looks at the spreadsheet copy again, whatever was there before. */
  async checkCopy() {
    this.copied = '';
    await this.finish();
  }

  /** Opens the version that is in the folder now. Changes here that couldn't be saved go to the backups folder. */
  async takeTheirs() {
    clearTimeout(this.timer);
    const { settings, save, book } = this.state;
    try {
      if (save.is !== 'saved') await this.computer.setAside(settings!.folder, writeBook(book));
      await this.open(settings!.folder);
    } catch (e) {
      this.tell(messageOf(e), { bad: true });
    }
  }

  /** When you come back to the window: opens a version that another PC saved, and looks for new statement files. */
  async refresh() {
    const { phase, settings, save } = this.state;
    void this.newVersions.lookIfDue();
    void this.akahu.getIfDue();
    if (phase !== 'ready' || !settings) return;
    if (save.is === 'saved') {
      const stamp = await this.computer.stamp(settings.folder).catch(() => null);
      if (stamp && stamp !== this.stamp && this.state.save.is === 'saved') {
        await this.takeTheirs();
        this.tell('Opened the newest version of your master file.');
        return;
      }
    }
    if (!this.state.news) await this.look();
    await this.readPhones();
    await this.readNews();
    await this.price();
    if (this.state.spare.why) void this.keepSpare();
  }
}
