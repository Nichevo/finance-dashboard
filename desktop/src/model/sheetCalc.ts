/**
 * Works out the formulas of a sheet, a cell at a time and only when somebody asks for it. What it doesn't know how to
 * work out, such as a price that only Google can fetch, keeps the figure that it had last.
 */
import { Fault, partsOf, readFormula, type One, type Part, type Sign } from './sheetFormula';
import { CELL_BY_CELL, FUNCTIONS, type Call } from './sheetFunctions';
import { asNumber, asText, DIV, isBlock, NA, NAME, NUM, order, REF, VALUE, type Block, type Value } from './sheetValues';
import type { CellValue } from './xlsx';

/** What is in a cell: a value, or a formula without its "=", with the value that it had last. */
export interface Input {
  v?: CellValue;
  f?: string;
}

/** Where the cells come from. Rows and columns are counted from 1. */
export interface Cells {
  /** Throws `CantTell` for one that isn't known here. */
  at(tab: string, row: number, col: number): Input | undefined;
  /** The last row and column that have something in them. Null when there is no such tab. */
  size(tab: string): { rows: number; cols: number } | null;
  /** Whether something else was typed there since the last copy from Google. */
  isChanged?(tab: string, row: number, col: number): boolean;
}

/** Thrown when a formula needs something that isn't here. The cell keeps what it had. */
export class CantTell {
  constructor(readonly what: string) {}
}
/** Thrown when a cell needs another one first, and there are too many of those on top of each other already. */
class First {
  constructor(readonly tab: string, readonly row: number, readonly col: number) {}
}

/** Google's function for prices. It isn't among the others, because the tool can't always say what it comes to. */
export const PRICE = 'GOOGLEFINANCE';
/** And the one for a list on a website. The tool only knows those with the prices of a fund. */
export const IMPORT = 'IMPORTDATA';
/** Why a formula about earlier days keeps what Google had for them: those days are over. */
export const OVER = 'OVER';

/** What a formula asks about earlier days. */
export interface Ask {
  /** Such as "NZE:ABC" or "CURRENCY:USDNZD", or the address of a list. */
  what: string;
  /** Day numbers. It is about all prices from the start of the first one up to the start of the last one. */
  from: number;
  to: number;
  isWeekly: boolean;
}

/** What is known here about prices, without Google. Undefined for what isn't. */
export interface Market {
  now(what: string): number | undefined;
  /** A table with the day and the time of each price, below a line with headings. */
  past(ask: Ask): Block | undefined;
  /** When the last copy was made that Google worked out itself. */
  copied: number;
}

const DEEP = 120;
const CIRCLE = new Fault('#REF!');
const MOST_COLUMNS = 20000;
/** Day numbers are far above this, and nobody asks for this many days. */
const MOST_DAYS = 10000;

const read = new Map<string, Part | null>();
/** The parts of a formula, or null when it can't be read. Each one is read once. */
export function partsFor(f: string): Part | null {
  let p = read.get(f);
  if (p === undefined) {
    try {
      p = readFormula(f);
    } catch {
      p = null;
    }
    read.set(f, p);
  }
  return p;
}

interface Done {
  v: One;
  /** What it couldn't work out, when it kept its last value. */
  kept?: string;
  /** Set when it depends on what the day is. */
  daily?: boolean;
}

const SUMS: Partial<Record<Sign, (a: number, b: number) => number | Fault>> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => (b ? a / b : DIV),
  '^': (a, b) => a ** b,
};
const COMPARES: Partial<Record<Sign, (d: number) => boolean>> = { '<': (d) => d < 0, '>': (d) => d > 0, '<=': (d) => d <= 0, '>=': (d) => d >= 0 };

const isEqual = (a: One, b: One) => (typeof a === 'string' && typeof b === 'string' ? a === b || (a.length === b.length && a.toLowerCase() === b.toLowerCase()) : order(a, b) === 0);
const finite = (n: number) => (Number.isFinite(n) ? n : NUM);

/** What a sign does with two values. It is looked up once, because ranges can have thousands of cells. */
function signed(sign: Sign): (a: One, b: One) => One {
  const compare = COMPARES[sign];
  if (sign === '&') return whenFine((a, b) => `${asText(a) as string}${asText(b) as string}`);
  if (sign === '=') return whenFine(isEqual);
  if (sign === '<>') return whenFine((a, b) => !isEqual(a, b));
  if (compare) return whenFine((a, b) => compare(order(a, b)));
  const work = SUMS[sign]!;
  return whenFine((a, b) => {
    const [x, y] = [typeof a === 'number' ? a : asNumber(a), typeof b === 'number' ? b : asNumber(b)];
    if (typeof x !== 'number') return x;
    if (typeof y !== 'number') return y;
    const n = work(x, y);
    return typeof n === 'number' ? finite(n) : n;
  });
}

