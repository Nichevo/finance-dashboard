import { describe, expect, it } from 'vitest';
import { loadedBook, sheetCopy } from '../sample/loaded';
import { readBook, spent, writeBook, type Book } from './book';
import { compareWithGoogle } from './compare';
import { writeEntry } from './entry';
import { figuresOf } from './figures';
import { copyForGoogle, mergeGoogle } from './googleSync';
import { namesOf } from './names';
import { headsOf, moneyIn, overallTotals, typesOf } from './planColumns';
import { enter } from './planEdit';
import { countedIn, countOf, detailProblem, googleNames, keyAfter, keyFor, nameProblem, placesFor, planWith, shape, type Change } from './shape';

const book = loadedBook();
const MONTHS = ['2026-05', '2026-11', '2027-02', '2028-12'];
const column = (b: Book, key: string) => b.plan.find((c) => c.key === key);
const at = (b: Book, key: string) => MONTHS.map((m) => figuresOf(b).at(m, key) ?? 0);
const inside = (b: Book, group: string) => b.plan.filter((c) => c.under === group).map((c) => c.name);
const near = (n: number[]) => n.map((x) => expect.closeTo(x, 2));
const again = (b: Book, copy = sheetCopy()) => mergeGoogle(b, copy, 'later.xlsx', '2026-12-02T09:00:00Z');
const differencesIn = (m: ReturnType<typeof again>) => compareWithGoogle(m.asGoogle, m.copy).months.flatMap((x) => x.differences);

/** A new group for lunches and outings, with a new category in it. */
const EATING_OUT: Change[] = [
  { do: 'add', key: '= eating out', name: 'Eating out', is: 'group', income: false, after: '= food', like: '= fun' },
  { do: 'move', key: 'lunches', under: '= eating out' },
  { do: 'move', key: 'outings', under: '= eating out', after: 'lunches' },
  { do: 'add', key: 'coffee', name: 'Coffee', is: 'category', income: false, under: '= eating out', after: 'lunches' },
];

describe('moving a category', () => {
  const b = shape(book, [{ do: 'move', key: 'hobbies', under: '= life', after: 'house' }]);

  it('takes its figures from one group’s total to the other’s, in every month', () => {
    expect(inside(b, '= life')).toEqual(['House', 'Hobbies', 'Health', 'Clothes', 'Gifts', 'Gift notes', 'Pets', 'Gym']);
    const hobbies = at(book, 'hobbies');
    expect(at(b, '= life')).toEqual(near(at(book, '= life').map((n, i) => n + hobbies[i])));
    expect(at(b, '= fun')).toEqual(near(at(book, '= fun').map((n, i) => n - hobbies[i])));
  });

  it('changes nothing in totals that count both groups, and one that only counts the old group is without it', () => {
    for (const key of ['= left over', '= all income', '= all spending', '= must-haves']) expect([key, at(b, key)]).toEqual([key, near(at(book, key))]);
    const hobbies = at(book, 'hobbies');
    expect(at(b, '= nice-to-haves')).toEqual(near(at(book, '= nice-to-haves').map((n, i) => n - hobbies[i])));
  });

  it('counts it once when its new group is counted already', () => {
    const c = shape(book, [{ do: 'move', key: 'lunches', under: '= fun' }]);
    expect(column(c, '= nice-to-haves')!.adds).toEqual(['= fun', 'gifts']);
    expect(at(c, '= nice-to-haves')).toEqual(near(at(book, '= nice-to-haves')));
  });

  it('takes its notes along, and the columns under a group', () => {
    expect(inside(shape(book, [{ do: 'move', key: 'gifts', under: '= fun' }]), '= fun').slice(0, 2)).toEqual(['Gifts', 'Gift notes']);
    const c = shape(book, [{ do: 'move', key: '= loan costs', under: '= savings', after: 'index fund' }]);
    expect(c.plan.slice(c.plan.findIndex((x) => x.key === '= savings')).slice(0, 6).map((x) => x.name)).toEqual(['Savings', 'Index fund', 'Loan costs', 'Loan', 'Loan interest', 'Bonus saver']);
    expect(at(c, '= left over')).toEqual(near(at(book, '= left over')));
  });

  it('can take it out of every group, and put it back', () => {
    const out = shape(book, [{ do: 'move', key: 'power', after: '# one-off costs' }]);
    expect(column(out, 'power')!.under).toBeUndefined();
    expect(at(out, '= all spending')).toEqual(near(at(book, '= all spending')));
    const back = shape(out, [{ do: 'move', key: 'power', under: '= home', after: '= loan costs' }]);
    expect(back.plan.map((c) => [c.under, c.key])).toEqual(book.plan.map((c) => [c.under, c.key]));
    expect(back.shape).toMatchObject({ added: [], removed: [], names: [], under: {}, totals: {} });
    expect(again(back).book.shape).toBeUndefined();
  });

  it('does nothing when it can’t go there', () => {
    expect(shape(book, [{ do: 'move', key: '= home', under: '= loan costs' }])).toBe(book);
    expect(shape(book, [{ do: 'move', key: 'power', under: 'groceries' }])).toBe(book);
    expect(shape(book, [{ do: 'move', key: 'hobbies', under: '= fun', after: 'software' }])).toBe(book);
  });
});

