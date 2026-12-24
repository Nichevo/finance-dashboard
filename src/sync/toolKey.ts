/**
 * The key that opens the Finance Tool's copy, kept in this device's IndexedDB. The browser can use it but never shows
 * it again, so it can't be read back from this device.
 */
import type { OpenKey } from '../data/locked';

const DB = 'dashboard-key';
const STORE = 'key';

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const done = <R>(req: IDBRequest<R>) =>
    new Promise<R>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const opening = indexedDB.open(DB, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
  const db = await done(opening);
  try {
    return await done(fn(db.transaction(STORE, mode).objectStore(STORE)));
  } finally {
    db.close();
  }
}

export const readKey = async (): Promise<OpenKey | null> => (await run<OpenKey | undefined>('readonly', (s) => s.get('tool')).catch(() => undefined)) ?? null;
export const saveKey = (key: OpenKey) => run('readwrite', (s) => s.put(key, 'tool'));
export const forgetKey = () => run('readwrite', (s) => s.delete('tool')).catch(() => undefined);
