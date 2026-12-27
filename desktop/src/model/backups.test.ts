import { describe, expect, it } from 'vitest';
import { fakeRows } from '../sample/world';
import { backupLabel, backupsIn, hasShrunk, inShort } from './backups';
import { emptyBook, makeTxn } from './book';

const file = (name: string) => ({ name, bytes: 10 });

describe('earlier versions of the master file', () => {
  it('come newest first, with what their names say', () => {
    const all = backupsIn(
      [file('Finance master 2026-12-27.json'), file('Finance master 2026-12-28.json'), file('Finance master 2026-12-27 09.05.07 replaced.json'), file('Finance master 2026-12-27 20.00.00 not used.json'), file('Finance master mine.json')],
      [file('Finance master 2026-12-27.json')],
    );
    expect(all.map((b) => [backupLabel(b), b.kind, b.isSpare])).toEqual([
      ['Start of 28 December 2026', 'start', false],
      ['End of 27 December 2026', 'end', true],
      ['27 December 2026, 20:00', 'not used', false],
      ['27 December 2026, 09:05', 'replaced', false],
      ['Start of 27 December 2026', 'start', false],
    ]);
  });

  it('are known by their rows', () => {
    expect(inShort(emptyBook())).toEqual({ rows: 0, newest: null, left: 0 });
    const rows = fakeRows().slice(0, 5).map((r, i) => ({ ...makeTxn(r.kind, r.raw), category: i ? 'Food' : undefined }));
    expect(inShort({ ...emptyBook(), rows })).toEqual({ rows: 5, newest: rows.map((r) => r.date).sort().at(-1), left: 1 });
  });

  it('notices a file that lost much of what it had, but not a few rows', () => {
    expect(hasShrunk(1000, 0)).toBe(true);
    expect(hasShrunk(1000, 899)).toBe(true);
    expect(hasShrunk(1000, 900)).toBe(false);
    expect(hasShrunk(1000, 1200)).toBe(false);
    expect(hasShrunk(20, 0)).toBe(false);
  });
});
