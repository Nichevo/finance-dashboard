/** What the tool needs from the computer it runs on. The Windows app and the browser demo each have their own version. */
import type { BackupFile } from '../model/backups';
import type { Wanted } from '../model/prices';

export interface FileInfo {
  path: string;
  name: string;
  /** When it was last changed, in milliseconds. */
  modified: number;
}

export interface Settings {
  /** The folder the master file is in. */
  folder: string;
  /** The folders where statement downloads are kept. */
  statements: string[];
  /** Where the spare backups go, and when the last one was made, in milliseconds. */
  spare?: string | null;
  spared?: number | null;
  /** Where the copy for the app goes, and the key that locks it. The key is never in that folder. */
  app?: { folder: string; key: string } | null;
  /** How many bank rows the master file had when this PC last saved it, to notice one that lost them. */
  rows?: number | null;
}

/** A version of the master file that couldn't be saved when the tool closed. */
export interface Unsaved {
  name: string;
  /** When it was kept, in milliseconds. */
  at: number;
  text: string;
}

/** The spare backups there are. */
export interface Kept {
  /** The day of the newest one. */
  day: string;
  days: number;
}

export interface FoundFolder {
  path: string;
  /** How many files look like statements, and when the newest was saved. */
  files: number;
  newest: number;
}

export interface SavedBook {
  text: string;
  /** Different whenever the file is, so the tool never saves over a change it hasn't seen. */
  stamp: string;
}

/** A version of the tool that was published. */
export interface NewVersion {
  version: string;
  /** What is new in it, in a line. */
  what: string;
  /** When it was published, with its date and time in UTC. */
  at: string;
  bytes: number;
}

/** Which version this is, and what is known about newer ones. Times are in milliseconds. */
export interface Versions {
  now: string;
  /** The version that ran before this one, and when this one first ran. */
  before: string | null;
  since: number;
  /** The versions after this one, newest first. */
  ready: NewVersion[];
  /** What the last update brought, newest first. */
  got: NewVersion[];
  /** When GitHub last said which versions there are. */
  checked: number | null;
  /** Whether the tool looks for them by itself. */
  auto: boolean;
  /** Whether there is a key for GitHub. The key itself is never on a screen. */
  key: boolean;
  /** Whether a new version can be installed from here. */
  can: boolean;
}

/** The master file was changed by something else after the tool opened it. */
export class ChangedElsewhere extends Error {}

export interface Computer {
  settings(): Promise<Settings | null>;
  saveSettings(s: Settings): Promise<void>;
  /** The Dropbox folder, if Dropbox is set up here. */
  dropbox(): Promise<string | null>;
  /** Folders inside this one, or itself, with files that look like statements. */
  findStatements(under: string): Promise<FoundFolder[]>;
  /** The files in this folder that could be statements, oldest first. */
  statementFiles(folder: string): Promise<FileInfo[]>;
  /** Spreadsheets in the Downloads folder, and where one was last chosen, newest first. */
  downloads(): Promise<FileInfo[]>;
  read(path: string): Promise<Uint8Array>;
  /** These ask the person. Null means they closed the window without choosing. */
  chooseFolder(title: string, start?: string): Promise<string | null>;
  chooseFile(title: string, kind: 'statement' | 'spreadsheet'): Promise<FileInfo | null>;
  /** The master file, or null when the folder doesn't have one. */
  readBook(folder: string): Promise<SavedBook | null>;
  /** Its stamp alone, to see whether something else changed it. */
  stamp(folder: string): Promise<string | null>;
  /**
   * Saves the master file and returns its new stamp. `was` is the stamp of the version this one replaces: ''
   * when there was no file, or null to replace whatever is there. If it doesn't fit, this throws ChangedElsewhere.
   */
  writeBook(folder: string, text: string, was: string | null): Promise<string>;
  /** Keeps a version that was given up, in the backups folder. */
  setAside(folder: string, text: string): Promise<void>;
  /** The earlier versions of the master file: next to it, or among the spare backups. */
  backups(spare: boolean): Promise<BackupFile[]>;
  readBackup(name: string, spare: boolean): Promise<string>;
  /** Keeps what can't be saved in that folder on this PC itself, and says under which name. */
  keepUnsaved(folder: string, text: string): Promise<string>;
  /** The newest version of that folder's master file that was kept like that. */
  unsaved(folder: string): Promise<Unsaved | null>;
  dropUnsaved(name: string): Promise<void>;
  /** Puts the master file and the spreadsheet copy in the folder for spare backups. It can take long to say that it isn't there. */
  keepSpare(): Promise<Kept>;
  /** A spreadsheet copy that is next to the master file, or null when there is none with this name. */
  readSpreadsheet(name: string): Promise<Uint8Array | null>;
  writeSpreadsheet(name: string, bytes: Uint8Array): Promise<void>;
  /** The app's own folder in Dropbox, when there is one and the app keeps something there. */
  appFolder(): Promise<string | null>;
  /** What the app reads in the workbooks, which is kept next to the master file. */
  readAppPart(folder: string): Promise<string | null>;
  writeAppPart(folder: string, text: string): Promise<void>;
  /** Puts the locked copy for the app in its folder. Anything that isn't locked is refused. */
  writeLocked(bytes: Uint8Array): Promise<void>;
  /** What was typed on phones: a locked file from each of them, in the same folder. */
  phoneFiles(): Promise<Uint8Array[]>;
  /** The files with new notes about companies, in their folder next to the master file. */
  noteFiles(folder: string): Promise<{ name: string; text: string }[]>;
  /** Puts the list for whoever writes those notes in that folder. */
  writeCompanies(folder: string, text: string): Promise<void>;
  /** The file with prices that MarketMonitor keeps on this PC, or null when there is none. */
  prices(): Promise<string | null>;
  /** The file with the prices of earlier years, for the symbols that were asked for with a day. */
  pastPrices(): Promise<string | null>;
  /** Tells MarketMonitor which prices are needed: their symbols, how far back, and nothing else. */
  wantPrices(wanted: Wanted): Promise<void>;
  versions(): Promise<Versions>;
  /** Asks GitHub which versions there are. This and fetching one are the only things that the tool itself does online. */
  lookForVersions(): Promise<Versions>;
  /** Keeps a key for GitHub, once that has taken it. An empty one takes the key away. */
  setVersionKey(key: string): Promise<Versions>;
  setAutoVersions(on: boolean): Promise<Versions>;
  /** Fetches the newest version and checks that it is the file that was published. `told` hears how far it is, from 0 to 1. */
  fetchVersion(told: (share: number) => void): Promise<void>;
  /** Closes the tool, and installs what was fetched. The tool opens again by itself. */
  installVersion(): Promise<void>;
  /**
   * Asks the program that gets bank rows from Akahu for something, and gives its answer as JSON. Null when it was never used
   * here. What it needs goes along as JSON too: the two tokens, or what you chose.
   */
  akahu(command: 'state' | 'keys' | 'choose' | 'get' | 'forget', input?: string): Promise<string | null>;
  /** Opens a page in the browser: where a key is made at GitHub, where the versions are, or your page at Akahu. */
  openPage(which: 'key' | 'versions' | 'akahu'): Promise<void>;
  copy(text: string): Promise<void>;
  /** Runs this before the window closes. */
  beforeClose(finish: () => Promise<void>): void;
}