describe('new categories and groups', () => {
  const b = shape(book, EATING_OUT);

  it('count in the totals like the others', () => {
    expect(inside(b, '= eating out')).toEqual(['Lunches', 'Coffee', 'Outings']);
    expect(at(b, '= eating out')).toEqual(near(at(book, 'lunches').map((n, i) => n + at(book, 'outings')[i])));
    const more = enter(b, [{ when: '2027-02', key: 'coffee', entry: 30 }]);
    for (const [key, n] of [['= eating out', 30], ['= all spending', 30], ['= nice-to-haves', 30], ['= left over', -30], ['= must-haves', 0]] as const) {
      expect([key, figuresOf(more).at('2027-02', key)! - figuresOf(b).at('2027-02', key)!]).toEqual([key, expect.closeTo(n, 6)]);
    }
  });

  it('can be in no group, and then counts like most that aren’t', () => {
    const c = enter(shape(book, [{ do: 'add', key: 'boat', name: 'Boat', is: 'category', income: false, after: '= savings' }]), [{ when: '2027-02', key: 'boat', entry: 70 }]);
    expect(figuresOf(c).at('2027-02', '= left over')! - figuresOf(book).at('2027-02', '= left over')!).toBeCloseTo(-70, 6);
    expect(figuresOf(c).at('2027-02', '= must-haves')).toBeCloseTo(figuresOf(book).at('2027-02', '= must-haves')!, 6);
  });

  it('take in bank rows that have their name already', () => {
    const i = book.rows.findIndex((r) => r.date.startsWith('2026-05') && r.category === 'Fuel');
    const some = { ...book, rows: book.rows.with(i, { ...book.rows[i], category: 'Boat' }) };
    const c = shape(some, [{ do: 'add', key: 'boat', name: 'Boat', is: 'category', income: false, under: '= fun' }]);
    expect(figuresOf(c).at('2026-05', '= fun')! - figuresOf(some).at('2026-05', '= fun')!).toBeCloseTo(spent(book.rows[i]), 6);
  });

  it('only count in the totals that you want them in', () => {
    expect(countedIn(b.plan, 'coffee', false).map((t) => [t.name, t.counts])).toEqual([['All spending', true], ['Must-haves', false], ['Nice-to-haves', true], ['Nice-to-haves, going out', false]]);
    const c = shape(b, [{ do: 'count', key: 'coffee', in: '= must-haves', counts: true }, { do: 'count', key: 'coffee', in: '= nice-to-haves', counts: false }]);
    expect(countedIn(c.plan, 'coffee', false).map((t) => t.counts)).toEqual([true, true, false, false]);
    expect([countOf(c.plan, column(c, '= must-haves')!, 'coffee'), countOf(c.plan, column(c, '= nice-to-haves')!, 'coffee')]).toEqual([1, 0]);
  });
});

