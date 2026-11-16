/**
 * Offline copy of the last sheet read, kept in this device's IndexedDB so the
 * app opens without a connection. Settings → "Clear offline data" removes it.
 * Nothing here is ever sent anywhere.
 */
import type { SheetData } from './data/load';

const DB = 'dashboard-offline';
const STORE = 'sheet';
const KEY = 'latest';

declare const __BUILD_ID__: string;
/** The app build that saved a copy; a copy from another build was read with older rules. */
const BUILD = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export interface Cached {
  /** Which sheet this copy came from, so switching sheets never shows stale data. */
  sheetId: string;
  /** App build that saved it (missing on copies saved before this was added). */
  build?: string;
  data: SheetData;
}

export async function readCache(sheetId: string): Promise<SheetData | null> {
  try {
    const c = await run<Cached | undefined>('readonly', (s) => s.get(KEY));
    return c && c.sheetId === sheetId && c.build === BUILD ? c.data : null;
  } catch {
    return null;
  }
}

export async function writeCache(sheetId: string, data: SheetData): Promise<void> {
  try {
    await run('readwrite', (s) => s.put({ sheetId, build: BUILD, data } satisfies Cached, KEY));
  } catch {
    /* storage full or blocked: the app still works online */
  }
}

export async function clearCache(): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete(KEY));
  } catch {
    /* nothing stored */
  }
  try {
    indexedDB.deleteDatabase(DB);
  } catch {
    /* ignore */
  }
}
