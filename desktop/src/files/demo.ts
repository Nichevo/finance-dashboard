/** A pretend computer for the browser demo and the tests: made-up files, kept in memory only. */
import { akahuProgram, fakeAkahu } from '../sample/akahu';
import { appSheet } from '../sample/app';
import { statementFolder } from '../sample/files';
import { investmentsCopy } from '../sample/investments';
import type { Wanted } from '../model/prices';
import { fakePast, fakePrices, sharesCopy } from '../sample/shares';
import { fakeRows } from '../sample/world';
import { ChangedElsewhere, type Computer, type FileInfo, type Kept, type NewVersion, type SavedBook, type Settings, type Unsaved, type Versions } from './computer';

const ROOT = 'C:\\Dropbox\\Money';
const STATEMENTS = `${ROOT}\\Statements`;
const SPARE = '\\\\NAS\\Backups\\Money';
const APP = 'C:\\Dropbox\\Apps\\Finance app';
const MINUTE = 60_000;

export interface DemoComputer extends Computer {
  /** Everything copied to the clipboard, newest last. */
  copied: string[];
  saved: SavedBook | null;
  /** Versions that were given up. */
  aside: string[];
  /** The backups next to the master file, by name. */
  backupFiles: Map<string, string>;
  /** What couldn't be saved when the window closed, newest last. */
  notSaved: Unsaved[];
  /** Closes the window. */
  close: () => Promise<void>;
  /** The spare backups, by day. Null while the place for them is off. */
  spare: Map<string, string> | null;
  /** The spreadsheet copies, by name. */
  spreadsheets: Map<string, Uint8Array>;
  /** What is kept of what the app reads, and the locked copy that the app gets. */
  appPart: string | null;
  locked: Uint8Array | null;
  /** The locked files that phones put next to it. */
  phones: Uint8Array[];
  /** New notes about companies, and the list for whoever writes them. */
  notes: { name: string; text: string }[];
  companies: string | null;
  /** What is published, newest first, which key opens it, and whether something was installed. */
  published: NewVersion[];
  versionKey: string;
  installed: boolean;
  /** What prices were asked for. */
  wanted: Wanted;
}

const today = () => new Date().toISOString().slice(0, 10);

interface Options {
  copyToClipboard?: (text: string) => Promise<void>;
  /** Whether something answers when it asks for prices. */
  hasPrices?: boolean;
}