describe('expense types', () => {
  const NEW: Change[] = [
    { do: 'add', key: '= car costs', name: 'Car costs', is: 'type', income: false, under: '= all spending' },
    ...['fuel', 'parking', '# car service'].map((key): Change => ({ do: 'count', key, in: '= car costs', counts: true })),
  ];
  const b = shape(book, NEW);
  const types = (x: Book) => typesOf(x.plan).map((c) => c.name);

  it('split up all spending in another way than the groups do, and change no other total', () => {
    expect(types(b)).toEqual(['Must-haves', 'Nice-to-haves', 'Nice-to-haves, going out', 'Car costs']);
    expect(at(b, '= car costs')).toEqual(near(at(book, '= car')));
    for (const t of overallTotals(book.plan)) expect([t.name, at(b, t.key)]).toEqual([t.name, near(at(book, t.key))]);
    expect([...headsOf(b.plan)]).toEqual([...headsOf(book.plan)]);
  });

  it('can be empty at first, and that isn’t a group', () => {
    const c = shape(book, NEW.slice(0, 1));
    expect([types(c).at(-1), headsOf(c.plan).has('= car costs'), placesFor(c.plan).some((p) => p.name === 'Car costs')]).toEqual(['Car costs', false, false]);
    expect(shape(book, [{ ...NEW[0], under: '= food' } as Change])).toBe(book);
  });

  it('take off what all spending takes off', () => {
    const less = { ...b, plan: b.plan.map((x) => (x.key === '= all spending' ? { ...x, adds: x.adds!.filter((k) => k !== '= life'), takes: [...x.takes!, '= life'] } : x)) };
    const pets = (x: Book) => {
      const c = shape(x, [{ do: 'count', key: 'pets', in: '= car costs', counts: true }]);
      return countOf(c.plan, column(c, '= car costs')!, 'pets');
    };
    expect([pets(b), pets(less)]).toEqual([1, -1]);
  });

  it('go without a trace, also when another total was made of them', () => {
    expect(shape(b, [{ do: 'remove', key: '= car costs' }]).plan).toEqual(book.plan);
    const sum = { ...book, plan: book.plan.map((x) => (x.key === '= nice-to-haves' ? { ...x, adds: ['= nice-to-haves, going out', 'gifts'] } : x)) };
    const c = shape(sum, [{ do: 'remove', key: '= nice-to-haves, going out' }]);
    expect(column(c, '= nice-to-haves')!.adds).toEqual(['gifts', 'lunches', 'outings']);
    expect(at(c, '= nice-to-haves')).toEqual(near(at(sum, '= nice-to-haves')));
    expect(c.shape!.removed.map((x) => x.name)).toEqual(['Nice-to-haves, going out']);
  });

  it('stay as they are when a fresh copy of the sheet is loaded', () => {
    const some = shape(b, [{ do: 'count', key: 'gym', in: '= must-haves', counts: true }, { do: 'move', key: 'fuel', under: '= home' }]);
    const m = again(some);
    expect([m.book.plan, m.book.shape]).toEqual([some.plan, some.shape]);
    expect(at(m.book, '= car costs')).toEqual(near(at(some, '= car costs')));
    expect(differencesIn(m)).toEqual([]);
  });
});

