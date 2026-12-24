/**
 * Formulas that can look at other columns, the way a sheet's do, only with names in place of cells: "[price]*[units]/100"
 * for the same month, "[price] last month" for an earlier one, and "12 months of [units]" for all of them together. They
 * can choose as well, as in "if([balance] last month < 0, 50, 0)".
 */
import { colNumber } from './xlsx';

/** A column by its key, or null for the one that the formula is in. */
export type Of = string | null;

type Compare = '<' | '>' | '<=' | '>=' | '=' | '<>';

export type Formula =
  | { is: 'number'; text: string }
  | { is: 'blank' }
  /** The figure of so many months ago. 0 is the month that the formula is in. */
  | { is: 'cell'; of: Of; back: number }
  /** All months from `from` ago up to `to` ago. */
  | { is: 'sum' | 'average'; of: Of; from: number; to: number }
  | { is: 'minus' | 'percent' | 'brackets'; a: Formula }
  | { is: '+' | '-' | '*' | '/' | Compare; a: Formula; b: Formula }
  | { is: 'if' | 'min' | 'max'; parts: Formula[] };

/** Reads the cell or the words that the text starts with. Null when it doesn't start with any. */
export type ReadPart = (text: string) => { length: number; is: Formula } | null;

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/** A number as a part of a formula. */
export const number = (n: number): Formula => (n < 0 ? { is: 'brackets', a: { is: 'minus', a: number(-n) } } : { is: 'number', text: String(Number(n.toPrecision(12))) });

/** Adds these up, with one number for all of the numbers among them. In brackets, so that it can stand anywhere in a formula. */
export function sumOf(parts: Formula[]): Formula {
  const some = parts.filter((p) => looksAt(p).length);
  const rest = parts.reduce((n, p) => (some.includes(p) ? n : n + (work(p, () => undefined) ?? 0)), 0);
  if (rest || !some.length) some.push(number(rest));
  const all = some.reduce((a, b) => ({ is: '+', a, b }));
  return some.length > 1 ? { is: 'brackets', a: all } : all;
}

