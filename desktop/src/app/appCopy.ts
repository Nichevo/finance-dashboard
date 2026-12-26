/**
 * The copy for the finance app on your phone. It keeps what the app reads in the workbooks, and puts a locked file with
 * that and the tool's own figures in the app's folder in Dropbox.
 */
import { lock, openKey } from '../../../src/data/locked';
import type { Computer, FileInfo, Settings } from '../files/computer';
import type { Book } from '../model/book';
import { partNow } from '../model/appSettings';
import { copyForApp, readForApp, workbooksOf, type AppPart, type AppWorkbook } from '../model/forApp';
import { localDay, type Prices } from '../model/prices';
import type { Workbook } from '../model/xlsx';

export interface AppCopyState {
  /** What the app read in the last copies of its workbooks, with the settings that were in them. */
  read: AppPart | null;
  busy: boolean;
  /** When it was last made, or found to be up to date, and why it isn't when that failed. */
  at: number | null;
  why: string | null;
}

export const noAppCopy = (): AppCopyState => ({ read: null, busy: false, at: null, why: null });

/** The same, with the settings that are in the tool now. */
export interface AppState extends AppCopyState {
  /** The workbooks that the app reads. None until a copy of the Google sheet was loaded that says which. */
  workbooks: AppWorkbook[];
  /** What the app reads in them. */
  part: AppPart | null;
}

const listed = new WeakMap<AppPart, AppWorkbook[]>();
/** What the app reads goes by the book, so this comes after every change in it. */
export function withSettings(copy: AppCopyState, book: Book, now: number): AppState {
  const part = copy.read && partNow(book, copy.read, now);
  if (part && !listed.has(part)) listed.set(part, workbooksOf(part));
  return { ...copy, part, workbooks: part ? listed.get(part)! : [] };
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class AppCopy {
  private state = noAppCopy();
  /** Where the master file is. */
  private folder = '';
  /** What the file that is there now was made from. */
  private madeFrom = '';
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly computer: Computer,
    private readonly now: () => Date,
    private readonly show: (state: AppCopyState) => void,
  ) {}

  private set(some: Partial<AppCopyState>) {
    this.state = { ...this.state, ...some };
    this.show(this.state);
  }

  /** Reads what was kept next to the master file. */
  async open(folder: string) {
    this.folder = folder;
    this.madeFrom = '';
    try {
      const text = await this.computer.readAppPart(folder);
      this.set({ read: text === null ? null : (JSON.parse(text) as AppPart) });
    } catch (e) {
      this.set({ read: null, why: `What the app reads couldn’t be opened: ${messageOf(e)}` });
    }
  }

  /** Takes what the app needs out of a workbook that was loaded for the tool, which goes on when this part doesn't work. `key` is which one it is. */
  async look(wb: Workbook, file: FileInfo, key?: string) {
    try {
      const read = await readForApp(this.state.read, wb, { file: file.name, at: new Date(file.modified).toISOString() }, key);
      if (!read) return;
      this.set({ read });
      await this.computer.writeAppPart(this.folder, JSON.stringify(read));
    } catch (e) {
      this.set({ why: `What the app reads in ${file.name} couldn’t be kept: ${messageOf(e)}` });
    }
  }

  /** Makes the locked copy, unless the one that is there was made from the same. `stamp` tells versions of the book apart, and `part` is what the app reads in this one. */
  make(to: Settings['app'], book: Book, part: AppPart | null, stamp: string, prices: Prices | null = null): Promise<void> {
    this.queue = this.queue.then(async () => {
      if (!to || !part) return;
      // Prices change all the time. Those of another day are worth another file, when a workbook goes by them.
      const from = [stamp, part.sheet.signature, to.folder, to.key, book.workbooks.length && prices ? localDay(prices.saved) : ''].join('\n');
      if (from === this.madeFrom) return;
      this.set({ busy: true });
      try {
        const copy = copyForApp(book, part, this.now().toISOString(), prices);
        await this.computer.writeLocked(await lock(JSON.stringify(copy), await openKey(to.key)));
        this.madeFrom = from;
        this.set({ busy: false, at: this.now().getTime(), why: null });
      } catch (e) {
        this.set({ busy: false, why: messageOf(e) });
      }
    });
    return this.queue;
  }

  /** The next one is made again, whatever is there. */
  forget() {
    this.madeFrom = '';
    this.set({ at: null, why: null });
  }
}