describe('another name', () => {
  const b = shape(enter(book, [{ when: '2027-01', key: 'loan', entry: 900 }]), [{ do: 'rename', key: 'loan', name: 'Mortgage' }, { do: 'rename', key: '= fun', name: 'Enjoyment' }]);

  it('goes everywhere: rows, rules, forecasts, budgets and totals', () => {
    expect(b.rows.filter((r) => r.category === 'Mortgage')).toHaveLength(book.rows.filter((r) => r.category === 'Loan').length);
    expect(b.memoRules[0]).toEqual({ memo: 'LOAN - PRINCIPAL 0091', category: 'Mortgage' });
    expect([b.entered['2027-01'].mortgage, b.entered['2027'].mortgage, b.changed]).toEqual([900, 10200, { '2027-01': { mortgage: { was: 'last month' } } }]);
    expect([column(b, 'loan'), column(b, '= loan costs')!.adds, column(b, '= all spending')!.takes]).toEqual([undefined, ['mortgage', 'loan interest'], ['mortgage']]);
    expect(column(b, '= fun')!.name).toBe('Enjoyment');
    expect(at(b, 'mortgage')[0]).toBe(at(book, 'loan')[0]);
  });

  it('isn’t the one that Google gets', () => {
    expect([googleNames(b.shape)('Mortgage'), googleNames(b.shape)('Fuel')]).toEqual(['Loan', 'Fuel']);
    const fresh = { ...b, rows: b.rows.map((r) => (r.category === 'Mortgage' ? { ...r, sheetRow: undefined } : r)) };
    const { text } = copyForGoogle(fresh, 'account')!;
    expect([text.includes('Mortgage'), text.split('\n')[0].split('\t')[7]]).toEqual([false, 'Loan']);
  });

  it('comes back from a fresh copy of the sheet', () => {
    const m = again(b);
    expect(m.changed).toEqual([]);
    expect(m.book.plan).toEqual(b.plan);
    expect(m.book.rows.filter((r) => r.category === 'Mortgage')).toHaveLength(b.rows.filter((r) => r.category === 'Mortgage').length);
    expect([m.book.entered['2027-01'].mortgage, m.book.google!.plan!.columns.mortgage]).toEqual([900, book.google!.plan!.columns.loan]);
    expect(differencesIn(m)).toEqual([]);
  });

  it('goes to what you chose to see as well, and that goes when the category does', () => {
    const some: Book = { ...book, show: { loan: true, fuel: false }, measures: [{ of: 'loan', as: 'average', months: 12 }, { of: '= food', as: 'share', months: 6 }] };
    const c = shape(some, [{ do: 'rename', key: 'loan', name: 'Mortgage' }]);
    expect([c.show, c.measures!.map((m) => m.of)]).toEqual([{ mortgage: true, fuel: false }, ['mortgage', '= food']]);
    const less = shape(c, [{ do: 'remove', key: 'mortgage' }, { do: 'remove', key: 'fuel' }]);
    expect([less.show, less.measures!.map((m) => m.of)]).toEqual([undefined, ['= food']]);
  });

  it('can be taken back', () => {
    const c = shape(b, [{ do: 'rename', key: 'mortgage', name: 'Loan' }, { do: 'rename', key: '= fun', name: 'Fun' }]);
    expect([c.plan, c.rows]).toEqual([book.plan, book.rows]);
    expect(c.shape?.names).toEqual([]);
  });

  it('can’t be one that is in use', () => {
    expect(nameProblem(book, ' ')).toBe('Give it a name.');
    expect(nameProblem(book, 'groceries ', 'lunches')).toBe('There already is a category called Groceries.');
    expect(nameProblem(book, 'Food')).toBe('There already is a group or total called Food.');
    expect(nameProblem(book, 'LUNCHES', 'lunches')).toBeNull();
    const some = { ...book, rows: book.rows.with(0, { ...book.rows[0], category: 'Boat' }) };
    expect([nameProblem(some, 'Boat', 'lunches'), nameProblem(some, 'Boat')]).toEqual(['Boat is another category already.', null]);
    expect([keyFor(book.plan, 'Boat', 'category'), keyFor(book.plan, 'Food', 'group'), keyFor(book.plan, 'Tips', 'words')]).toEqual(['boat', '= food 2', '# tips']);
    expect([keyAfter(book.plan, 'lunches', 'Lunch Out'), keyAfter(book.plan, '= food', 'Eating')]).toEqual(['lunch out', '= food']);
  });
});

describe('removing', () => {
  it('leaves what was in a group where it was', () => {
    const b = shape(book, [{ do: 'remove', key: '= loan costs' }]);
    expect(inside(b, '= home')).toEqual(['Loan', 'Loan interest', 'Power', 'Rates', 'Flatmate share']);
    expect(at(b, '= home')).toEqual(near(at(book, '= home')));
    for (const t of overallTotals(book.plan)) expect([t.name, at(b, t.key)]).toEqual([t.name, near(at(book, t.key))]);
    expect(b.shape!.removed).toEqual([column(book, '= loan costs')]);
  });

  it('keeps the totals over several groups', () => {
    expect(shape(book, [{ do: 'remove', key: '= left over' }])).toBe(book);
  });

  it('forgets a new category altogether', () => {
    const b = shape(book, [{ do: 'add', key: 'boat', name: 'Boat', is: 'category', income: false, under: '= fun' }]);
    const c = shape(enter(b, [{ when: '2027-02', key: 'boat', entry: 70 }]), [{ do: 'remove', key: 'boat' }]);
    expect([c.plan, c.entered, c.changed]).toEqual([book.plan, book.entered, {}]);
    expect(at(c, '= left over')).toEqual(near(at(book, '= left over')));
  });
});

