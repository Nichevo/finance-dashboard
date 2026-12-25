/**
 * The copy for the finance app on your phone. It keeps what the app reads in the workbooks, and puts a locked file with
 * that and the tool's own figures in the app's folder in Dropbox.
 */
import { lock, openKey } from '../../../src/data/locked';
import type { Computer, FileInfo, Settings } from '../files/computer';
import type { Book } from '../model/book';
import { copyForApp, readForApp, workbooksOf, type AppPart, type AppWorkbook } from '../model/forApp';
import { localDay, type Prices } from '../model/prices';
import type { Workbook } from '../model/xlsx';

export interface AppCopyState {
  /** The workbooks that the app reads. None until a copy of the Google sheet was loaded that says which. */
  workbooks: AppWorkbook[];
  /** What the app reads in them. */
  part: AppPart | null;
  busy: boolean;
  /** When it was last made, or found to be up to date, and why it isn't when that failed. */
  at: number | null;
  why: string | null;
}

export const noAppCopy = (): AppCopyState => ({ workbooks: [], part: null, busy: false, at: null, why: null });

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

  private use(part: AppPart | null) {
    this.set({ part, workbooks: part ? workbooksOf(part) : [] });
  }

  /** Reads what was kept next to the master file. */
  async open(folder: string) {
    this.folder = folder;
    this.madeFrom = '';
    try {
      const text = await this.computer.readAppPart(folder);
      this.use(text === null ? null : (JSON.parse(text) as AppPart));
    } catch (e) {
      this.use(null);
      this.set({ why: `What the app reads couldn’t be opened: ${messageOf(e)}` });
    }
  }

  /** Takes what the app needs out of this workbook. False when the app reads nothing in it. */
  async take(wb: Workbook, file: FileInfo): Promise<boolean> {
    const part = await readForApp(this.state.part, wb, { file: file.name, at: new Date(file.modified).toISOString() });
    if (!part) return false;
    this.use(part);
    await this.computer.writeAppPart(this.folder, JSON.stringify(part));
    return true;
  }

  /** The same for a workbook that was loaded for something else, which goes on when this part doesn't work. */
  async look(wb: Workbook, file: FileInfo) {
    try {
      await this.take(wb, file);
    } catch (e) {
      this.set({ why: `What the app reads in ${file.name} couldn’t be kept: ${messageOf(e)}` });
    }
  }

  /** Makes the locked copy, unless the one that is there was made from the same. `stamp` tells versions of the book apart. */
  make(to: Settings['app'], book: Book, stamp: string, prices: Prices | null = null): Promise<void> {
    this.queue = this.queue.then(async () => {
      const { part } = this.state;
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
