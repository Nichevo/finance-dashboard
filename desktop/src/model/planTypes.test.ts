import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import type { Book } from './book';
import { figuresOf } from './figures';
import { countsOf } from './planColumns';
import { lastTwelve } from './planTable';
import { tick, typeChanges, typeLines, typeSums, typeTicks, type TypeTicks } from './planTypes';
import { shape } from './shape';

const book = loadedBook();
const [NEEDS, WANTS, OUT] = ['= must-haves', '= nice-to-haves', '= nice-to-haves, going out'];
const ticks = typeTicks(book.plan);
const of = (key: string, all: TypeTicks[] = ticks) => [...all.find((t) => t.key === key)!.counts].sort();
/** The categories that a type counts once these ticks are in the plan. */
const after = (all: TypeTicks[], key: string, b: Book = book) => {
  const next = shape(b, typeChanges(b.plan, all));
  return [...countsOf(next.plan, next.plan.find((c) => c.key === key)!).keys()].sort();
};

describe('the table of expense types', () => {
  it('has the total of all spending, and each type with its parts behind it', () => {
    expect(ticks.map((t) => t.name)).toEqual(['All spending', 'Must-haves', 'Nice-to-haves', 'Nice-to-haves, going out']);
    expect(of(WANTS)).toEqual(['gifts', 'hobbies', 'holidays', 'lunches', 'outings', 'software', 'streaming']);
    expect(typeTicks([])).toEqual([]);
  });

  it('has a line for each group and each category, without income and savings', () => {
    const lines = typeLines(book.plan);
    expect(lines.filter((l) => l.group).map((l) => `${'  '.repeat(l.depth)}${l.name}`)).toEqual(['Home', '  Loan costs', 'Food', 'Car', 'Fun', 'Life']);
    expect(lines.find((l) => l.name === 'Home')!.categories).toEqual(['loan', 'loan interest', 'power', 'rates', 'flatmate share']);
    expect(lines.filter((l) => !l.group && !l.depth).map((l) => l.name)).toEqual(['One-off costs']);
    expect(lines.some((l) => ['Salary', 'Index fund', 'Gift notes', 'Comment'].includes(l.name))).toBe(false);
  });

  it('works out what each comes to', () => {
    const f = figuresOf(book);
    const months = lastTwelve(f);
    const sums = typeSums(book.plan, ticks, (k) => f.sum(months, k));
    ticks.forEach((t, i) => expect(sums[i]).toBeCloseTo(f.sum(months, t.key), 6));
    // Something that all spending takes off is taken off in a new type too.
    const less = book.plan.map((c) => (c.key === '= all spending' ? { ...c, takes: [...c.takes!, '# bonus saver'] } : c));
    expect(typeSums(less, [...typeTicks(less), { key: 'new', name: 'Rest', counts: new Set(['# bonus saver', 'pets']) }], () => 10).at(-1)).toBe(0);
  });
});

describe('ticking', () => {
  it('changes one type, or one with what it is a part of', () => {
    const pets = tick(ticks, NEEDS, ['pets'], true);
    expect([of(NEEDS, pets).includes('pets'), of(WANTS, pets), of(OUT, pets)]).toEqual([true, of(WANTS), of(OUT)]);
    const parking = tick(ticks, OUT, ['parking'], true);
    expect([of(OUT, parking), of(WANTS, parking).includes('parking')]).toEqual([['lunches', 'outings', 'parking'], true]);
    const lunches = tick(ticks, WANTS, ['lunches'], false);
    expect([of(WANTS, lunches).includes('lunches'), of(OUT, lunches)]).toEqual([false, ['outings']]);
    expect(of(WANTS, tick(ticks, OUT, ['outings'], false)).includes('outings')).toBe(true);
  });

  it('leaves alone what counted something else already', () => {
    const own = tick(tick(ticks, WANTS, ['lunches'], false), OUT, ['lunches'], true);
    expect([of(OUT, own), of(WANTS, own).includes('lunches')]).toEqual([['lunches', 'outings'], true]);
    // "Going out" counts parking and "Nice-to-haves" doesn't, so they aren't the same thing.
    const other = ticks.map((t) => (t.key === OUT ? { ...t, counts: new Set(['parking', 'outings']) } : t));
    expect([of(WANTS, tick(other, OUT, ['pets'], true)).includes('pets'), of(OUT, tick(other, WANTS, ['outings'], false))]).toEqual([false, ['outings', 'parking']]);
  });
});

describe('what the ticks do to the plan', () => {
  it('is nothing when they are as they were', () => {
    expect(typeChanges(book.plan, ticks)).toEqual([]);
    expect(typeChanges(book.plan, tick(tick(ticks, NEEDS, ['pets'], true), NEEDS, ['pets'], false))).toEqual([]);
  });

  it('is that each type counts what was ticked, also inside a group that it counts as a whole', () => {
    const all = tick(tick(ticks, WANTS, ['software'], false), NEEDS, ['software', 'pets'], true);
    expect([after(all, WANTS), after(all, NEEDS)]).toEqual([of(WANTS, all), of(NEEDS, all)]);
    expect(after(all, OUT)).toEqual(of(OUT));
    const spending = tick(ticks, '= all spending', ['loan'], true);
    expect(after(spending, '= all spending')).toEqual(of('= all spending', spending));
  });

  it('keeps a type that adds up others as it was ticked', () => {
    const plan = book.plan.map((c) => (c.key === WANTS ? { ...c, adds: [OUT, 'gifts', 'software'] } : c));
    const b = { ...book, plan };
    const all = tick(typeTicks(plan), OUT, ['outings'], false);
    expect([after(all, OUT, b), after(all, WANTS, b)]).toEqual([['lunches'], ['gifts', 'lunches', 'outings', 'software']]);
  });

  it('can be new types, other names, and types that go', () => {
    const all = [...ticks.filter((t) => t.key !== OUT), { key: 'new 1', name: 'Car costs', counts: new Set(['fuel', 'parking']) }].map((t) => (t.key === NEEDS ? { ...t, name: 'Needs' } : t));
    const next = shape(book, typeChanges(book.plan, all));
    expect(typeTicks(next.plan).map((t) => [t.name, t.counts.size])).toEqual([['All spending', ticks[0].counts.size], ['Needs', of(NEEDS).length], ['Nice-to-haves', of(WANTS).length], ['Car costs', 2]]);
    expect(next.plan.find((c) => c.key === '= car costs')).toMatchObject({ under: '= all spending', adds: ['fuel', 'parking'] });
  });
});