describe('a fresh copy of the sheet', () => {
  const mine = shape(book, EATING_OUT);

  it('leaves the plan as it was shaped here, and compares with the sheet’s own', () => {
    const m = again(mine);
    expect(m.book.plan).toEqual(mine.plan);
    expect(m.book.shape).toEqual(mine.shape);
    expect(differencesIn(m)).toEqual([]);
  });

  it('has nothing left to remember once the sheet is the same', () => {
    const copy = sheetCopy();
    copy.planning.plan = EATING_OUT.reduce(planWith, copy.planning.plan);
    const m = again(mine, copy);
    expect(m.book.plan).toEqual(mine.plan);
    expect(m.book.shape).toBeUndefined();
  });

  it('takes in what is new in the sheet, next to where it is there', () => {
    const copy = sheetCopy();
    copy.planning.plan = planWith(copy.planning.plan, { do: 'add', key: 'tolls', name: 'Tolls', is: 'category', income: false, under: '= car', after: 'fuel' });
    const m = again(mine, copy);
    expect(inside(m.book, '= car')).toEqual(['Fuel', 'Tolls', 'Parking', 'Car service']);
    expect(inside(m.book, '= eating out')).toEqual(['Lunches', 'Coffee', 'Outings']);
  });

  it('follows the sheet when it was moved there as well', () => {
    const copy = sheetCopy();
    copy.planning.plan = planWith(copy.planning.plan, { do: 'move', key: 'lunches', under: '= life' });
    const m = again(mine, copy);
    expect(column(m.book, 'lunches')!.under).toBe('= life');
    expect(column(m.book, 'outings')!.under).toBe('= eating out');
    expect(at(m.book, '= left over')).toEqual(near(at(book, '= left over')));
  });

  it('is the same after saving and opening the file', () => {
    const b = readBook(writeBook(mine));
    expect([b.plan, b.shape]).toEqual([mine.plan, mine.shape]);
  });
});