/** Null when it does something else than the tool knows. */
export function parse(text: string, readPart: ReadPart): Formula | null {
  let rest = text.trimStart();
  const take = (what: RegExp): string | undefined => {
    const found = rest.match(what)?.[0];
    if (found) rest = rest.slice(found.length).trimStart();
    return found;
  };
  /** Some things with signs between them, from left to right. */
  const joined = (one: () => Formula | null, signs: RegExp) => (): Formula | null => {
    let a = one();
    for (let sign = a && take(signs); a && sign; sign = take(signs)) {
      const b = one();
      a = b && ({ is: sign, a, b } as Formula);
    }
    return a;
  };
  const choice = (is: 'if' | 'min' | 'max'): Formula | null => {
    const parts: Formula[] = [];
    do {
      const part = any();
      if (!part) return null;
      parts.push(part);
    } while (take(/^,/));
    const isWhole = take(/^\)/) && (is !== 'if' || parts.length === 2 || parts.length === 3);
    return isWhole ? { is, parts } : null;
  };
  const inBrackets = (): Formula | null => {
    const a = any();
    return a && take(/^\)/) ? { is: 'brackets', a } : null;
  };
  const single = (): Formula | null => {
    if (take(/^\+/)) return single();
    if (take(/^-/)) {
      const a = single();
      return a && { is: 'minus', a };
    }
    const found = readPart(rest);
    let a: Formula | null = null;
    // Words come first, because they can start with a number, such as "2 years ago".
    if (found) {
      a = found.is;
      rest = rest.slice(found.length).trimStart();
    } else {
      const text = take(/^(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?/i);
      const name = text ? undefined : take(/^(?:if|min|max)\s*\(/i);
      if (text) a = { is: 'number', text };
      else if (name) a = choice(name.replace(/\W/g, '').toLowerCase() as 'if');
      else if (take(/^""/)) a = { is: 'blank' };
      else if (take(/^\(/)) a = inBrackets();
    }
    while (a && take(/^%/)) a = { is: 'percent', a };
    return a;
  };
  const any: () => Formula | null = joined(joined(joined(single, /^[*/]/), /^[+-]/), /^(?:<=|>=|<>|[<>=])/);
  const all = any();
  return rest ? null : all;
}

/** The columns that it looks at, and how many months back. */
export function looksAt(f: Formula): { of: Of; from: number; to: number }[] {
  if (f.is === 'cell') return [{ of: f.of, from: f.back, to: f.back }];
  if (f.is === 'sum' || f.is === 'average') return [f];
  if ('parts' in f) return f.parts.flatMap(looksAt);
  return 'b' in f ? [...looksAt(f.a), ...looksAt(f.b)] : 'a' in f ? looksAt(f.a) : [];
}

/** What a column had so many months ago. Undefined when that is blank. */
export type Look = (back: number, of: Of) => number | undefined;

const COMPARE: Record<Compare, (a: number, b: number) => boolean> = { '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b, '=': (a, b) => a === b, '<>': (a, b) => a !== b };

/** What it comes to. Undefined when that is blank, and NaN when it divides by nothing. */
export function work(f: Formula, look: Look): number | undefined {
  /** A blank counts as nothing in a sum. */
  const of = (x: Formula) => work(x, look) ?? 0;
  const some = (all: Formula[]) => all.map((x) => work(x, look)).filter((n) => n !== undefined);
  switch (f.is) {
    case 'number':
      return Number(f.text);
    case 'blank':
      return undefined;
    case 'cell':
      return look(f.back, f.of);
    case 'sum':
    case 'average': {
      const all = range(f.to, f.from).map((back) => look(back, f.of)).filter((n) => n !== undefined);
      const sum = all.reduce((a, b) => a + b, 0);
      return f.is === 'sum' || !all.length ? sum : sum / all.length;
    }
    case 'brackets':
      return work(f.a, look);
    case 'minus':
      return -of(f.a);
    case 'percent':
      return of(f.a) / 100;
    case '+':
      return of(f.a) + of(f.b);
    case '-':
      return of(f.a) - of(f.b);
    case '*':
      return of(f.a) * of(f.b);
    case '/':
      return of(f.b) ? of(f.a) / of(f.b) : NaN;
    case 'min':
      return Math.min(...some(f.parts));
    case 'max':
      return Math.max(...some(f.parts));
    case 'if': {
      const test = of(f.parts[0]);
      if (Number.isNaN(test)) return NaN;
      return f.parts[test ? 1 : 2] ? work(f.parts[test ? 1 : 2], look) : 0;
    }
    default: {
      const [a, b] = [work(f.a, look), work(f.b, look)];
      if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
      // Only a blank is the same as "", so 0 isn't.
      if (f.a.is === 'blank' || f.b.is === 'blank') return Number((a === b) === (f.is === '='));
      return Number(COMPARE[f.is](a ?? 0, b ?? 0));
    }
  }
}

export interface Writing {
  cell: (of: Of, back: number) => string;
  /** All of these months together. */
  over: (is: 'sum' | 'average', of: Of, from: number, to: number) => string;
  /** What stands around the signs that aren't * or /. */
  space: string;
  /** For the sheet, functions have capitals. */
  capitals?: boolean;
}

export function write(f: Formula, how: Writing): string {
  const of = (x: Formula) => write(x, how);
  switch (f.is) {
    case 'number':
      return f.text;
    case 'blank':
      return '""';
    case 'cell':
      return how.cell(f.of, f.back);
    case 'sum':
    case 'average':
      return how.over(f.is, f.of, f.from, f.to);
    case 'brackets':
      return `(${of(f.a)})`;
    case 'minus':
      return `-${of(f.a)}`;
    case 'percent':
      return `${of(f.a)}%`;
    case 'if':
    case 'min':
    case 'max':
      return `${how.capitals ? f.is.toUpperCase() : f.is}(${f.parts.map(of).join(`,${how.space}`)})`;
    case '*':
    case '/':
      return `${of(f.a)}${f.is}${of(f.b)}`;
    default:
      return `${of(f.a)}${how.space}${f.is}${how.space}${of(f.b)}`;
  }
}

/** Brackets around all of it say nothing. */
export const bare = (f: Formula): Formula => (f.is === 'brackets' ? bare(f.a) : f);

const CELL = /^\$?([A-Z]{1,3})\$?(\d+)(?![\w(:!])/i;
const FUNCTION = /^(SUM|AVERAGE)\(([^()]*)\)/i;
const RANGE = /^\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/i;

/** Reads the cells of a sheet's formula. `cellAt` says what stands in one, or null when the tool can't look there. */
export function sheetParts(cellAt: (row: number, col: number) => Formula | null): ReadPart {
  return (text) => {
    const one = text.match(CELL);
    if (one) {
      const is = cellAt(Number(one[2]), colNumber(one[1].toUpperCase()));
      return is && { length: one[0].length, is };
    }
    const fn = text.match(FUNCTION);
    if (!fn) return null;
    const isSum = /^SUM$/i.test(fn[1]);
    const parts: Formula[] = [];
    for (const part of fn[2].split(',')) {
      const m = part.trim().match(RANGE);
      if (!m) return null;
      const [r1, c1] = [Number(m[2]), colNumber(m[1].toUpperCase())];
      const [r2, c2] = m[3] ? [Number(m[4]), colNumber(m[3].toUpperCase())] : [r1, c1];
      const [first, last] = [cellAt(r1, c1), cellAt(r2, c1)];
      if (c1 === c2 && r2 > r1 && first?.is === 'cell' && last?.is === 'cell') parts.push({ is: isSum ? 'sum' : 'average', of: first.of, from: first.back, to: last.back });
      else {
        const cells = range(r1, r2).flatMap((r) => range(c1, c2).map((c) => cellAt(r, c)));
        if (!isSum || !cells.length || cells.some((c) => !c)) return null;
        parts.push(...(cells as Formula[]));
      }
    }
    return isSum || parts.length === 1 ? { length: fn[0].length, is: sumOf(parts) } : null;
  };
}