export function demoComputer(options: Options = {}): DemoComputer {
  const from = '2025-01';
  const rows = fakeRows(from);
  const started = Date.now();
  const statements = statementFolder(rows).map((f, i, all) => ({ ...f, path: `${STATEMENTS}\\${f.name}`, modified: started - (all.length - i) * 60 * MINUTE }));
  const sheet = { ...appSheet(rows, { from }), path: 'C:\\Downloads\\Sample finances.xlsx', modified: started - 2 * MINUTE };
  const shares = { ...sharesCopy(), path: 'C:\\Downloads\\Sample investments.xlsx', modified: started - 90 * MINUTE };
  const investments = { ...investmentsCopy(), path: 'C:\\Downloads\\Investments - sample.xlsx', modified: started - 60 * MINUTE };
  const info = ({ path, name, modified }: FileInfo): FileInfo => ({ path, name, modified });
  let settings: Settings | null = null;
  let versions: Versions = { now: '1.4.0', before: '1.3.2', since: started - 6 * 24 * 60 * MINUTE, ready: [], got: [], checked: null, auto: true, key: false, can: true };
  const askGitHub = (hasKey: boolean) => {
    if (!hasKey) throw new Error('The key is missing. GitHub only shows the versions to someone who has one.');
    const i = me.published.findIndex((v) => v.version === versions.now);
    versions = { ...versions, key: true, checked: Date.now(), ready: me.published.slice(0, i), got: me.published.slice(i, i + 1) };
    return versions;
  };
  const me: DemoComputer = {
    copied: [],
    saved: null,
    aside: [],
    backupFiles: new Map(),
    notSaved: [],
    close: async () => {},
    spare: new Map(),
    spreadsheets: new Map(),
    appPart: null,
    locked: null,
    phones: [],
    notes: [],
    companies: null,
    wanted: { symbols: [], since: {} },
    published: ['A made-up graph of widgets', 'Widgets sort by size', 'Widgets in two colours'].map((what, i) => ({ version: `1.${i ? 4 : 5}.${i === 1 ? 1 : 0}`, what, at: new Date(started - (i * 3 + 1) * 24 * 60 * MINUTE).toISOString(), bytes: 5_000_000 })),
    versionKey: 'github_pat_EXAMPLE',
    installed: false,
    settings: async () => settings,
    saveSettings: async (s) => {
      settings = s;
    },
    dropbox: async () => 'C:\\Dropbox',
    findStatements: async () => [{ path: STATEMENTS, files: statements.length, newest: statements[statements.length - 1].modified }],
    statementFiles: async (folder) => (folder === STATEMENTS ? statements.map(info) : []),
    downloads: async () => [info(sheet), info(investments), info(shares)],
    read: async (path) => {
      const f = [...statements, sheet, shares, investments].find((x) => x.path === path);
      if (!f) throw new Error(`${path} isn’t there any more.`);
      return f.bytes;
    },
    chooseFolder: async (title) => (/spare/.test(title) ? SPARE : /app/.test(title) ? APP : ROOT),
    chooseFile: async (title, kind) => info(kind === 'statement' ? statements[statements.length - 1] : /shares/.test(title) ? shares : /app|workbook/.test(title) ? investments : sheet),
    readBook: async () => me.saved,
    stamp: async () => me.saved?.stamp ?? null,
    writeBook: async (_folder, text, was) => {
      if (was !== null && (me.saved?.stamp ?? '') !== was) throw new ChangedElsewhere();
      if (me.saved) {
        const day = was === null ? `${today()} 12.00.00 replaced` : today();
        if (was === null || !me.backupFiles.has(`Finance master ${day}.json`)) me.backupFiles.set(`Finance master ${day}.json`, me.saved.text);
      }
      me.saved = { text, stamp: String(Number(me.saved?.stamp ?? 0) + 1) };
      return me.saved.stamp;
    },
    setAside: async (_folder, text) => {
      me.aside.push(text);
    },
    backups: async (spare) => {
      if (!spare) return [...me.backupFiles].map(([name, text]) => ({ name, bytes: text.length }));
      if (!me.spare) throw new Error(`The folder ${SPARE} isn’t there right now.`);
      return [...me.spare].map(([day, text]) => ({ name: `Finance master ${day}.json`, bytes: text.length }));
    },
    readBackup: async (name, spare) => {
      const text = spare ? me.spare?.get(name.slice(15, 25)) : me.backupFiles.get(name);
      if (text === undefined) throw new Error(`${name} isn’t there any more.`);
      return text;
    },
    keepUnsaved: async (_folder, text) => {
      const name = `Unsaved ${me.notSaved.length + 1}.json`;
      me.notSaved.push({ name, at: Date.now(), text });
      return name;
    },
    unsaved: async () => me.notSaved[me.notSaved.length - 1] ?? null,
    dropUnsaved: async (name) => {
      me.notSaved = me.notSaved.filter((u) => u.name !== name);
    },
    keepSpare: async (): Promise<Kept> => {
      if (!me.spare) throw new Error(`The folder ${SPARE} isn’t there right now.`);
      me.spare.set(today(), me.saved!.text);
      return { day: today(), days: me.spare.size };
    },
    readSpreadsheet: async (name) => me.spreadsheets.get(name) ?? null,
    writeSpreadsheet: async (name, bytes) => {
      me.spreadsheets.set(name, bytes);
    },
    appFolder: async () => APP,
    readAppPart: async () => me.appPart,
    writeAppPart: async (_folder, text) => {
      me.appPart = text;
    },
    writeLocked: async (bytes) => {
      me.locked = bytes;
    },
    noteFiles: async () => me.notes,
    writeCompanies: async (_folder, text) => {
      me.companies = text;
    },
    phoneFiles: async () => me.phones,
    prices: async () => (options.hasPrices && me.wanted.symbols.length ? fakePrices(me.wanted.symbols, new Date()) : null),
    pastPrices: async () => (options.hasPrices && Object.keys(me.wanted.since).length ? fakePast(me.wanted.since, new Date()) : null),
    wantPrices: async (wanted) => {
      me.wanted = wanted;
    },
    versions: async () => versions,
    lookForVersions: async () => askGitHub(versions.key),
    setVersionKey: async (key) => {
      if (!key) return (versions = { ...versions, key: false });
      if (key !== me.versionKey) throw new Error('The key isn’t right, or it has run out. Make another one.');
      return askGitHub(true);
    },
    setAutoVersions: async (auto) => (versions = { ...versions, auto }),
    fetchVersion: async (told) => told(1),
    installVersion: async () => {
      me.installed = true;
    },
    akahu: akahuProgram(fakeAkahu(rows)),
    openPage: async () => {},
    copy: async (text) => {
      me.copied.push(text);
      await options.copyToClipboard?.(text);
    },
    beforeClose: (finish) => {
      me.close = finish;
    },
  };
  return me;
}
