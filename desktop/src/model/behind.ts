/** What a figure of the planning table is made of: the bank rows of each category in it, and what isn't from those rows. */
import { rowMonth, spent, type Book, type Txn } from './book';
import { besidesAt, soFar, type Figures } from './figures';
import { addUp, total } from './totals';
import { catKey } from './text';

/** Some months of a category that aren't its bank rows alone. */
export interface Apart {
  months: string[];
  /** What counts in them for that reason, and what their bank rows come to. */
  counts: number;
  bank: number;
}

export interface BehindPart {
  key: string;
  name: string;
  /** Its rows, biggest first. */
  rows: Txn[];
  /** What it comes to, as its own column has it: money in for income, and money out for the others. */
  counts: number;
  /** How often the figure counts it. Less than 0 when the figure takes it off. */
  times: number;
  /** Months with a figure typed in, which counts instead of the rows. */
  typed?: Apart;
  /** Months where the formula in the sheet adds something to the rows, or takes it off. */
  added?: Apart;
}

/** A total that the sheet has a figure of its own for, which isn't what its parts come to. */
export interface OwnTotal {
  name: string;
  months: string[];
  /** What it has more than its parts do, as far as the whole figure counts it. */
  more: number;
}

export interface Behind {
  parts: BehindPart[];
  own: OwnTotal[];
  /** All of it together. In months that are over, this is the figure in the table. */
  counts: number;
  rows: number;
}

/** What is behind a column in these months. For a month that isn't over yet, it is what there is so far. */
export function behind(book: Book, f: Pick<Figures, 'at' | 'over'>, key: string, months: string[]): Behind {
  const columns = new Map(book.plan.map((c) => [c.key, c]));
  const times = new Map<string, number>();
  const own = new Map<string, OwnTotal>();
  const see = (k: string, n: number) => {
    const c = columns.get(k);
    if (c?.holds !== 'total') return void times.set(k, (times.get(k) ?? 0) + n);
    const sum = (keys: string[] | undefined, m: string) => (keys ?? []).reduce((s, part) => s + (f.at(m, part) ?? 0), 0);
    for (const m of months) {
      const typed = m <= f.over ? book.typed[m]?.[k] : undefined;
      if (typed === undefined) continue;
      const had = own.get(k) ?? { name: c.name, months: [], more: 0 };
      own.set(k, { ...had, months: had.months.includes(m) ? had.months : [...had.months, m], more: had.more + n * (typed - sum(c.adds, m) + sum(c.takes, m)) });
    }
    for (const part of c.adds ?? []) see(part, n);
    for (const part of c.takes ?? []) see(part, -n);
  };
  see(key, 1);

  const isIn = new Set(months);
  const rows = new Map<string, Txn[]>();
  for (const r of book.rows) {
    const k = r.category && catKey(r.category);
    if (!k || !times.has(k) || columns.get(k)?.holds || !isIn.has(rowMonth(r))) continue;
    const had = rows.get(k);
    if (had) had.push(r);
    else rows.set(k, [r]);
  }
  const parts = [...times].flatMap(([k, n]): BehindPart[] => {
    const some = (rows.get(k) ?? []).sort((a, b) => Math.abs(spent(b)) - Math.abs(spent(a)));
    const c = columns.get(k) ?? { key: k, name: some[0]?.category ?? k, income: false };
    if (!n || c.holds === 'words') return [];
    const bank = addUp(some);
    let counts = 0;
    const apart: Partial<Record<'typed' | 'added', Apart>> = {};
    for (const m of months) {
      const typed = book.typed[m]?.[k];
      const fromRows = c.holds ? 0 : total(bank, c, m);
      const v = c.holds ? (typed ?? 0) : soFar(book, f, bank, c, m);
      counts += v;
      const why = typed !== undefined ? 'typed' : !c.holds && Math.abs(besidesAt(book, f, m, k)) >= 0.005 ? 'added' : null;
      if (!why) continue;
      const had = apart[why] ?? { months: [], counts: 0, bank: 0 };
      apart[why] = { months: [...had.months, m], counts: had.counts + v, bank: had.bank + fromRows };
    }
    return some.length || Math.abs(counts) >= 0.005 || apart.typed ? [{ key: k, name: c.name, rows: some, counts, times: n, ...apart }] : [];
  });
  const totals = [...own.values()].filter((o) => Math.abs(o.more) >= 0.005);
  return {
    parts,
    own: totals,
    counts: parts.reduce((s, p) => s + p.counts * p.times, 0) + totals.reduce((s, o) => s + o.more, 0),
    rows: parts.reduce((s, p) => s + p.rows.length, 0),
  };
}
