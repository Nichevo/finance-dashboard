import { describe, expect, it } from 'vitest';
import { makeTxn } from '../model/book';
import { loadedBook } from '../sample/loaded';
import { allNames, matches } from './categories';

const book = loadedBook();
const bought = (category: string, date: string) => makeTxn('card', [`${date}`, `${date}`, `${date}-${category}`, 'DEBIT', '1', 'SHOP', '5.00'], { category });

describe('the categories to choose from', () => {
  it('has those in use first, the others of the plan next, and those from long ago last', () => {
    const rows = [...book.rows, bought('Camera', '2025/11/20'), bought('Swimming', '2025/12/02')];
    const names = allNames({ ...book, rows, plan: [...book.plan, { key: 'boat', name: 'Boat', income: false }] });
    expect(names[0]).toEqual({ name: 'Groceries' });
    const at = (name: string) => names.findIndex((n) => n.name === name);
    expect(names[at('Camera')]).toEqual({ name: 'Camera', old: 'November 2025' });
    expect(names[at('Swimming')]).toEqual({ name: 'Swimming' });
    expect(names.map((n) => !!n.old)).toEqual(names.map((n) => !!n.old).sort());
    expect(at('Boat')).toBeGreaterThan(at('Swimming'));
    expect(new Set(names.map((n) => n.name.toLowerCase())).size).toBe(names.length);
  });

  it('finds names by their start, by a word in them, and then by any part', () => {
    const names = ['Car service', 'Fuel', 'Care', 'Childcare', 'My car'].map((name) => ({ name }));
    expect(matches('car', names).map((n) => n.name)).toEqual(['Car service', 'Care', 'My car', 'Childcare']);
    expect(matches(' ', names)).toBe(names);
    expect(matches('zoo', names)).toEqual([]);
  });
});
