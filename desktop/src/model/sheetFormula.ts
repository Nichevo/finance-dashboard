/** Reads the formulas of a sheet, such as "=IF(B4>$B$3,Planning!K7*(1+K$2),0)", into parts that can be worked out. */
import { colLetters, colNumber } from './xlsx';

/** Why something has no value, the way that a sheet says it: "#DIV/0!". */
export class Fault {
  constructor(readonly name: string) {}
}

/** What one cell can have. An empty one has null. */
export type One = number | string | boolean | null | Fault;

export type Sign = '+' | '-' | '*' | '/' | '^' | '&' | '=' | '<>' | '<' | '>' | '<=' | '>=';

export type Part =
  | { is: 'value'; v: One }
  /** Rows and columns are counted from 1. */
  | { is: 'cell'; tab?: string; row: number; col: number }
  /** A range that goes on to the end of the tab has Infinity there. */
  | { is: 'range'; tab?: string; top: number; left: number; bottom: number; right: number }
  | { is: 'sign'; sign: Sign; a: Part; b: Part }
  | { is: 'minus' | 'percent'; a: Part }
  | { is: 'call'; name: string; parts: Part[] }
  /** A name that LET gives to something. */
  | { is: 'name'; name: string }
  | { is: 'list'; rows: Part[][] }
  /** Nothing between two commas. */
  | { is: 'nothing' };

/** What is wrong with a formula, in words for the person who typed it. */
export class NotAFormula extends Error {}

