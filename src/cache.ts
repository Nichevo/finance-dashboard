/**
 * Offline copy of the last sheet read, kept in this device's IndexedDB so the
 * app opens without a connection. Settings → "Clear offline data" removes it.
 * Nothing here is ever sent anywhere.
 */
import type { SheetData } from './data/load';

const DB = 'dashboard-offline';
const STORE = 'sheet';
const KEY = 'latest';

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
  data: SheetData;
}

export async function readCache(sheetId: string): Promise<SheetData | null> {
  try {
    const c = await run<Cached | undefined>('readonly', (s) => s.get(KEY));
    return c && c.sheetId === sheetId ? c.data : null;
  } catch {
    return null;
  }
}

export async function writeCache(sheetId: string, data: SheetData): Promise<void> {
  try {
    await run('readwrite', (s) => s.put({ sheetId, data } satisfies Cached, KEY));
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
