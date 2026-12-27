/**
 * What was typed on this device for the Finance Tool: kept here until the tool has dealt with it, and sent as one locked
 * file. Without a connection it waits here, and goes when there is one.
 */
import { entriesName, writeEntries, type PhoneEntry } from '../data/entries';
import { lock } from '../data/locked';
import { isConnected, writeFile } from './dropbox';
import { readKey } from './toolKey';

const KEY = 'dashboard.entries.v1';

export interface Typed {
  /** Tells the files of your devices apart. It says nothing about them. */
  device: string;
  entries: PhoneEntry[];
  /** Whether the file in Dropbox has exactly these. */
  isSent: boolean;
}

export const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');

export function readTyped(): Typed {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Typed | null;
    if (t?.device && Array.isArray(t.entries)) return t;
  } catch {
    /* start again */
  }
  return { device: newId(), entries: [], isSent: true };
}

function keep(t: Typed): Typed {
  // It has to be on the device before anything says that it is saved.
  localStorage.setItem(KEY, JSON.stringify(t));
  return t;
}

export const addTyped = (e: Omit<PhoneEntry, 'id' | 'at'>, now = new Date()): Typed => {
  const t = readTyped();
  return keep({ ...t, entries: [...t.entries, { ...e, id: newId(), at: now.toISOString() }], isSent: false });
};

export const dropTyped = (id: string): Typed => {
  const t = readTyped();
  return keep({ ...t, entries: t.entries.filter((e) => e.id !== id), isSent: false });
};

/** Takes away what the tool has dealt with. */
export function forgetDone(done: string[]): Typed {
  const t = readTyped();
  const left = t.entries.filter((e) => !done.includes(e.id));
  return left.length === t.entries.length ? t : keep({ ...t, entries: left, isSent: false });
}

export function clearTyped(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
}

let sending: Promise<void> = Promise.resolve();

/** Sends what isn't sent yet, one file at a time. Fails when that doesn't work, and then everything is still here. */
export function sendTyped(): Promise<void> {
  const next = sending.catch(() => undefined).then(async () => {
    const t = readTyped();
    if (t.isSent) return;
    const key = await readKey();
    if (!isConnected() || !key) throw new Error('This device isn’t connected to Dropbox, or has no key of your Finance Tool.');
    await writeFile(entriesName(t.device), await lock(writeEntries(t.entries), key));
    // Something else can have been typed in the meantime.
    const now = readTyped();
    if (JSON.stringify(now.entries) === JSON.stringify(t.entries)) keep({ ...now, isSent: true });
  });
  sending = next;
  return next;
}
