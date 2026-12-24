/**
 * What can be entered for a month ahead: a number, or a short formula such as "17.5*2*4", "last year*1.03" or
 * "average 12". Formulas are kept without the "=", and they are the ones that people fill their months ahead with. One
 * can look at other columns too: "[price]*[units]/100". Those are kept by their keys, and shown by their names.
 */
import { bare, looksAt, number, parse, sheetParts, work, write, type Formula, type Look, type Of, type ReadPart, type Writing } from './formula';
import { constant, isConstant, readLinear, thing, type Linear } from './linear';
import { squash, toAmount } from './text';

export type { Look, Of } from './formula';
export type Entry = number | string;

const WHEN = '(?:last (year|month)|(\\d+) (year|month)s? ago)';
const COLUMN = '\\[((?:[^[\\]]|\\[[^[\\]]*\\])+)\\]';
const word = (pattern: string) => new RegExp(`^${pattern}(?![a-z\\d])`, 'i');
const AGO = word(WHEN);
const AVERAGE = word('(?:average|avg)(?: of)?(?: the)?(?: last)? (\\d+)(?: months?)?');
const NAMED = new RegExp(`^(?:(average|avg) (\\d+)(?: months?)? of |(\\d+) months of )?${COLUMN}`, 'i');

const monthsBack = (which: string | undefined, n: string | undefined, unit: string | undefined) => Number(n ?? 1) * ((which ?? unit)?.toLowerCase() === 'year' ? 12 : 1);
const cell = (of: Of, back: number): Formula => ({ is: 'cell', of, back });
const average = (of: Of, n: number): Formula => ({ is: 'average', of, from: n, to: 1 });

/** Reads "last year", "average 12" and "[price] last month". `keyOf` finds the column that a name stands for. */
const words = (keyOf: (name: string) => string | undefined): ReadPart => (text) => {
  const found = (length: number, is: Formula) => ({ length, is });
  const ago = text.match(AGO);
  if (ago) return monthsBack(ago[1], ago[2], ago[3]) ? found(ago[0].length, cell(null, monthsBack(ago[1], ago[2], ago[3]))) : null;
  const named = text.match(NAMED);
  if (!named) {
    const own = text.match(AVERAGE);
    return own && Number(own[1]) ? found(own[0].length, average(null, Number(own[1]))) : null;
  }
  const [all, isAverage, last, months, name] = named;
  const key = keyOf(name);
  if (!key || Number(last ?? months ?? 1) < 1) return null;
  if (isAverage) return found(all.length, average(key, Number(last)));
  if (months) return found(all.length, { is: 'sum', of: key, from: Number(months) - 1, to: 0 });
  const rest = text.slice(all.length);
  const when = rest.trimStart().match(AGO);
  return when ? found(text.length - rest.trimStart().length + when[0].length, cell(key, monthsBack(when[1], when[2], when[3]))) : found(all.length, cell(key, 0));
};

const read = new Map<string, Formula | null>();
/** What was entered, taken apart. The same rule comes back in many months. */
function formulaOf(e: string): Formula | null {
  const had = read.get(e);
  if (had !== undefined) return had;
  if (read.size > 5000) read.clear();
  const f = parse(e, words((key) => key));
  read.set(e, f);
  return f;
}

const short = (n: number) => String(Number(n.toPrecision(12)));

function when(back: number): string {
  if (back % 12) return back === 1 ? 'last month' : `${back} months ago`;
  return back === 12 ? 'last year' : `${back / 12} years ago`;
}

/** The way the tool writes a formula. */
const inWords = (nameOf: (key: string) => string): Writing => ({
  cell: (of, back) => (of === null ? when(back) : `[${nameOf(of)}]${back ? ` ${when(back)}` : ''}`),
  over: (is, of, from, to) => {
    const name = of === null ? '' : ` of [${nameOf(of)}]`;
    return is === 'sum' && !to ? `${from + 1} months${name}` : `average ${from}${name}`;
  },
  space: ' ',
});
const asKept = (f: Formula) => write(bare(f), inWords((key) => key));
/** Whether there are words for all that it looks at. It can't look ahead, or at itself. */
const canWrite = (f: Formula): boolean => {
  if (f.is === 'cell') return f.back > (f.of === null ? 0 : -1);
  if (f.is === 'sum') return f.of !== null && f.to === 0 && f.from > 0;
  if (f.is === 'average') return f.to === 1 && f.from > 0;
  return 'parts' in f ? f.parts.every(canWrite) : (!('a' in f) || canWrite(f.a)) && (!('b' in f) || canWrite(f.b));
};

