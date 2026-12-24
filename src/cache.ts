/**
 * Offline copy of the last sheet read, kept in this device's IndexedDB so the
 * app opens without a connection. Settings → "Clear offline data" removes it.
 * Nothing here is ever sent anywhere.
 */
import { parseConfig } from './config/appConfig';
import type { SheetData } from './data/load';

const DB = 'dashboard-offline';
const STORE = 'sheet';
const KEY = 'latest';
/** The Finance Tool's copy has a place of its own, so that switching to it and back needs no sign-in. */
export const TOOL_COPY = 'finance-tool';
const keyOf = (sheetId: string) => (sheetId === TOOL_COPY ? TOOL_COPY : KEY);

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

export interface Copy {
  data: SheetData;
  /** Saved by an earlier version of the app: shown, and read again at the next quiet chance. */
  olderVersion: boolean;
}

/**
 * Picks up a saved copy. A copy from an earlier app version is kept: its
 * settings tab is parsed again with the current rules, so updating the app
 * never throws the copy away (and so never forces a Google sign-in). Only very
 * old copies saved without the raw settings tab are dropped.
 */
export function reviveCopy(c: Cached | undefined, sheetId: string, build: string = BUILD): Copy | null {
  if (!c || c.sheetId !== sheetId) return null;
  if (c.build === build) return { data: c.data, olderVersion: false };
  if (!c.data.configGrid) return null;
  return { data: { ...c.data, config: parseConfig(c.data.configGrid) }, olderVersion: true };
}

export async function readCache(sheetId: string): Promise<Copy | null> {
  try {
    return reviveCopy(await run<Cached | undefined>('readonly', (s) => s.get(keyOf(sheetId))), sheetId);
  } catch {
    return null;
  }
}

export async function writeCache(sheetId: string, data: SheetData): Promise<void> {
  try {
    await run('readwrite', (s) => s.put({ sheetId, build: BUILD, data } satisfies Cached, keyOf(sheetId)));
  } catch {
    /* storage full or blocked: the app still works online */
  }
}

export async function clearCache(): Promise<void> {
  try {
    await run('readwrite', (s) => s.clear());
  } catch {
    /* nothing stored */
  }
  try {
    indexedDB.deleteDatabase(DB);
  } catch {
    /* ignore */
  }
}