/** What is wrong with one of the two is what it comes to. */
const whenFine = (f: (a: One, b: One) => One) => (a: One, b: One) => (a instanceof Fault ? a : b instanceof Fault ? b : f(a, b));

const SIGNED = Object.fromEntries((['+', '-', '*', '/', '^', '&', '=', '<>', '<', '>', '<=', '>='] as const).map((s) => [s, signed(s)])) as Record<Sign, (a: One, b: One) => One>;

/** Does something with every cell of a range, or with two ranges side by side. One value goes with all of the other's. */
function each(values: Value[], f: (...v: One[]) => One): Value {
  const blocks = values.filter(isBlock);
  if (!blocks.length) return f(...(values as One[]));
  const rows = Math.max(...blocks.map((b) => b.rows));
  const cols = Math.max(...blocks.map((b) => b.cols));
  const pick = (v: Value) => {
    if (!isBlock(v)) return () => v;
    const { cells } = v;
    if (v.rows === rows && v.cols === cols) return (i: number) => cells[i];
    return (i: number): One => {
      const [r, c] = [v.rows === 1 ? 0 : Math.floor(i / cols), v.cols === 1 ? 0 : i % cols];
      return r < v.rows && c < v.cols ? cells[r * v.cols + c] : VALUE;
    };
  };
  const cells: One[] = new Array(rows * cols);
  // Ranges can have thousands of cells, and most of the time there are two of them.
  const [a, b, ...more] = values.map(pick);
  if (!b) for (let i = 0; i < cells.length; i++) cells[i] = f(a(i));
  else if (!more.length) for (let i = 0; i < cells.length; i++) cells[i] = f(a(i), b(i));
  else for (let i = 0; i < cells.length; i++) cells[i] = f(a(i), b(i), ...more.map((x) => x(i)));
  return { rows, cols, cells };
}

export class Calc {
  private readonly done = new Map<string, Map<number, Done>>();
  private readonly busy = new Set<string>();
  private readonly ranges = new Map<string, { block: Block; daily: boolean }>();
  /** By range, which of its cells are the same as a value. Sheets ask that again and again of the same rows. */
  private readonly same = new Map<Block, Map<One, Value>>();
  private depth = 0;
  /** Whether something that was looked up since a cell was started depends on the day. */
  private daily = false;
  /** What was asked about earlier days, while somebody wants to know that. */
  private asked: Ask[] | null = null;
  /** The cells that are sure to be as they were in the last copy, with everything that they go by. */
  private readonly asCopied = new Set<string>();

  /** `now` is the day and the time as a sheet has them: a day number, with the time behind the point. */
  constructor(private readonly cells: Cells, private readonly now: number, private readonly market?: Market) {}

  /** What the cell comes to. */
  value(tab: string, row: number, col: number): One {
    return this.cell(tab, row, col).v;
  }

  /** What was missing to work this cell out, so that it still has the value that it had last. */
  kept(tab: string, row: number, col: number): string | undefined {
    return this.cell(tab, row, col).kept;
  }

  /** Whether it can be something else tomorrow. */
  isDaily(tab: string, row: number, col: number): boolean {
    return !!this.cell(tab, row, col).daily;
  }

  /** All that a formula comes to, which can be more than one cell shows, and what it asks about earlier days. Without a value when something is missing. */
  whole(tab: string, row: number, col: number): { v?: Value; asks: Ask[] } {
    const asks: Ask[] = [];
    // First on its own, so that what it needs is there.
    this.cell(tab, row, col);
    const p = partsFor(this.cells.at(tab, row, col)?.f ?? '');
    if (!p) return { asks };
    this.asked = asks;
    try {
      return { v: this.part(p, { tab, row, col }, {}), asks };
    } catch (e) {
      if (e instanceof CantTell) return { asks };
      throw e;
    } finally {
      this.asked = null;
      this.depth = 0;
      this.daily = false;
      this.busy.clear();
    }
  }

  /** Cells can need each other in a long row, longer than a computer can go into one after another. So it starts again from far down. */
  private cell(tab: string, row: number, col: number): Done {
    const first: First[] = [new First(tab, row, col)];
    for (;;) {
      const next = first[first.length - 1];
      try {
        const done = this.at(next.tab, next.row, next.col);
        first.pop();
        if (!first.length) return done;
      } catch (e) {
        if (!(e instanceof First)) throw e;
        // One that waits for itself goes round in a circle.
        if (first.some((x) => x.tab === e.tab && x.row === e.row && x.col === e.col)) this.keep(e.tab, e.row, e.col, { v: CIRCLE });
        else first.push(e);
      } finally {
        this.depth = 0;
        this.daily = false;
        this.busy.clear();
      }
    }
  }

