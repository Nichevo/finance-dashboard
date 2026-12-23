/** Reads the planning tab's formulas: which parts of one add up bank rows, and what the rest comes to. */
import type { Kind } from './statements';
import { colNumber } from './xlsx';

/** A part of a planning formula that adds up bank rows: SUMPRODUCT((categories = cell) * (months = cell) * amounts). */
export interface BankTerm {
  kind: Kind;
  /** The cell with the category name, and the one with the month. */
  category: { row: number; col: number };
  month: { row: number; col: number };
}

/** Finds the bank terms in a formula. `from` turns a column of the bank tab into its table. */
export function bankTerms(f: string, tab: string, kindOf: (col: number) => Kind | undefined): { at: number; length: number; term: BankTerm }[] {
  const t = `(?:'?${tab.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'?!)`;
  const range = `${t}\\$?([A-Z]+)\\$?\\d+:\\$?[A-Z]+\\$?\\d+`;
  const cell = '\\$?([A-Z]+)\\$?(\\d+)';
  const re = new RegExp(`SUMPRODUCT\\(\\(${range}=${cell}\\)\\*\\(${range}=${cell}\\)\\*${range}\\)`, 'gi');
  return [...f.matchAll(re)].flatMap((m) => {
    const kind = kindOf(colNumber(m[1].toUpperCase()));
    if (!kind) return [];
    return [{
      at: m.index,
      length: m[0].length,
      term: {
        kind,
        category: { col: colNumber(m[2].toUpperCase()), row: Number(m[3]) },
        month: { col: colNumber(m[5].toUpperCase()), row: Number(m[6]) },
      },
    }];
  });
}

/** Adds and subtracts numbers and cells. Null when the formula does anything else. */
export function evaluate(formula: string, cell: (row: number, col: number) => number): number | null {
  const parts = formula.replace(/\s/g, '').match(/\$?[A-Z]{1,3}\$?\d+|\d+\.?\d*(?:E[+-]?\d+)?|[-+()]|./gi) ?? [];
  let i = 0;
  const one = (): number | null => {
    const p = parts[i++];
    if (p === undefined) return null;
    if (p === '-' || p === '+') {
      const v = one();
      return v === null ? null : p === '-' ? -v : v;
    }
    if (p === '(') {
      const v = sum();
      return parts[i++] === ')' ? v : null;
    }
    if (/^\d/.test(p)) return Number(p);
    const m = p.match(/^\$?([A-Z]{1,3})\$?(\d+)$/i);
    return m ? cell(Number(m[2]), colNumber(m[1].toUpperCase())) : null;
  };
  const sum = (): number | null => {
    let v = one();
    while (v !== null && (parts[i] === '+' || parts[i] === '-')) {
      const op = parts[i++];
      const next = one();
      v = next === null ? null : op === '-' ? v - next : v + next;
    }
    return v;
  };
  const v = sum();
  return i === parts.length ? v : null;
}

/** What a planning formula adds to its bank parts. Null when it does more with them than adding and subtracting. */
export function besidesBank(formula: string, terms: { at: number; length: number }[], cell: (row: number, col: number) => number): number | null {
  let rest = '';
  let from = 0;
  for (const t of terms) {
    rest += `${formula.slice(from, t.at)}0`;
    from = t.at + t.length;
  }
  return evaluate(rest + formula.slice(from), cell);
}
