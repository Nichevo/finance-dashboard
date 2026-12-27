import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import { readBook, writeBook, type Book } from './book';
import { addMonths } from './dates';
import { figuresOf, lastOver } from './figures';
import { addTry, canTry, dropTry, effectOfTries, keepTry, nameTry, sizeOfTry, triedCells, triesIn, typeInTry, withTried } from './planTry';
import { enter } from './planEdit';
import { planForGoogle } from './planToGoogle';
import { shape } from './shape';

const book = loadedBook();
const over = lastOver(book);
const [next, later] = [addMonths(over, 1), addMonths(over, 4)];
const ONCE = book.plan.find((c) => c.name === 'One-off costs')!.key;
const typed = (b: Book, id: string, when: string, key: string, entry: number | string | null, on = [id]): Book => {
  const done = typeInTry(b, id, [{ when, key, entry }], on);
  if (typeof done === 'string') throw new Error(done);
  return done;
};
const car = typed(addTry(book, 'car', 'New car'), 'car', later, 'fuel', 20000);
const at = (b: Book, when: string, key: string) => figuresOf(b).at(when, key);

describe('trying out a change in the plan', () => {
  it('changes nothing in the plan, and nothing goes to Google', () => {
    const { tries, ...rest } = car;
    expect(rest).toEqual(book);
    expect(tries).toEqual([{ id: 'car', name: 'New car', cells: { [later]: { fuel: 20000 } } }]);
    const seen = withTried(car, ['car']);
    expect(at(seen, later, 'fuel')).toBe(20000);
    expect(seen.changed).toEqual(book.changed);
    expect(planForGoogle(seen)).toEqual(planForGoogle(book));
    expect(withTried(car, [])).toBe(car);
    expect(triedCells(car, ['car'])).toEqual(new Set([`${later} fuel`]));
  });

  it('says what it does to what is left over, alone and together', () => {
    const one = typed(addTry(book, 'one'), 'one', later, ONCE, 20000);
    const b = typed(addTry(one, 'two'), 'two', next, ONCE, 1000);
    const [a, c] = [at(book, later, ONCE) ?? 0, at(book, next, ONCE) ?? 0];
    expect(effectOfTries(b, ['one'])).toEqual({ all: expect.closeTo(a - 20000, 1), follows: 0, years: [{ year: later.slice(0, 4), was: expect.any(Number), now: expect.any(Number) }] });
    expect(effectOfTries(b, ['one', 'two'])!.all).toBeCloseTo(a - 20000 + c - 1000, 1);
    expect(effectOfTries(b, [])).toEqual({ all: 0, follows: 0, years: [] });
  });

  it('counts the months that change along, where rules look back', () => {
    const e = effectOfTries(car, ['car'])!;
    expect(e.follows).toBeGreaterThan(3);
    expect(e.all).toBeLessThan(-20000);
  });

  it('takes the last one where two have the same cell, and drops what the plan says already', () => {
    const b = typed(addTry(car, 'other'), 'other', later, 'fuel', 9000);
    expect(at(withTried(b, ['car', 'other']), later, 'fuel')).toBe(9000);
    const back = enter(book, [{ when: later, key: 'fuel', entry: 500 }]);
    expect(triesIn(typed({ ...back, tries: car.tries }, 'car', later, 'fuel', 500))[0].cells).toEqual({});
  });

  it('is only for what is ahead, and says when a formula goes round', () => {
    expect([over, next, over.slice(0, 4), next.slice(0, 4), '2020'].map((w) => canTry(book, w))).toEqual([false, true, over.slice(0, 4) >= next.slice(0, 4), true, false]);
    expect(typeInTry(car, 'car', [{ when: over, key: 'fuel', entry: 5 }], ['car'])).toMatch(/is over/);
    const b = typed(car, 'car', next, 'fuel', '[parking]*2');
    expect(typeInTry(b, 'car', [{ when: next, key: 'parking', entry: '[fuel]*2' }], ['car'])).toMatch(/circle/);
    // By the time that its month is over, it doesn't count any more.
    const past: Book = { ...car, tries: [{ id: 'car', name: 'New car', cells: { [over]: { fuel: 1 } } }] };
    expect(withTried(past, ['car'])).toBe(past);
  });

  it('is put in the plan when you keep it', () => {
    const kept = keepTry(car, 'car');
    expect(triesIn(kept)).toEqual([]);
    expect(kept).toEqual(enter(book, [{ when: later, key: 'fuel', entry: 20000 }]));
    expect(kept.changed[later].fuel).toBeDefined();
  });

  it('stays in the master file, also when a category gets another name', () => {
    expect(readBook(writeBook(car)).tries).toEqual(car.tries);
    const b = typed(car, 'car', next, 'parking', '[fuel]*2');
    const renamed = shape(b, [{ do: 'rename', key: 'fuel', name: 'Petrol' }]);
    const cells = triesIn(renamed)[0].cells;
    expect([cells[later], cells[next]]).toEqual([{ petrol: 20000 }, { parking: '[petrol]*2' }]);
  });

  it('gets a name of its own', () => {
    const b = addTry(addTry(car, 'a'), 'b');
    expect(triesIn(b).map((t) => t.name)).toEqual(['New car', 'New idea', 'New idea 2']);
    expect(triesIn(nameTry(b, 'a', '  Move   house '))[1].name).toBe('Move house');
    expect(nameTry(b, 'a', ' ')).toBe(b);
    expect(sizeOfTry(triesIn(b)[0])).toBe(1);
    expect(dropTry(dropTry(dropTry(b, 'a'), 'b'), 'car')).toEqual(book);
  });
});