  private keep(tab: string, row: number, col: number, done: Done): Done {
    let of = this.done.get(tab);
    if (!of) this.done.set(tab, (of = new Map()));
    of.set(row * MOST_COLUMNS + col, done);
    return done;
  }

  private at(tab: string, row: number, col: number): Done {
    const had = this.done.get(tab)?.get(row * MOST_COLUMNS + col);
    if (had) {
      if (had.daily) this.daily = true;
      return had;
    }
    const input = this.cells.at(tab, row, col);
    if (!input) return { v: null };
    if (input.f === undefined) return { v: input.v ?? null };
    const id = `${tab}!${row},${col}`;
    if (this.busy.has(id)) return this.keep(tab, row, col, { v: CIRCLE });
    if (this.depth >= DEEP) throw new First(tab, row, col);
    this.busy.add(id);
    this.depth++;
    const before = this.daily;
    this.daily = false;
    try {
      const v = this.work(input.f, { tab, row, col });
      return this.keep(tab, row, col, this.daily ? { v, daily: true } : { v });
    } catch (e) {
      if (!(e instanceof CantTell)) throw e;
      // A price that was never there isn't nothing. What adds it up would be too low, and nobody could tell.
      return this.keep(tab, row, col, { v: input.v ?? (e.what === PRICE || e.what === IMPORT ? NA : null), kept: e.what });
    } finally {
      this.depth--;
      this.daily ||= before;
      this.busy.delete(id);
    }
  }

  private work(f: string, from: { tab: string; row: number; col: number }): One {
    const p = partsFor(f);
    if (!p) throw new CantTell('the way that it is written');
    const v = this.part(p, from, {});
    // A formula that comes to more than one cell shows the first of them.
    return isBlock(v) ? (v.cells[0] ?? null) : v;
  }

  private range(tab: string, p: Part & { is: 'range' }): Block | Fault {
    const size = this.cells.size(tab);
    if (!size) return REF;
    const [bottom, right] = [Math.min(p.bottom, Math.max(size.rows, p.top)), Math.min(p.right, Math.max(size.cols, p.left))];
    const id = `${tab}!${p.top},${p.left},${bottom},${right}`;
    const had = this.ranges.get(id);
    if (had) {
      if (had.daily) this.daily = true;
      return had.block;
    }
    const before = this.daily;
    this.daily = false;
    const [rows, cols] = [bottom - p.top + 1, right - p.left + 1];
    const cells: One[] = new Array(rows * cols);
    for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells[i++] = this.at(tab, p.top + r, p.left + c).v;
    const block = { rows, cols, cells };
    this.ranges.set(id, { block, daily: this.daily });
    this.daily ||= before;
    return block;
  }

  private sameAs(a: Block, b: One): Value {
    let had = this.same.get(a);
    if (!had) this.same.set(a, (had = new Map()));
    let is = had.get(b);
    if (is === undefined) had.set(b, (is = each([a, b], SIGNED['='])));
    return is;
  }

  private part(p: Part, from: { tab: string; row: number; col: number }, names: Record<string, Value>): Value {
    switch (p.is) {
      case 'value':
        return p.v;
      case 'cell': {
        const tab = p.tab ?? from.tab;
        if (p.tab !== undefined && !this.cells.size(tab)) return REF;
        return this.at(tab, p.row, p.col).v;
      }
      case 'range':
        return this.range(p.tab ?? from.tab, p);
      case 'sign': {
        const [a, b] = [this.part(p.a, from, names), this.part(p.b, from, names)];
        return p.sign === '=' && p.a.is === 'range' && isBlock(a) && !isBlock(b) ? this.sameAs(a, b) : each([a, b], SIGNED[p.sign]);
      }
      case 'minus':
        return each([this.part(p.a, from, names)], (a) => SIGNED['-'](0, a));
      case 'percent':
        return each([this.part(p.a, from, names)], (a) => SIGNED['/'](a, 100));
      case 'name':
        return p.name in names ? names[p.name] : NAME;
      case 'list': {
        const rows = p.rows.map((row) => row.map((x) => this.part(x, from, names)));
        if (rows.length === 1 && rows[0].length === 1) return rows[0][0];
        return { rows: rows.length, cols: rows[0].length, cells: rows.flatMap((row) => row.map((v) => (isBlock(v) ? VALUE : v))) };
      }
      case 'nothing':
        return null;
      case 'call':
        return this.call(p, from, names);
    }
  }