/** One that only looks at its own column comes down to a sum of a few things, each times a number. */
const linearOf = (text: string, readPart: ReadPart) =>
  readLinear(text, (rest) => {
    const found = readPart(rest);
    if (!found || (found.is.is !== 'number' && (!('of' in found.is) || found.is.of !== null || !canWrite(found.is)))) return null;
    return { length: found.length, is: found.is.is === 'number' ? constant(Number(found.is.text)) : thing(asKept(found.is)) };
  });

function join(a: Linear): string {
  let out = '';
  const add = (n: number, text: string) => (out += out ? ` ${n < 0 ? '-' : '+'} ${text}` : `${n < 0 ? '-' : ''}${text}`);
  for (const [name, n] of Object.entries(a.of)) add(n, Math.abs(n) === 1 ? name : `${name}*${short(Math.abs(n))}`);
  if (a.plus) add(a.plus, short(Math.abs(a.plus)));
  return out;
}

/** The way it is kept. One with only numbers in it stays as it was typed. */
function tidy(text: string, readPart: ReadPart): string | null {
  const a = linearOf(text, readPart);
  if (a) return isConstant(a) ? text : join(a);
  const f = parse(text, readPart);
  // Without anything to look at, it has to come to a number.
  return f && canWrite(f) && (looksAt(f).length || Number.isFinite(work(f, () => undefined))) ? asKept(f) : null;
}

/** What was typed into a cell. Null when it is blank, undefined when it can't be read. `keyOf` finds a column by its name. */
export function readEntry(text: string, keyOf: (name: string) => string | undefined = () => undefined): Entry | null | undefined {
  const t = squash(text);
  if (!t) return null;
  const n = toAmount(t);
  if (n !== null) return n;
  // What is in brackets is a name, which can have any signs in it.
  const f = t
    .replace(/^=\s*/, '')
    .split(/(\[[^\]]*\])/)
    .map((part, i) => (i % 2 ? part : part.replace(/\$/g, '').replace(/(\d),(?=\d{3}(?!\d))/g, '$1')))
    .join('')
    // "last year + 3%" is 3% more, not 3 cents.
    .replace(/^([a-z\d ]*[a-z][a-z\d ]*?) ?([+-]) ?(\d+\.?\d*)%$/i, '$1*(1$2$3%)');
  return tidy(f, words(keyOf)) ?? undefined;
}

/** The first name in brackets that no column has, for when a formula can't be read. */
export const unknownIn = (text: string, keyOf: (name: string) => string | undefined): string | undefined =>
  [...text.matchAll(new RegExp(COLUMN, 'g'))].map((m) => squash(m[1])).find((name) => !keyOf(name));

/** What it looks like in the box where it is typed. */
export function writeEntry(e: Entry | null | undefined, nameOf?: (key: string) => string): string {
  if (e === null || e === undefined) return '';
  if (typeof e === 'number') return short(e);
  const f = nameOf && looksAround(e) ? formulaOf(e) : null;
  return `=${f ? write(f, inWords(nameOf!)) : e}`;
}

/**
 * What it means, in words: "Same as last year". Where it looks at other columns, `figure` says what they have, so that
 * the sum can be followed.
 */
export function describeEntry(e: Entry, figure?: (back: number, of: Of) => string): string {
  if (typeof e === 'number') return 'Typed in';
  const f = formulaOf(e);
  if (!f || !looksAt(f).length) return 'Worked out from the numbers you typed';
  if (looksAround(e)) {
    if (!figure) return 'Worked out from other columns';
    const numbers = write(f, { cell: (of, back) => figure(back, of), over: (is, _, from) => (is === 'sum' ? `${from + 1} months` : `the average of ${from} months`), space: ' ' });
    return numbers.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/ - /g, ' − ');
  }
  const said = write(f, { ...inWords((key) => key), over: (_, __, from) => `the average of the last ${from} months` }).replace(/\*/g, ' × ');
  return /^last (year|month)$|^\d+ \w+ ago$/.test(said) ? `Same as ${said}` : said[0].toUpperCase() + said.slice(1);
}

/** What it comes to. Undefined when that is blank, and NaN when it divides by nothing. */
export function result(e: Entry, look: Look): number | undefined {
  if (typeof e === 'number') return e;
  const f = formulaOf(e);
  return f ? work(f, look) : 0;
}

/** The same as a number, where a blank is nothing. */
export const worth = (e: Entry, look: Look): number => result(e, look) ?? 0;

