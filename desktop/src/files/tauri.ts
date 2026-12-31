/** The real computer: every call goes to a command in `src-tauri/src/main.rs`. */
import { Channel, invoke, type InvokeArgs } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ChangedElsewhere, type Computer } from './computer';

/** What a command answers when the master file isn't the one that was opened. */
const CHANGED = 'changed-elsewhere';

/** Commands fail with plain text. Screens expect an Error. */
async function call<T>(command: string, args?: InvokeArgs, headers?: Record<string, string>): Promise<T> {
  try {
    return await invoke<T>(command, args, headers && { headers });
  } catch (e) {
    throw e === CHANGED ? new ChangedElsewhere(String(e)) : new Error(String(e));
  }
}

/** The window is a web page underneath. Reloading it, or its own right-click menu, makes no sense here. */
function lessLikeAPage() {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r')) e.preventDefault();
  });
  window.addEventListener('contextmenu', (e) => {
    const inBox = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    if (!inBox && !window.getSelection()?.toString()) e.preventDefault();
  });
}

export function tauriComputer(): Computer {
  lessLikeAPage();
  return {
    settings: () => call('settings'),
    saveSettings: (settings) => call('save_settings', { settings }),
    dropbox: () => call('dropbox'),
    findStatements: (under) => call('find_statements', { under }),
    statementFiles: (folder) => call('statement_files', { folder }),
    downloads: () => call('downloads'),
    read: async (path) => new Uint8Array(await call<ArrayBuffer>('read_file', { path })),
    chooseFolder: (title, start) => call('choose_folder', { title, start }),
    chooseFile: (title, kind) => call('choose_file', { title, kind }),
    readBook: (folder) => call('read_book', { folder }),
    stamp: (folder) => call('book_stamp', { folder }),
    writeBook: (folder, text, was) => call('write_book', { folder, text, was }),
    setAside: (folder, text) => call('set_aside', { folder, text }),
    backups: (spare) => call('backups', { spare }),
    readBackup: (name, spare) => call('read_backup', { name, spare }),
    keepUnsaved: (folder, text) => call('keep_unsaved', { folder, text }),
    unsaved: (folder) => call('unsaved_left', { folder }),
    dropUnsaved: (name) => call('drop_unsaved', { name }),
    keepSpare: () => call('keep_spare'),
    readSpreadsheet: async (name) => {
      const bytes = new Uint8Array(await call<ArrayBuffer>('read_spreadsheet', { name }));
      return bytes.length ? bytes : null;
    },
    writeSpreadsheet: (name, bytes) => call('write_spreadsheet', bytes, { name }),
    appFolder: () => call('app_folder'),
    readAppPart: (folder) => call('read_app_part', { folder }),
    writeAppPart: (folder, text) => call('write_app_part', { folder, text }),
    writeLocked: (bytes) => call('write_locked', bytes),
    noteFiles: (folder) => call('note_files', { folder }),
    writeCompanies: (folder, text) => call('write_companies', { folder, text }),
    phoneFiles: async () => (await call<number[][]>('phone_files')).map((bytes) => new Uint8Array(bytes)),
    prices: () => call('read_prices'),
    pastPrices: () => call('read_past_prices'),
    wantPrices: (wanted) => call('want_prices', { wanted }),
    versions: () => call('updates'),
    lookForVersions: () => call('look_for_updates'),
    setVersionKey: (key) => call('set_update_key', { key }),
    setAutoVersions: (on) => call('set_auto_updates', { on }),
    fetchVersion: (hears) => {
      const told = new Channel<number>();
      told.onmessage = hears;
      return call('fetch_update', { told });
    },
    installVersion: () => call('install_update'),
    akahu: (command, input) => call('akahu', { command, input }),
    openPage: (which) => call('open_page', { which }),
    copy: (text) => navigator.clipboard.writeText(text),
    beforeClose: (finish) => {
      const win = getCurrentWindow();
      void win.onCloseRequested(async (e) => {
        e.preventDefault();
        // Whatever happens, the window has to close in the end.
        await Promise.race([finish(), new Promise((done) => setTimeout(done, 10_000))]);
        await win.destroy();
      });
    },
  };
}
