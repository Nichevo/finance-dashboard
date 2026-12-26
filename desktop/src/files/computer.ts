/** What the tool needs from the computer it runs on. The Windows app and the browser demo each have their own version. */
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
  /** The file with prices that MarketMonitor keeps on this PC, or null when there is none. */
  prices(): Promise<string | null>;
  /** The file with the prices of earlier years, for the symbols that were asked for with a day. */
  pastPrices(): Promise<string | null>;
  /** Tells MarketMonitor which prices are needed: their symbols, how far back, and nothing else. */
  wantPrices(wanted: Wanted): Promise<void>;
  copy(text: string): Promise<void>;
  /** Runs this before the window closes. */
  beforeClose(finish: () => Promise<void>): void;
}