/** The columns that it looks at, and from how many months back up to how many. */
export const lookedAt = (e: Entry) => (typeof e === 'string' ? looksAt(formulaOf(e) ?? number(0)) : []);
/** How many months back it looks at most. */
export const reachOf = (e: Entry) => Math.max(0, ...lookedAt(e).map((x) => x.from));
/** Whether the figure changes when others do. */
export const looksBack = (e: Entry) => lookedAt(e).length > 0;
/** Whether it looks at other columns than its own. */
export const looksAround = (e: Entry) => lookedAt(e).some((x) => x.of !== null);

export const looksAtKey = (e: Entry, key: string) => lookedAt(e).some((x) => x.of === key);

/** The entry with another key for a column that it looks at. */
export function withOtherKey(e: Entry, was: string, key: string): Entry {
  if (typeof e === 'number' || was === key || !looksAtKey(e, was)) return e;
  return write(formulaOf(e)!, inWords((k) => (k === was ? key : k)));
}

/**
 * A formula from a sheet's month row as an entry: cells higher up in its own column become "last year" and so on, cells
 * of columns that `keyAt` knows become those, and any other cell the number that it holds. Null when the tool can't
 * follow it, or when it is only about cells that it doesn't know. `top` is the first row with a month.
 */
export function entryFrom(formula: string, row: number, col: number, valueAt: (row: number, col: number) => number, keyAt?: (col: number) => string | undefined, top = 1): Entry | null {
  let others = false;
  const parts = sheetParts((r, c) => {
    const key = c === col ? null : r >= top ? keyAt?.(c) : undefined;
    if (key === null || key) return r < row || (key && r === row) ? cell(key, row - r) : null;
    others = true;
    return number(valueAt(r, c));
  });
  const f = formula.replace(/\s/g, '');
  const e = tidy(f, parts);
  return e === null || (others && !looksBack(e)) ? null : e;
}

/**
 * What a sheet's formula adds to some parts that stand in it as "{0}", "{1}" and so on. Columns that `keyAt` knows go by
 * their keys, and any other cell by the number that it holds. Null when it does more with those parts than adding them
 * and taking them off.
 */
export function besidesParts(formula: string, row: number, valueAt: (row: number, col: number) => number, keyAt: (col: number) => string | undefined): Entry | null {
  const cells = sheetParts((r, c) => (r === row && keyAt(c) ? cell(keyAt(c)!, 0) : number(valueAt(r, c))));
  const a = readLinear(formula, (text) => {
    const part = text.match(/^\{\d+\}/)?.[0];
    if (part) return { length: part.length, is: thing(part) };
    const found = cells(text);
    if (!found) return null;
    return { length: found.length, is: looksAt(found.is).length ? thing(asKept(found.is)) : constant(work(found.is, () => undefined) ?? 0) };
  });
  if (!a) return null;
  const others = Object.entries(a.of).filter(([name, n]) => !(name.startsWith('{') && Math.abs(n) === 1));
  if (others.some(([name]) => name.startsWith('{'))) return null;
  const rest: Linear = { of: Object.fromEntries(others), plus: a.plus };
  return isConstant(rest) ? rest.plus : join(rest);
}

/** The formula a sheet needs for it. `cellOf` gives the cell of so many months ago. Null when the sheet has no such column. */
export function formulaFor(e: Entry, cellOf: (back: number, of: Of) => string | undefined): string | null {
  if (typeof e === 'number') return short(e);
  const f = formulaOf(e);
  if (!f) return `=${e}`;
  let isKnown = true;
  const at = (of: Of, back: number) => {
    const found = cellOf(back, of);
    isKnown &&= !!found;
    return found ?? '';
  };
  // The name of another tab stands only once in front of a range.
  const range = (of: Of, from: number, to: number) => `${at(of, from)}:${at(of, to).replace(/^.*!/, '')}`;
  const text = write(f, { cell: at, over: (is, of, from, to) => `${is === 'sum' ? 'SUM' : 'AVERAGE'}(${range(of, from, to)})`, space: '', capitals: true });
  return isKnown ? `=${text}` : null;
}

/** Whether two entries say the same. Small numbers, such as a price or a rate, have to be closer to each other than amounts. */
export function sameEntry(a: Entry | null, b: Entry | null, by = 0.005): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < by;
  return typeof a === 'string' && typeof b === 'string' ? a.replace(/\s/g, '').toLowerCase() === b.replace(/\s/g, '').toLowerCase() : a === b;
}