const FAULTS = /^#(?:DIV\/0!|N\/A|NAME\?|NULL!|NUM!|REF!|VALUE!|ERROR!)/i;
const SPACE = /^\s+/;
const TAB = /^(?:'((?:[^']|'')+)'|([A-Za-z_][\w.]*))!/;
const CELL = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})(?![\w(.])/;
const COLUMN = /^\$?([A-Za-z]{1,3})(?![\w(.$])/;
const ROW = /^\$?(\d{1,7})(?![\w(.])/;

/** From the ones that are worked out last to the ones that come first. */
const SIGNS: RegExp[] = [/^(<>|<=|>=|=|<|>)/, /^&/, /^[+-]/, /^[*/]/, /^\^/];

/** Reads a formula with or without its "=". */
export function readFormula(text: string): Part {
  let rest = text.replace(/^\s*=/, '').replace(SPACE, '');
  const take = (what: RegExp) => {
    const m = rest.match(what);
    if (m) rest = rest.slice(m[0].length).replace(SPACE, '');
    return m;
  };
  /** The corner of a range: a cell, a whole column or a whole row. */
  const corner = (): { row?: number; col?: number } | null => {
    const cell = take(CELL);
    if (cell) return { col: colNumber(cell[1].toUpperCase()), row: Number(cell[2]) };
    const col = take(COLUMN);
    if (col) return { col: colNumber(col[1].toUpperCase()) };
    const row = take(ROW);
    return row ? { row: Number(row[1]) } : null;
  };
  const place = (): Part | null => {
    const before = rest;
    const name = take(TAB);
    const tab = name ? { tab: name[1]?.replace(/''/g, "'") ?? name[2] } : {};
    if (name && take(/^#REF!/i)) return { is: 'value', v: new Fault('#REF!') };
    const a = corner();
    if (a && take(/^:/)) {
      const b = corner();
      if (!b) throw new NotAFormula('A range needs a cell on both sides of its colon, such as A1:A10.');
      const [rows, cols] = [[a.row, b.row], [a.col, b.col]].map((ends) => ends.filter((n) => n !== undefined));
      return { is: 'range', ...tab, top: rows.length ? Math.min(...rows) : 1, bottom: rows.length === 2 ? Math.max(...rows) : Infinity, left: cols.length ? Math.min(...cols) : 1, right: cols.length === 2 ? Math.max(...cols) : Infinity };
    }
    if (a?.row !== undefined && a.col !== undefined) return { is: 'cell', ...tab, row: a.row, col: a.col };
    if (name) throw new NotAFormula(`There is no cell behind ${name[0]}`);
    rest = before;
    return null;
  };
  const list = (end: RegExp, between: RegExp): Part[] => {
    const parts: Part[] = [];
    if (take(end)) return parts;
    for (;;) {
      parts.push(/^[,;)}]/.test(rest) ? { is: 'nothing' } : joined(0));
      if (take(end)) return parts;
      if (!take(between)) throw new NotAFormula(rest ? `Something is missing before “${rest.slice(0, 12)}”.` : 'A bracket isn’t closed.');
    }
  };
  const single = (): Part => {
    const number = take(/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?![\w:.$])/i);
    if (number) return { is: 'value', v: Number(number[0]) };
    const words = take(/^"((?:[^"]|"")*)"/);
    if (words) return { is: 'value', v: words[1].replace(/""/g, '"') };
    const fault = take(FAULTS);
    if (fault) return { is: 'value', v: new Fault(fault[0].toUpperCase()) };
    if (take(/^\(/)) {
      const a = joined(0);
      if (!take(/^\)/)) throw new NotAFormula('A bracket isn’t closed.');
      return a;
    }
    if (take(/^\{/)) {
      const rows: Part[][] = [[]];
      do {
        rows[rows.length - 1].push(joined(0));
        const by = take(/^[,;]/);
        if (by?.[0] === ';') rows.push([]);
        if (!by && !/^\}/.test(rest)) throw new NotAFormula('A } is missing.');
      } while (!take(/^\}/));
      return { is: 'list', rows };
    }
    const call = take(/^([A-Za-z_][\w.]*)\(/);
    if (call) return { is: 'call', name: call[1].toUpperCase().replace(/^_XLFN\./, '').replace(/^_XLWS\./, ''), parts: list(/^\)/, /^[,;]/) };
    const at = place();
    if (at) return at;
    const word = take(/^[A-Za-z_][\w.]*/);
    if (word) return /^(true|false)$/i.test(word[0]) ? { is: 'value', v: /^true$/i.test(word[0]) } : { is: 'name', name: word[0].toLowerCase() };
    throw new NotAFormula(rest ? `“${rest.slice(0, 12)}” isn’t expected there.` : 'Something is missing at the end.');
  };
  const signed = (): Part => {
    if (take(/^-/)) return { is: 'minus', a: signed() };
    if (take(/^\+/)) return signed();
    let a = single();
    while (take(/^%/)) a = { is: 'percent', a };
    return a;
  };
  /** Things with signs between them, from left to right. */
  const joined = (level: number): Part => {
    if (level === SIGNS.length) return signed();
    let a = joined(level + 1);
    for (let m = take(SIGNS[level]); m; m = take(SIGNS[level])) a = { is: 'sign', sign: m[0] as Sign, a, b: joined(level + 1) };
    return a;
  };
  if (!rest) throw new NotAFormula('There is nothing behind the “=”.');
  const all = joined(0);
  if (rest) throw new NotAFormula(rest[0] === ')' ? 'There is a bracket too many.' : `A sign is missing before “${rest.slice(0, 12)}”.`);
  return all;
}

/** Every part of a formula, from the outside in. */
export function* partsOf(p: Part): Generator<Part> {
  yield p;
  if (p.is === 'sign') yield* both(p.a, p.b);
  else if (p.is === 'minus' || p.is === 'percent') yield* partsOf(p.a);
  else if (p.is === 'call') yield* both(...p.parts);
  else if (p.is === 'list') for (const row of p.rows) yield* both(...row);
}
function* both(...parts: Part[]): Generator<Part> {
  for (const p of parts) yield* partsOf(p);
}

/** "Later!B4", or "B4" in its own tab. */
export const cellName = (row: number, col: number) => `${colLetters(col)}${row}`;
