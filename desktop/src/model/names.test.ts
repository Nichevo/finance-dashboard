import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import type { PlanColumn } from './book';
import { readEntry, writeEntry } from './entry';
import type { Holding } from './holdings';
import { namesOf } from './names';

const detail = { year: 'sum', digits: 0 } as const;
const holding = (key: string, name: string) => ({ key, name, is: 'investment' }) as Holding;
const plan: PlanColumn[] = [
  { key: 'power', name: 'Power', income: false },
  { key: 'gas', name: 'Gas', income: false },
  { key: '# notes', name: 'Notes', income: false, holds: 'words' },
  { key: '# price', name: 'Price', income: false, holds: 'typed', under: 'power', detail },
  { key: '# price 2', name: ' price ', income: false, holds: 'typed', under: 'gas', detail },
  { key: '# gas 2', name: 'Gas', income: false, holds: 'typed', under: 'power', detail },
  { key: '# loose', name: 'Price', income: false, holds: 'typed', detail },
];

describe('what formulas call the columns', () => {
  const names = namesOf({ plan, holdings: [holding('$ fund', 'Fund'), holding('$ gas', 'Gas')] });

  it('is the name of each, and one of its own where two have the same', () => {
    expect(['power', 'gas', '# price', '# price 2', '# gas 2', '# loose', '$ fund', '$ gas'].map(names.nameOf)).toEqual([
      'Power', 'Gas', 'Price', 'price (Gas)', 'Gas (Power)', 'Price 2', 'Fund', 'Gas (worth)',
    ]);
    // Nothing can be worked out from words.
    expect([names.nameOf('# notes'), names.keyOf('Notes')]).toEqual(['# notes', undefined]);
  });

  it('finds them again, with any capitals and spaces', () => {
    for (const key of ['power', '# price', '# price 2', '# gas 2', '# loose', '$ fund', '$ gas']) expect(names.keyOf(` ${names.nameOf(key).toUpperCase()} `)).toBe(key);
    expect(names.keyOf('Prices')).toBeUndefined();
  });

  it('leads there and back for every formula in the sheet', () => {
    const book = loadedBook();
    const { nameOf, keyOf } = namesOf(book);
    const all = Object.values(book.entered).flatMap((cells) => Object.values(cells)).filter((e) => typeof e === 'string');
    for (const e of new Set(all)) expect(readEntry(writeEntry(e, nameOf), keyOf)).toBe(e);
    expect(writeEntry(book.entered['2027-02']['# bill'], nameOf)).toBe('=[Units]*[Price a unit] + [Days]*[Price a day]');
  });
});
