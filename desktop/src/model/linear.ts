/**
 * Simple formulas: numbers with + - * / % and brackets, around things that have a value of their own, such as a cell
 * or "last year". They all come down to a sum of those things, each times a number, and one number more.
 */
export interface Linear {
  /** How many times each thing counts: { B7: 1, C7: -1 } for B7-C7. */
  of: Record<string, number>;
  plus: number;
}

/** Reads the thing that the text starts with. Null when it doesn't start with one. */
export type ReadThing = (text: string) => { length: number; is: Linear } | null;

export const constant = (plus: number): Linear => ({ of: {}, plus });
export const thing = (name: string): Linear => ({ of: { [name]: 1 }, plus: 0 });
export const isConstant = (a: Linear) => Object.keys(a.of).length === 0;

/** a + b times n. */
export function plus(a: Linear, b: Linear, n = 1): Linear {
  const of = { ...a.of };
  for (const [k, v] of Object.entries(b.of)) {
    const sum = (of[k] ?? 0) + v * n;
    if (sum) of[k] = sum;
    else delete of[k];
  }
  return { of, plus: a.plus + b.plus * n };
}

const times = (a: Linear, n: number) => plus(constant(0), a, n);

/** What a formula comes down to. Null when it does anything else, such as dividing by a cell. */
export function readLinear(text: string, readThing: ReadThing): Linear | null {
  let rest = text.trimStart();
  const skip = (n: number) => (rest = rest.slice(n).trimStart());
  const next = (signs: string) => (rest && signs.includes(rest[0]) ? rest[0] : '');

  const one = (): Linear | null => {
    const sign = next('+-');
    if (sign) {
      skip(1);
      const a = one();
      return a && (sign === '-' ? times(a, -1) : a);
    }
    let a: Linear | null;
    // Things come first, because one can start with a number, such as "2 years ago".
    const found = readThing(rest);
    const number = rest.match(/^(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?/i);
    if (found) {
      a = found.is;
      skip(found.length);
    } else if (number) {
      a = constant(Number(number[0]));
      skip(number[0].length);
    } else if (next('(')) {
      skip(1);
      a = sum();
      if (!next(')')) return null;
      skip(1);
    } else return null;
    while (a && next('%')) {
      skip(1);
      a = times(a, 0.01);
    }
    return a;
  };
  const product = (): Linear | null => {
    let a = one();
    while (a && next('*/')) {
      const by = next('/');
      skip(1);
      const b = one();
      if (!b) return null;
      if (by) a = isConstant(b) && b.plus ? times(a, 1 / b.plus) : null;
      else a = isConstant(b) ? times(a, b.plus) : isConstant(a) ? times(b, a.plus) : null;
    }
    return a;
  };
  const sum = (): Linear | null => {
    let a = product();
    while (a && next('+-')) {
      const n = next('-') ? -1 : 1;
      skip(1);
      const b = product();
      a = b && plus(a, b, n);
    }
    return a;
  };
  const all = sum();
  return rest ? null : all;
}