  private call({ name, parts }: Part & { is: 'call' }, from: { tab: string; row: number; col: number }, names: Record<string, Value>): Value {
    const f = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : undefined;
    if (!f) {
      const values = () => parts.map((p) => this.part(p, from, names));
      const known = name === PRICE ? this.price(values(), from) : name === IMPORT ? this.list(values()) : undefined;
      if (known === undefined) throw new CantTell(name);
      return known;
    }
    const had: Value[] = [];
    const call: Call = {
      parts,
      row: from.row,
      col: from.col,
      now: () => {
        this.daily = true;
        return this.now;
      },
      value: (i) => (had[i] !== undefined ? had[i] : (had[i] = i < parts.length ? this.part(parts[i], from, names) : NA)),
      work: (part, more) => this.part(part, from, { ...names, ...more }),
      formula: (p) => (p.is === 'cell' ? this.cells.at(p.tab ?? from.tab, p.row, p.col)?.f : undefined),
    };
    try {
      if (CELL_BY_CELL.has(name) && parts.length) {
        const first = call.value(0);
        if (isBlock(first)) {
          const values = parts.map((_, i) => call.value(i));
          return each(values, (...ones) => {
            const v = this.guard(() => f({ ...call, value: (i) => ones[i] }));
            return isBlock(v) ? (v.cells[0] ?? null) : v;
          });
        }
      }
      return this.guard(() => f(call));
    } finally {
      had.length = 0;
    }
  }

  /** The price now, or those of earlier days. What Google had for days that were over by then stays as it is. */
  private price([what, kind = 'price', start, end, every]: Value[], from: { tab: string; row: number; col: number }): Value | undefined {
    if (typeof what !== 'string' || typeof kind !== 'string') return undefined;
    if (start === undefined) return kind.toLowerCase() === 'price' ? this.market?.now(what) : undefined;
    const [first, last] = [start, end ?? 1].map((v) => (isBlock(v) ? VALUE : asNumber(v)));
    if (!/^(price|close)$/i.test(kind) || typeof first !== 'number' || typeof last !== 'number') return undefined;
    // A small number is how many days it goes on for.
    const ask: Ask = { what, from: Math.floor(first), to: last < MOST_DAYS ? Math.floor(first) + last : last, isWeekly: every === 7 || (typeof every === 'string' && /^weekly$/i.test(every)) };
    this.asked?.push(ask);
    if (this.market && ask.to <= this.market.copied && this.isAsCopied(from)) throw new CantTell(OVER);
    return this.market?.past(ask);
  }

  /** A whole list from a website, with the day and the price of each line. */
  private list([address]: Value[]): Value | undefined {
    if (typeof address !== 'string') return undefined;
    const ask: Ask = { what: address, from: 0, to: Infinity, isWeekly: false };
    this.asked?.push(ask);
    return this.market?.past(ask);
  }

  /** Whether a formula has a value from Google, and nothing that it goes by was changed here since. */
  private isAsCopied({ tab, row, col }: { tab: string; row: number; col: number }): boolean {
    const had = this.cells.at(tab, row, col)?.v;
    if (had === undefined || had === '' || (typeof had === 'string' && had.startsWith('#'))) return false;
    const seen = new Set<string>();
    const next: [tab: string, row: number, col: number][] = [[tab, row, col]];
    for (let at = next.pop(); at; at = next.pop()) {
      const [t, r, c] = at;
      const id = `${t.toLowerCase()}!${r},${c}`;
      if (seen.has(id) || this.asCopied.has(id)) continue;
      if (this.cells.isChanged?.(t, r, c)) return false;
      seen.add(id);
      const p = partsFor(this.cells.at(t, r, c)?.f ?? '');
      for (const x of p ? partsOf(p) : []) {
        if (x.is === 'cell') next.push([x.tab ?? t, x.row, x.col]);
        if (x.is !== 'range') continue;
        const size = this.cells.size(x.tab ?? t);
        for (let i = x.top; i <= Math.min(x.bottom, size?.rows ?? 0); i++) for (let j = x.left; j <= Math.min(x.right, size?.cols ?? 0); j++) next.push([x.tab ?? t, i, j]);
      }
    }
    for (const id of seen) this.asCopied.add(id);
    return true;
  }

  /** What a function throws because of its parts is what it comes to. */
  private guard(f: () => Value): Value {
    try {
      const v = f();
      return typeof v === 'number' && !Number.isFinite(v) ? NUM : v;
    } catch (e) {
      if (e instanceof Fault) return e;
      throw e;
    }
  }
}
