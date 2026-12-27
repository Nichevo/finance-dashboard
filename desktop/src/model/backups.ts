/** Earlier versions of the master file: what the names of the files say, and how to tell one version from another. */
import type { Book } from './book';
import { dateLabel } from './dates';

export interface BackupFile {
  name: string;
  bytes: number;
}

export interface Backup extends BackupFile {
  /** Whether it is among the spare backups, in another place. */
  isSpare: boolean;
  /** Its day, and the time when it has one. */
  day: string;
  time: string | null;
  /** The start or the end of a day, a version that another one took the place of, or one that was given up. */
  kind: 'start' | 'end' | 'replaced' | 'not used';
}

const NAME = /^Finance master (\d{4}-\d{2}-\d{2})(?: (\d{2})\.(\d{2})\.(\d{2}) (replaced|not used))?\.json$/;

/** When it is from, to put them in order. */
const at = (b: Backup) => `${b.day} ${b.kind === 'start' ? '00:00:00' : b.kind === 'end' ? '24:00:00' : b.time}`;

/** The versions in these two places, newest first. Files with another name are left out. */
export function backupsIn(beside: BackupFile[], spare: BackupFile[]): Backup[] {
  const read = (files: BackupFile[], isSpare: boolean) =>
    files.flatMap((f): Backup[] => {
      const m = NAME.exec(f.name);
      if (!m) return [];
      const [, day, h, min, s, how] = m;
      return [{ ...f, isSpare, day, time: h ? `${h}:${min}:${s}` : null, kind: how ? (how as Backup['kind']) : isSpare ? 'end' : 'start' }];
    });
  return [...read(beside, false), ...read(spare, true)].sort((a, b) => (at(a) < at(b) ? 1 : at(a) > at(b) ? -1 : 0));
}

/** "Start of 28 December 2026" */
export function backupLabel(b: Backup): string {
  const day = dateLabel(b.day);
  if (b.kind === 'start') return `Start of ${day}`;
  if (b.kind === 'end') return `End of ${day}`;
  return `${day}, ${b.time!.slice(0, 5)}`;
}

/** What a version has in it, enough to know one from another. */
export interface InShort {
  rows: number;
  /** The day of its newest bank row. */
  newest: string | null;
  /** Rows that still need a category. */
  left: number;
}

export function inShort(book: Book): InShort {
  let newest: string | null = null;
  let left = 0;
  for (const r of book.rows) {
    if (newest === null || r.date > newest) newest = r.date;
    if (r.category === undefined) left++;
  }
  return { rows: book.rows.length, newest, left };
}

/** With this few rows it is somebody's first day, and then anything can happen. */
const FEW = 50;

/** Whether a file has so many bank rows less than before that something must have gone wrong with it. */
export const hasShrunk = (was: number, now: number) => was >= FEW && now < was * 0.9;
