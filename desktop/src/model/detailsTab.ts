/**
 * Finds the planning tab's columns that no total counts: the ones that say more about a category, such as the units and
 * the prices behind a bill, and what is bought as groceries. They stand among the plan's own columns, or the formulas of
 * those look at them.
 *
 * Nothing about the sheet's layout is written down here either. A column belongs to the category that it folds away
 * under, or else to one that its formulas have to do with, or else to the one beside it.
 */
import type { Detail, PlanColumn } from './book';
import { looksAt, parse, sheetParts, type Formula } from './formula';
import type { PlanSheet } from './holdingsTab';
import { columnKey } from './planColumns';
import { catKey, squash } from './text';
import { colNumber, type Grid } from './xlsx';

interface Options extends PlanSheet {
  /** Columns of the plan that have figures of their own, by column number. The others are totals and notes. */
  categories: ReadonlySet<number>;
  /** Columns that something else has read already. */
  taken: ReadonlySet<number>;
}

const CELLS = /(?<![\w!'])\$?([A-Z]{1,3})\$?(\d+)(?![\w(!])/g;

/** By column number, from left to right. */
export function readDetails({ grid, nameRow, monthCol, months, over, keys, categories, taken }: Options): Map<number, PlanColumn> {
  const rows = [...months.keys()];
  const nameOf = (c: number) => squash(grid.text(nameRow, c));
  const near = rows.filter((r) => r > over - 12 && r <= over + 14);
  /** Other columns that a formula looks at in rows with a month. What adds up bank rows stands on another tab. */
  const lookedAt = (c: number) => {
    const found = new Set<number>();
    for (const r of near) {
      for (const m of grid.formula(r, c).matchAll(CELLS)) {
        const [col, row] = [colNumber(m[1]), Number(m[2])];
        if (col !== c && col !== monthCol && months.has(row)) found.add(col);
      }
    }
    return found;
  };
  const hasSome = (c: number) => rows.some((r) => grid.value(r, c));
  const canBe = (c: number) => c > monthCol && !keys.has(c) && !taken.has(c) && !!nameOf(c) && hasSome(c);

  // ---- which ones there are ----
  const last = Math.max(...keys.keys());
  const looks = new Map<number, Set<number>>();
  for (const c of keys.keys()) looks.set(c, lookedAt(c));
  const all = new Set<number>();
  const add = (c: number) => {
    if (all.has(c) || !canBe(c)) return;
    all.add(c);
    looks.set(c, lookedAt(c));
    looks.get(c)!.forEach(add);
  };
  for (let c = monthCol + 1; c < last; c++) add(c);
  for (const c of keys.keys()) looks.get(c)!.forEach(add);
  if (!all.size) return new Map();

  // ---- what they say more about ----
  const level = (c: number) => grid.folds.get(c) ?? 0;
  const links = new Map<number, Set<number>>();
  const link = (a: number, b: number) => links.set(a, (links.get(a) ?? new Set()).add(b));
  for (const [a, others] of looks) for (const b of others) link(a, b), link(b, a);
  /** The nearest category that its formulas have to do with, by way of other details when it takes those. */
  const linked = (c: number): number | undefined => {
    const seen = new Set([c]);
    for (let step = [c]; step.length; ) {
      const next = step.flatMap((x) => [...(links.get(x) ?? [])]).filter((x) => !seen.has(x));
      const found = next.filter((x) => categories.has(x)).sort((a, b) => Math.abs(a - c) - Math.abs(b - c))[0];
      if (found) return found;
      next.forEach((x) => seen.add(x));
      step = [...new Set(next)].filter((x) => all.has(x));
    }
    return undefined;
  };
  const beside = (c: number, step: 1 | -1): number | undefined => {
    for (let x = c + step; x > monthCol && x <= last && level(x) >= level(c); x += step) if (categories.has(x) && level(x) === level(c)) return x;
    return undefined;
  };
  const parents = new Map<number, number | undefined>();
  const parentOf = (c: number): number | undefined => {
    if (parents.has(c)) return parents.get(c);
    let above = c - 1;
    while (above > monthCol && level(above) >= level(c)) above--;
    const folded = above <= monthCol ? undefined : all.has(above) ? parentOf(above) : categories.has(above) ? above : undefined;
    const parent = folded ?? linked(c) ?? beside(c, -1) ?? beside(c, 1);
    parents.set(c, parent);
    return parent;
  };

  // ---- what they are ----
  const taking = new Set(keys.values());
  const kinds = new Map<number, Detail['year']>();
  const out = new Map<number, PlanColumn>();
  for (const c of [...all].sort((a, b) => a - b)) {
    const filled = rows.filter((r) => (grid.value(r, c) ?? '') !== '');
    const isWords = filled.filter((r) => typeof grid.value(r, c) === 'string').length * 2 > filled.length;
    const base = columnKey(nameOf(c), isWords ? 'words' : 'typed');
    let n = 1;
    while (taking.has(n > 1 ? `${base} ${n}` : base)) n++;
    const key = n > 1 ? `${base} ${n}` : base;
    taking.add(key);
    const parent = parentOf(c);
    const under = parent === undefined ? undefined : keys.get(parent);
    // Two with the same name in one place need something to tell them apart.
    const same = [...out.values()].filter((x) => x.under === under && catKey(x.name.replace(/ \d+$/, '')) === catKey(nameOf(c))).length;
    const look = lookOf(grid, c, filled);
    kinds.set(c, look.sign === '%' ? 'average' : yearOf(grid, c, filled, months, over, kinds));
    out.set(c, {
      key, name: same ? `${nameOf(c)} ${same + 1}` : nameOf(c), income: false, holds: isWords ? 'words' : 'typed', ...(under ? { under } : {}),
      detail: { year: kinds.get(c)!, ...look },
    });
  }
  return out;
}

/** The way its numbers are written, going by the newest ones. */
function lookOf(grid: Grid, c: number, filled: number[]): Pick<Detail, 'sign' | 'digits'> {
  const rows = filled.filter((r) => grid.number(r, c) !== null).slice(-60);
  const times = new Map<string, number>();
  for (const r of rows) times.set(grid.format(r, c), (times.get(grid.format(r, c)) ?? 0) + 1);
  const format = [...times].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'General';
  const sign = format.includes('%') ? '%' : format.includes('$') ? '$' : undefined;
  const digits = format.match(/\.(0+)/)?.[1].length ?? 0;
  // Without a format of its own, or with one that hides a part of what was typed, it needs as many as its numbers have.
  const typed = sign === '$' || (sign !== '%' && format !== 'General') ? [] : rows.filter((r) => !grid.formula(r, c)).map((r) => grid.number(r, c)! * (sign ? 100 : 1));
  const needed = typed.some((n) => Math.abs(n * 10 - Math.round(n * 10)) > 1e-6) ? 2 : typed.some((n) => Math.abs(n - Math.round(n)) > 1e-7) ? 1 : 0;
  return { ...(sign ? { sign } : {}), digits: Math.min(4, Math.max(digits, needed)) };
}

/** What a year of it comes to: prices and rates don't add up, and a meter's reading stands for itself. */
function yearOf(grid: Grid, c: number, filled: number[], months: Map<number, string>, over: number, kinds: Map<number, Detail['year']>): Detail['year'] {
  const near = filled.filter((r) => grid.formula(r, c) && r > over - 24);
  const read = (r: number): Formula | null => parse(grid.formula(r, c).replace(/\s/g, ''), sheetParts((row, col) => (months.has(row) ? { is: 'cell', of: col === c ? null : String(col), back: r - row } : { is: 'number', text: '1' })));
  const forms = near.map(read).filter((f) => f !== null);
  /** Whether most of them are like this. */
  const mostly = (is: (f: Formula) => boolean) => forms.length > 0 && forms.filter(is).length * 2 > forms.length;
  const hasPart = (f: Formula, is: (f: Formula) => boolean): boolean => is(f) || ('parts' in f ? f.parts.some((x) => hasPart(x, is)) : ('a' in f && hasPart(f.a, is)) || ('b' in f && hasPart(f.b, is)));
  if (mostly((f) => f.is === 'sum')) return 'last';
  if (mostly((f) => f.is === 'cell' && f.of === null && f.back === 1)) return 'average';
  if (mostly((f) => hasPart(f, (x) => x.is === '/' && looksAt(x.b).length > 0))) return 'average';
  if (mostly((f) => looksAt(f).length > 0 && looksAt(f).every((x) => x.of !== null && kinds.get(Number(x.of)) === 'last'))) return 'average';
  // A meter only goes up, except for a slip or when there is a new one.
  const typed = filled.filter((r) => !grid.formula(r, c)).map((r) => grid.number(r, c)!);
  const rises = typed.filter((n, i) => i && n > typed[i - 1]).length;
  return !near.length && typed.length >= 6 && rises >= (typed.length - 1) * 0.9 ? 'last' : 'sum';
}
