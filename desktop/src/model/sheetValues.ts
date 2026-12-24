/** How a sheet takes one kind of value for another, and which of two comes first. The way that Google Sheets does it. */
import { fromDmy, fromYmd, toSerial } from './dates';
import { Fault, type One } from './sheetFormula';

/** Cells that are next to each other, row by row. */
export interface Block {
  rows: number;
  cols: number;
  cells: One[];
}
export type Value = One | Block;

export const isBlock = (v: Value): v is Block => typeof v === 'object' && v !== null && !(v instanceof Fault);

export const VALUE = new Fault('#VALUE!');
export const DIV = new Fault('#DIV/0!');
export const NA = new Fault('#N/A');
export const REF = new Fault('#REF!');
export const NUM = new Fault('#NUM!');
export const NAME = new Fault('#NAME?');

/** What a text comes to as a number, or null: "1,234.50", "$5", "4%", "31/12/2026", "2026-12-31" and "31/12/2026 14:30". */
export function numberIn(text: string): number | null {
  const t = text.trim();
  const m = t.match(/^([+-]?)\$?((?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d*)?(?:e[+-]?\d+)?)(%?)$/i);
  if (m && /\d/.test(m[2])) return (m[1] === '-' ? -1 : 1) * (Number(m[2].replace(/,/g, '')) / (m[3] ? 100 : 1));
  const [, date, h, min, s = '0'] = t.match(/^(\S+?)(?:\s+(\d{1,2}):(\d\d)(?::(\d\d))?)?$/) ?? [];
  const day = date && !/^\d+$/.test(date) ? (fromYmd(date) ?? fromDmy(date)) : null;
  return day ? toSerial(day) + (h ? (Number(h) * 3600 + Number(min) * 60 + Number(s)) / 86400 : 0) : null;
}

export function asNumber(v: One): number | Fault {
  if (typeof v === 'number') return v;
  if (v === null || v === '') return 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v instanceof Fault ? v : (numberIn(v) ?? VALUE);
}

export function asText(v: One): string | Fault {
  if (v === null) return '';
  if (typeof v === 'string' || v instanceof Fault) return v;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(Number(v.toPrecision(15)));
}

export function asTruth(v: One): boolean | Fault {
  if (typeof v === 'boolean' || v instanceof Fault) return v;
  if (typeof v !== 'string') return !!v;
  return /^true$/i.test(v) ? true : /^false$/i.test(v) || v === '' ? false : VALUE;
}

const kind = (v: One) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);

/** Below zero when the first one comes before the second. Numbers come before words, and an empty cell is like nothing of the other's kind. */
export function order(a: One, b: One): number {
  if (typeof a === 'number' && typeof b === 'number') {
    const d = a - b;
    // Google leaves out differences that are only there because of how a computer keeps numbers.
    return Math.abs(d) <= 1e-15 * Math.max(Math.abs(a), Math.abs(b)) ? 0 : d;
  }
  const empty = (other: One) => (typeof other === 'string' ? '' : typeof other === 'boolean' ? false : 0);
  const [x, y] = [a ?? empty(b), b ?? empty(a)];
  if (kind(x) !== kind(y)) return kind(x) - kind(y);
  if (typeof x === 'string' && typeof y === 'string') {
    const [s, t] = [x.toLowerCase(), y.toLowerCase()];
    return s < t ? -1 : s > t ? 1 : 0;
  }
  return typeof x === 'number' && typeof y === 'number' ? order(x, y) : Number(x) - Number(y);
}

/** What SUMIFS and the like look for: 5, "food", ">=5", "<>food", "f*". */
export function lookFor(what: One): (v: One) => boolean {
  if (what instanceof Fault) return () => false;
  if (typeof what !== 'string') return (v) => typeof v === typeof (what ?? 0) && order(v, what) === 0;
  const [, sign = '', rest] = what.match(/^(<>|<=|>=|=|<|>)?([\s\S]*)$/)!;
  const n = numberIn(rest);
  if (sign && !/^(<>|=)$/.test(sign)) {
    const to: One = n ?? rest;
    return (v) => {
      if (v === null || typeof v !== typeof to) return false;
      const d = order(v, to);
      return sign === '<' ? d < 0 : sign === '>' ? d > 0 : sign === '<=' ? d <= 0 : d >= 0;
    };
  }
  let is: (v: One) => boolean;
  if (rest === '') is = (v) => v === null || v === '';
  else if (n !== null) is = (v) => (typeof v === 'number' ? order(v, n) === 0 : typeof v === 'string' && numberIn(v) === n);
  else {
    const like = new RegExp(`^${rest.replace(/~([*?~])|([*?])|[.+^${}()|[\]\\]/g, (c, plain: string, any: string) => (plain ? `\\${plain}` : any === '*' ? '[\\s\\S]*' : any === '?' ? '[\\s\\S]' : `\\${c}`))}$`, 'i');
    is = (v) => typeof v === 'string' && like.test(v);
  }
  return sign === '<>' ? (v) => !is(v) : is;
}
