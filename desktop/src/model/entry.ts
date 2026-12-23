/**
 * What can be entered for a month ahead: a number, or a short formula such as "17.5*2*4", "last year*1.03" or
 * "average 12". Formulas are kept without the "=", and they are the ones that people fill their months ahead with.
 */
import { constant, isConstant, readLinear, thing, type Linear, type ReadThing } from './linear';
import { squash, toAmount } from './text';
import { colNumber } from './xlsx';

export type Entry = number | string;

/** The figure of so many months ago, or the average of so many months before this one. */
const ago = (n: number) => thing(`ago ${n}`);
const average = (n: number) => thing(`average ${n}`);
const partOf = (name: string): ['ago' | 'average', number] => {
  const [what, n] = name.split(' ');
  return [what as 'ago' | 'average', Number(n)];
};

const WORDS = /^(?:last (year|month)|(\d+) (year|month)s? ago|(?:average|avg)(?: of)?(?: the)?(?: last)? (\d+)(?: months?)?)(?![a-z\d])/i;

const readWords: ReadThing = (text) => {
  const m = text.match(WORDS);
  if (!m) return null;
  const n = m[4] ? Number(m[4]) : Number(m[2] ?? 1) * ((m[1] ?? m[3]).toLowerCase() === 'year' ? 12 : 1);
  return n ? { length: m[0].length, is: m[4] ? average(n) : ago(n) } : null;
};

const short = (n: number) => String(Number(n.toPrecision(12)));

function wordsFor(name: string): string {
  const [what, n] = partOf(name);
  if (what === 'average') return `average ${n}`;
  if (n % 12) return n === 1 ? 'last month' : `${n} months ago`;
  return n === 12 ? 'last year' : `${n / 12} years ago`;
}

/** Joins the parts of a formula, each written by `write`. */
function join(a: Linear, write: (name: string) => string, space: string): string {
  let out = '';
  const add = (n: number, text: string) => (out += out ? `${space}${n < 0 ? '-' : '+'}${space}${text}` : `${n < 0 ? '-' : ''}${text}`);
  for (const [name, n] of Object.entries(a.of)) add(n, Math.abs(n) === 1 ? write(name) : `${write(name)}*${short(Math.abs(n))}`);
  if (a.plus) add(a.plus, short(Math.abs(a.plus)));
  return out;
}

const linearOf = (e: string) => readLinear(e, readWords);

/** A formula the way the tool writes it. One with only numbers in it stays as it was typed. */
const tidy = (a: Linear, typed: string): Entry => (isConstant(a) ? typed : join(a, wordsFor, ' '));

/** What was typed into a cell. Null when it is blank, undefined when it can't be read. */
export function readEntry(text: string): Entry | null | undefined {
  const t = squash(text);
  if (!t) return null;
  const n = toAmount(t);
  if (n !== null) return n;
  const f = t
    .replace(/^=\s*/, '')
    .replace(/\$/g, '')
    .replace(/(\d),(?=\d{3})/g, '$1')
    // "last year + 3%" is 3% more, not 3 cents.
    .replace(/^([a-z\d ]*[a-z][a-z\d ]*?) ?([+-]) ?(\d+\.?\d*)%$/i, '$1*(1$2$3%)');
  const a = linearOf(f);
  return a ? tidy(a, f) : undefined;
}

/** What it looks like in the box where it is typed. */
export const writeEntry = (e: Entry | null | undefined) => (e === null || e === undefined ? '' : typeof e === 'number' ? short(e) : `=${e}`);

/** What it means, in words: "Same as last year". */
export function describeEntry(e: Entry): string {
  if (typeof e === 'number') return 'Typed in';
  const a = linearOf(e);
  if (!a || isConstant(a)) return 'Worked out from the numbers you typed';
  const said = join(a, (name) => {
    const [what, n] = partOf(name);
    return what === 'average' ? `the average of the last ${n} months` : wordsFor(name);
  }, ' ').replace(/\*/g, ' × ');
  return /^last (year|month)$|^\d+ \w+ ago$/.test(said) ? `Same as ${said}` : said[0].toUpperCase() + said.slice(1);
}

/** The figures an entry looks back at: those of so many months ago, or of all of the last so many months. */
export type LookBack = (what: 'ago' | 'average', n: number) => number;

export function worth(e: Entry, look: LookBack): number {
  if (typeof e === 'number') return e;
  const a = linearOf(e);
  return a ? Object.entries(a.of).reduce((sum, [name, n]) => sum + n * look(...partOf(name)), a.plus) : 0;
}

/** How many months back it looks at most. */
export const reachOf = (e: Entry) => (typeof e === 'string' ? Math.max(0, ...Object.keys(linearOf(e)?.of ?? {}).map((name) => partOf(name)[1])) : 0);

/** Whether the figure changes when earlier ones do. */
export const looksBack = (e: Entry) => reachOf(e) > 0;

const CELL = /^\$?([A-Z]{1,3})\$?(\d+)(?![\w(:])/i;
const FUNCTION = /^(SUM|AVERAGE)\(([^()]*)\)/i;
const RANGE = /^\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/i;

/**
 * A formula from a sheet's month row as an entry: cells higher up in its own column become "last year" and so on, and
 * other cells the number they hold. Null when the tool can't follow it, or when nothing in it is the column's own.
 */
export function entryFrom(formula: string, row: number, col: number, number: (row: number, col: number) => number): Entry | null {
  let others = false;
  const cell = (r: number, c: number) => {
    if (c === col) return r < row ? ago(row - r) : null;
    others = true;
    return constant(number(r, c));
  };
  const f = formula.replace(/\s/g, '');
  const a = readLinear(f, (text) => {
    const one = text.match(CELL);
    if (one) {
      const is = cell(Number(one[2]), colNumber(one[1].toUpperCase()));
      return is && { length: one[0].length, is };
    }
    const fn = text.match(FUNCTION);
    const range = fn?.[2].match(RANGE);
    if (!fn || !range) return null;
    const [r1, c1] = [Number(range[2]), colNumber(range[1].toUpperCase())];
    const [r2, c2] = range[3] ? [Number(range[4]), colNumber(range[3].toUpperCase())] : [r1, c1];
    if (/^AVERAGE$/i.test(fn[1])) return c1 === col && c2 === col && r2 === row - 1 && r1 <= r2 ? { length: fn[0].length, is: average(row - r1) } : null;
    if (c1 <= col && c2 >= col) return null;
    others = true;
    let sum = 0;
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) sum += number(r, c);
    return { length: fn[0].length, is: constant(sum) };
  });
  return !a || (others && isConstant(a)) ? null : tidy(a, f);
}

/** The formula a sheet needs for it. `cell` gives the cell of so many months ago. */
export function formulaFor(e: Entry, cell: (n: number) => string): string {
  if (typeof e === 'number') return short(e);
  const a = linearOf(e);
  if (!a || isConstant(a)) return `=${e}`;
  return `=${join(a, (name) => {
    const [what, n] = partOf(name);
    return what === 'average' ? `AVERAGE(${cell(n)}:${cell(1)})` : cell(n);
  }, '')}`;
}

/** Whether two entries say the same. */
export const sameEntry = (a: Entry | null, b: Entry | null) =>
  typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 0.005 : typeof a === 'string' && typeof b === 'string' ? a.replace(/\s/g, '').toLowerCase() === b.replace(/\s/g, '').toLowerCase() : a === b;
