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

/** A planning formula with "{0}", "{1}" and so on in place of its bank parts. */
export function withoutBank(formula: string, terms: { at: number; length: number }[]): string {
  let rest = '';
  let from = 0;
  terms.forEach((t, i) => {
    rest += `${formula.slice(from, t.at)}{${i}}`;
    from = t.at + t.length;
  });
  return rest + formula.slice(from);
}
