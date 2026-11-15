/**
 * Tiny formula language used in the AppConfig tab: field keys and numbers
 * joined by + and -, for example "housing - principal - housing_share".
 */
const TOKEN = /\s*([+-])?\s*([A-Za-z_][A-Za-z0-9_.:]*|\d+(?:\.\d+)?)/y;

export interface Term {
  sign: 1 | -1;
  key?: string;
  value?: number;
}

export function parseFormula(formula: string): Term[] {
  const terms: Term[] = [];
  TOKEN.lastIndex = 0;
  const s = formula.trim();
  let first = true;
  while (TOKEN.lastIndex < s.length) {
    const start = TOKEN.lastIndex;
    const m = TOKEN.exec(s);
    if (!m || (!first && !m[1])) throw new Error(`Can't read formula "${formula}" near "${s.slice(start)}"`);
    const sign = m[1] === '-' ? -1 : 1;
    const tok = m[2];
    terms.push(/^\d/.test(tok) ? { sign, value: Number(tok) } : { sign, key: tok });
    first = false;
  }
  return terms;
}

export function formulaKeys(formula: string): string[] {
  return parseFormula(formula).flatMap((t) => (t.key ? [t.key] : []));
}

export function evalFormula(formula: string, get: (key: string) => number): number {
  return parseFormula(formula).reduce((s, t) => s + t.sign * (t.key ? get(t.key) : (t.value ?? 0)), 0);
}