describe('columns that say more about others', () => {
  const behind = (b: Book, key: string) => b.plan.filter((c) => c.detail && c.under === key).map((c) => c.name);
  const NEW: Change = { do: 'addDetail', key: '# off-peak units', name: 'Off-peak units', under: 'power', after: '# units', holds: 'typed', detail: { year: 'sum', digits: 0 } };

  it('can be added, and no total counts them', () => {
    const b = enter(shape(book, [NEW]), [{ when: '2026-11', key: '# off-peak units', entry: 210 }]);
    expect(behind(b, 'power')).toEqual(['Days', 'Price a unit', 'Price a day', 'Meter', 'Units', 'Off-peak units', 'Bill', 'Read by']);
    expect(figuresOf(b).at('2026-11', '# off-peak units')).toBe(210);
    for (const t of overallTotals(book.plan)) expect([t.name, at(b, t.key)]).toEqual([t.name, near(at(book, t.key))]);
    // One for a column that had none, or for a total.
    const first = shape(book, [{ ...NEW, under: 'rates', after: undefined } as Change, { ...NEW, key: '# guests', name: 'Guests', under: '= food' } as Change]);
    expect([behind(first, 'rates'), behind(first, '= food')]).toEqual([['Off-peak units'], ['Guests']]);
    expect(shape(book, [{ ...NEW, under: 'nothing' } as Change])).toBe(book);
    expect(shape(b, [NEW]).plan).toEqual(b.plan);
  });

  it('can be moved, among the others and to another column', () => {
    const b = shape(book, [{ do: 'move', key: '# bill', under: 'power' }]);
    expect(behind(b, 'power')).toEqual(['Bill', 'Days', 'Price a unit', 'Price a day', 'Meter', 'Units', 'Read by']);
    expect(shape(book, [{ do: 'move', key: '# bill', under: 'power', after: '# units' }])).toBe(book);
    const c = shape(book, [{ do: 'move', key: '# cat food', under: 'groceries', after: '# bread' }]);
    expect([behind(c, 'pets'), behind(c, 'groceries')]).toEqual([[], ['Fruit and veg', 'Meat and fish', 'Bread', 'Cat food']]);
    // The rows still say the same, by the same key.
    expect(at(c, 'pets')).toEqual(near(at(book, 'pets')));
    expect(again(c).book.plan).toEqual(c.plan);
  });

  it('can say something else about a year, and be written in another way', () => {
    const b = shape(book, [{ do: 'setDetail', key: '# days', detail: { year: 'average', digits: 1 } }]);
    expect(column(b, '# days')!.detail).toEqual({ year: 'average', digits: 1 });
    expect(shape(book, [{ do: 'setDetail', key: '# days', detail: { year: 'sum', digits: 0 } }])).toBe(book);
    expect(column(again(b).book, '# days')!.detail).toEqual({ year: 'average', digits: 1 });
    expect(again(shape(b, [{ do: 'setDetail', key: '# days', detail: { year: 'sum', digits: 0 } }])).book.shape).toBeUndefined();
  });

  it('keep their key when they get another name, and formulas show the new one', () => {
    const b = shape(book, [{ do: 'rename', key: '# units', name: 'kWh' }]);
    expect([column(b, '# units')!.name, b.entered['2026-11']['# bill']]).toEqual(['kWh', book.entered['2026-11']['# bill']]);
    expect(writeEntry(b.entered['2026-11']['# bill'], namesOf(b).nameOf)).toBe('=[kWh]*[Price a unit] + [Days]*[Price a day]');
    expect([detailProblem(book.plan, ' ', 'power'), detailProblem(book.plan, 'days', 'power'), detailProblem(book.plan, 'Days', 'power', '# days'), detailProblem(book.plan, 'Days', 'rates'), detailProblem(book.plan, 'Days [old]', 'rates')]).toEqual([
      'Give it a name.', 'There already is a column called Days there.', null, null, 'A name can’t have [ or ] in it, because those stand around names in formulas.',
    ]);
    expect([keyFor(book.plan, 'Days', 'detail'), keyFor(book.plan, 'Guests', 'detail')]).toEqual(['# days 2', '# guests']);
  });

  it('leave the figures that looked at them as they were when they go', () => {
    const b = shape(book, [{ do: 'remove', key: '# bill' }]);
    expect(behind(b, 'power')).not.toContain('Bill');
    expect(b.entered['2028-03'].power).toBe(figuresOf(book).at('2028-03', '# bill'));
    expect(at(b, '= left over')).toEqual(near(at(book, '= left over')));
    const c = shape(book, [{ do: 'remove', key: '# price a unit' }]);
    const old = figuresOf(book).at('2026-11', '# price a unit');
    expect(c.entered['2026-11']['# bill']).toBe(figuresOf(book).at('2026-11', '# bill'));
    expect([old, c.entered['2026-11']['# price a unit']]).toEqual([0.3012, undefined]);
    // The fresh copy still has it, and here it stays gone.
    const m = again(b);
    expect([behind(m.book, 'power').includes('Bill'), m.book.entered['2028-03'].power, differencesIn(m)]).toEqual([false, b.entered['2028-03'].power, []]);
  });

  it('go along when what they say more about is moved, gets another name, or goes', () => {
    const b = shape(book, [{ do: 'rename', key: 'power', name: 'Electricity' }, { do: 'move', key: 'electricity', under: '= life' }]);
    expect(behind(b, 'electricity')).toEqual(behind(book, 'power'));
    expect(b.entered['2026-11']['# price a litre']).toBe(book.entered['2026-11']['# price a litre']);
    const fuel = shape(book, [{ do: 'rename', key: 'fuel', name: 'Petrol' }]);
    expect(fuel.entered['2026-11']['# price a litre']).toBe('if([# litres] > 0, [petrol]/[# litres], "")');
    expect(at(fuel, '# price a litre')).toEqual(at(book, '# price a litre'));
    const c = shape(book, [{ do: 'remove', key: 'pets' }]);
    expect(column(c, '# cat food')).toBeUndefined();
    // Groceries are still without the cat food, which was a number of its own.
    expect([c.extra['2026-11'].groceries, at(c, 'groceries')]).toEqual([-40, near(at(book, 'groceries'))]);
  });

  it('come from a fresh copy, except for what was changed here', () => {
    const mine = shape(enter(book, [{ when: '2026-11', key: '# days', entry: 31 }]), [NEW, { do: 'rename', key: '# days', name: 'Days billed' }]);
    const m = again(mine);
    expect([m.book.plan, m.book.shape]).toEqual([mine.plan, mine.shape]);
    expect([m.book.entered['2026-11']['# days'], m.book.changed]).toEqual([31, { '2026-11': { '# days': { was: 30 } } }]);
    expect(differencesIn(m)).toEqual([]);
    expect(readBook(writeBook(mine)).plan).toEqual(mine.plan);
  });
});

