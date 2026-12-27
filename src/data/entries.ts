/**
 * What you type on a phone for the Finance Tool on your PC. Each device has one locked file of its own in the app's
 * Dropbox folder, with everything that the tool hasn't dealt with yet, so that two of them never write the same file.
 * The tool shows them and waits for a yes. Its next copy says which ones are dealt with, and then the device forgets them.
 * Both ends use this file.
 */

/** Something for a month ahead in the plan, what one of your holdings is worth, or a line of text. */
export type EntryKind = 'plan' | 'worth' | 'note';

export interface PhoneEntry {
  id: string;
  /** When it was typed, as ISO time. */
  at: string;
  is: EntryKind;
  /** The month that it is for, such as "2027-02". Not for a note. */
  month?: string;
  /** What the tool knows the column or the holding by, and what it was called then. */
  key?: string;
  name?: string;
  /** The amount, the way it was typed: "250", or a sum such as "849/usd" for what something is worth. */
  amount?: string;
  /** For the plan: on top of what is planned, or in place of it. */
  how?: 'more' | 'instead';
  /** What it is about, for yourself. */
  note?: string;
}

/** What can be typed on a phone. It comes with the tool's copy. */
export interface CanEnter {
  /** The months ahead in the plan. */
  months: string[];
  plan: { key: string; name: string; under: string }[];
  /** `last` is the newest value, the way that it was typed, and `month` the month that it is for. */
  worth: { key: string; name: string; last: string; month: string }[];
  /** The entries that the tool has dealt with. */
  done: string[];
}

const FIRST = 'From a phone ';
/** What the file of a device is called. The tool looks for all of them. */
export const entriesName = (device: string) => `${FIRST}${device}.locked`;

export const writeEntries = (entries: PhoneEntry[]) => JSON.stringify({ app: 'Finance app', version: 1, entries });

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const isText = (v: unknown, most: number): v is string => typeof v === 'string' && v.length <= most;

/** Only what is whole. Anything else in the file isn't an entry. */
function whole(v: unknown): v is PhoneEntry {
  const e = v as PhoneEntry | null;
  if (!e || typeof e !== 'object' || !isText(e.id, 60) || !e.id || !isText(e.at, 40) || (e.note !== undefined && !isText(e.note, 500))) return false;
  if (e.is === 'note') return !!e.note;
  return (e.is === 'plan' || e.is === 'worth') && isText(e.month, 7) && MONTH.test(e.month) && isText(e.key, 200) && isText(e.name, 200) && isText(e.amount, 60);
}

export function readEntries(text: string): PhoneEntry[] {
  const file = JSON.parse(text) as { app?: string; version?: number; entries?: unknown[] };
  if (file.app !== 'Finance app' || !Array.isArray(file.entries)) throw new Error('This isn’t from the finance app.');
  if (file.version !== 1) throw new Error('This is from a newer finance app than the tool knows. Update the tool.');
  return file.entries.filter(whole);
}

/** Whether this could be an amount. The tool reads it again, because it knows the exchange rates. */
export function looksLikeAmount(text: string, is: EntryKind): boolean {
  const t = text.replace(/[\s,$]/g, '');
  return is === 'worth' ? /^[-+(]?[\d.]+([-+*/][(]?([\d.]+|[a-z]{3})[)]?)*$/i.test(t) && /\d/.test(t) : /^-?(\d+\.?\d*|\.\d+)$/.test(t);
}