it('says where a column can go', () => {
  expect(placesFor(book.plan, false).map((p) => p.name)).toEqual(['Home', 'Home › Loan costs', 'Food', 'Car', 'Fun', 'Life', 'Savings', 'No group']);
  expect(placesFor(book.plan, true).map((p) => p.name)).toEqual(['Income']);
});

it('counts everything once, whatever is moved, added, renamed or removed', () => {
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = <T>(all: T[]) => all[Math.floor(random() * all.length)];
  const leftOver = at(book, '= left over');
  const copy = sheetCopy();
  for (let run = 0; run < 25; run++) {
    let b = book;
    for (let i = 0; i < 10; i++) {
      const [heads, incomes] = [headsOf(b.plan), moneyIn(b.plan)];
      // What no total counts begins to count once it is moved into a group, so that one stays out of this.
      const c = pick(b.plan.filter((x) => x.holds !== 'words' && (x.holds !== 'total' || heads.has(x.key)) && !incomes.has(x.key) && x.name !== 'Fund from work'));
      const group = pick([...heads]);
      const chance = random();
      const name = `New ${i}`;
      if (chance < 0.6) b = shape(b, [{ do: 'move', key: c.key, ...(chance < 0.5 ? { under: group } : {}), after: pick(b.plan).key }]);
      else if (chance < 0.75) b = shape(b, [{ do: 'add', key: `= new ${i}`, name, is: 'group', income: false, like: c.under ?? c.key }, { do: 'move', key: c.key, under: `= new ${i}` }]);
      else if (chance < 0.85) b = shape(b, [{ do: 'add', key: `new ${i}`, name, is: 'category', income: false, under: group }]);
      else b = shape(b, [c.holds ? { do: 'remove', key: c.key } : { do: 'rename', key: c.key, name }]);
      const keys = new Set(b.plan.map((x) => x.key));
      expect(b.plan.flatMap((x) => [...(x.adds ?? []), ...(x.takes ?? []), ...(x.under ? [x.under] : [])]).filter((k) => !keys.has(k))).toEqual([]);
      for (const t of overallTotals(b.plan)) for (const x of b.plan) if (!x.holds) expect(Math.abs(countOf(b.plan, t, x.key))).toBeLessThanOrEqual(1);
    }
    // Only what a total counted makes a difference to it.
    const gone = b.shape?.removed.filter((c) => c.holds === 'typed' && !c.detail).map((c) => at(book, c.key)) ?? [];
    expect(at(b, '= left over')).toEqual(near(leftOver.map((n, i) => n + gone.reduce((sum, g) => sum + g[i], 0))));
    const m = again(b, copy);
    for (const t of b.plan) if (t.holds === 'total') expect([t.key, at(m.book, t.key)]).toEqual([t.key, near(at(b, t.key))]);
    expect(differencesIn(m)).toEqual([]);
  }
});
