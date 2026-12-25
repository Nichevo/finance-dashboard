/** The functions that the formulas of a sheet can use here. Each works its own parts out, so that IF can leave one alone. */
import { asShown } from './asShown';
import { fromSerial } from './dates';
import { Fault, type One, type Part } from './sheetFormula';
import { asNumber, asText, asTruth, DIV, isBlock, lookFor, NA, NUM, order, REF, VALUE, type Block, type Value } from './sheetValues';

/** What a function gets. Anything that isn't what it asks for is thrown as a Fault, which becomes what the cell has. */
export interface Call {
  parts: Part[];
  /** The value of a part, whatever it is. */
  value(i: number): Value;
  /** The value of any part of a formula, with these names in it. */
  work(p: Part, names?: Record<string, Value>): Value;
  /** The formula in the cell that a part is, without its "=". */
  formula(p: Part): string | undefined;
  /** The day and the time, as a sheet has them. */
  now(): number;
  /** The cell that the formula is in. */
  row: number;
  col: number;
}

const has = (c: Call, i: number) => i < c.parts.length && c.parts[i].is !== 'nothing';
/** The first cell of a range, or the value itself. */
const one = (v: Value): One => (isBlock(v) ? (v.cells[0] ?? null) : v);
const fine = <T>(v: T | Fault): T => {
  if (v instanceof Fault) throw v;
  return v;
};
const fail = (f: Fault): never => {
  throw f;
};
const num = (c: Call, i: number, or?: number) => (has(c, i) || or === undefined ? fine(asNumber(one(c.value(i)))) : or);
const text = (c: Call, i: number, or?: string) => (has(c, i) || or === undefined ? fine(asText(one(c.value(i)))) : or);
const truth = (c: Call, i: number, or?: boolean) => (has(c, i) || or === undefined ? fine(asTruth(one(c.value(i)))) : or);
const block = (c: Call, i: number): Block => {
  const v = c.value(i);
  return isBlock(v) ? v : { rows: 1, cols: 1, cells: [v] };
};
/** Every value in all parts, one after another. */
const all = (c: Call, from = 0): One[] => c.parts.slice(from).flatMap((_, i) => block(c, from + i).cells);

/** The numbers among them. In a range only real numbers count, but something that stands in the formula itself has to be one. */
function numbers(c: Call, from = 0): number[] {
  const out: number[] = [];
  for (let i = from; i < c.parts.length; i++) {
    const v = c.value(i);
    if (!isBlock(v)) {
      if (c.parts[i].is !== 'cell') out.push(fine(asNumber(v)));
      else if (typeof fine(v) === 'number') out.push(v as number);
      continue;
    }
    for (const x of v.cells) if (typeof fine(x) === 'number') out.push(x as number);
  }
  return out;
}

const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
const mean = (n: number[]) => (n.length ? sum(n) / n.length : fail(DIV));
const spread = (n: number[], less: number) => (n.length > less ? sum(n.map((x) => (x - mean(n)) ** 2)) / (n.length - less) : fail(DIV));
/** Nothing at all comes to 0, as in a sheet. */
const least = (n: number[]) => (n.length ? n.reduce((a, b) => Math.min(a, b)) : 0);
const sorted = (n: number[]) => [...n].sort((a, b) => a - b);

/** Rounds the way that it is done on paper, so that 1.005 comes to 1.01. */
const rounded = (n: number, digits: number, how: (x: number) => number) => {
  const by = 10 ** Math.trunc(digits);
  const x = Number((Math.abs(n) * by).toPrecision(15));
  return (Math.sign(n) * how(x)) / by || 0;
};

/** What to look for in a text. Google and a browser write it the same way, but for a few things that hardly anyone uses. */
function pattern(c: Call): RegExp {
  try {
    return new RegExp(text(c, 1));
  } catch (e) {
    throw e instanceof Fault ? e : REF;
  }
}

/** Which cells are what the criteria ask for. They come in pairs: a range, and what to look for in it. */
function chosen(c: Call, from: number): boolean[] {
  let out: boolean[] | undefined;
  for (let i = from; i + 1 < c.parts.length; i += 2) {
    const where = block(c, i);
    const is = lookFor(one(c.value(i + 1)));
    if (out && out.length !== where.cells.length) throw VALUE;
    out = where.cells.map((v, k) => (!out || out[k]) && is(v));
  }
  return out ?? fail(NA);
}
/** The numbers of a range in the places that were chosen. The range may be given by its first cells only. */
const at = (of: Block, picked: boolean[]) => of.cells.flatMap((v, i) => (picked[i] && typeof fine(v) === 'number' ? [v as number] : []));
/** SUMIF and AVERAGEIF: the numbers may be in the same range as what is looked for. */
const ifOne = (c: Call) => at(has(c, 2) ? block(c, 2) : block(c, 0), block(c, 0).cells.map(lookFor(one(c.value(1)))));

const parts = (serial: number) => fromSerial(serial).split('-').map(Number);
/** The day number of a date whose month or day may run over: month 13 is January of the next year. */
const dateOf = (y: number, m: number, d: number) => Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
/** The same day in another month, or the last one when that month is shorter. */
const inMonths = (serial: number, n: number) => {
  const [y, m, d] = parts(serial);
  return Math.min(dateOf(y, m + n, d), dateOf(y, m + n + 1, 0));
};
function between(from: number, to: number, unit: string): number {
  if (from > to) throw NUM;
  const [[y1, m1, d1], [y2, m2, d2]] = [parts(from), parts(to)];
  const months = (y2 - y1) * 12 + m2 - m1 - (d2 < d1 ? 1 : 0);
  switch (unit.toUpperCase()) {
    case 'D': return Math.floor(to) - Math.floor(from);
    case 'M': return months;
    case 'Y': return Math.floor(months / 12);
    case 'YM': return months % 12;
    case 'MD': return Math.floor(to) - inMonths(from, months);
    case 'YD': return Math.floor(to) - inMonths(from, Math.floor(months / 12) * 12);
    default: throw NUM;
  }
}

/** Looks a value up. `near` takes the last one that isn't over it, in a list that goes up. */
function find(what: One, where: One[], near: boolean): number {
  if (what instanceof Fault) throw what;
  if (!near) {
    const is = typeof what === 'string' && /[*?]/.test(what) ? lookFor(what) : (v: One) => v !== null && typeof v === typeof (what ?? 0) && order(v, what) === 0;
    return where.findIndex(is);
  }
  let found = -1;
  for (let i = 0; i < where.length; i++) {
    const v = where[i];
    if (v === null || typeof v !== typeof (what ?? 0)) continue;
    if (order(v, what) > 0) break;
    found = i;
  }
  return found;
}
const column = (b: Block, c: number) => Array.from({ length: b.rows }, (_, r) => b.cells[r * b.cols + c]);
const line = (b: Block, r: number) => b.cells.slice(r * b.cols, (r + 1) * b.cols);
const turned = (b: Block): Block => ({ rows: b.cols, cols: b.rows, cells: Array.from({ length: b.cols }, (_, c) => column(b, c)).flat() });

function lookUp(c: Call, table: Block): One {
  const place = num(c, 2);
  if (place < 1 || place > table.cols) throw REF;
  const row = find(one(c.value(0)), column(table, 0), truth(c, 3, true));
  return row < 0 ? NA : table.cells[row * table.cols + Math.trunc(place) - 1];
}

/** Loans and savings: what goes in or out each time, for so many times, from `now` to `later`. */
const growth = (rate: number, times: number) => (1 + rate) ** times;
const payment = (rate: number, times: number, now: number, later: number, early: number) =>
  rate ? -(now * growth(rate, times) + later) / ((1 + rate * early) * ((growth(rate, times) - 1) / rate)) : -(now + later) / times;
const laterValue = (rate: number, times: number, pay: number, now: number, early: number) =>
  rate ? -(now * growth(rate, times) + pay * (1 + rate * early) * ((growth(rate, times) - 1) / rate)) : -(now + pay * times);
const interestIn = (rate: number, at: number, times: number, now: number, later: number, early: number) => {
  const pay = payment(rate, times, now, later, early);
  if (early && at === 1) return 0;
  return (laterValue(rate, at - 1, pay, now, early) * rate) / (early ? 1 + rate : 1);
};
/** The rate that makes this nothing, from a first guess. */
function solve(f: (x: number) => number, guess: number): number {
  let [a, b] = [guess, guess + 0.01];
  for (let i = 0; i < 100; i++) {
    const [y, z] = [f(a), f(b)];
    if (Math.abs(z) < 1e-9 || z === y) break;
    [a, b] = [b, b - (z * (b - a)) / (z - y)];
    if (!Number.isFinite(b)) throw NUM;
  }
  return Math.abs(f(b)) < 1e-4 ? b : fail(NUM);
}

const maths = (f: (x: number) => number) => (c: Call): One => {
  const n = f(num(c, 0));
  return Number.isFinite(n) ? n : NUM;
};
const isA = (what: (v: One) => boolean) => (c: Call) => what(one(c.value(0)));

const factorsOf = (p: Part): Part[] => (p.is === 'sign' && p.sign === '*' ? [...factorsOf(p.a), ...factorsOf(p.b)] : [p]);

/**
 * Multiplies ranges of the same size cell by cell and adds that up in one go, because most of the time in a big sheet
 * goes there. Undefined when they aren't of the same size.
 */
function sumOfProducts(values: Value[]): Value | undefined {
  const blocks = values.filter(isBlock);
  const [first] = blocks;
  if (values.length < 2 || !first || blocks.some((b) => b.rows !== first.rows || b.cols !== first.cols)) return undefined;
  let times = 1;
  for (const v of values) if (!isBlock(v)) times *= fine(asNumber(v));
  let total = 0;
  for (let i = 0; i < first.cells.length; i++) {
    let x = times;
    for (const { cells } of blocks) {
      const v = cells[i];
      x *= typeof v === 'number' ? v : fine(asNumber(v));
    }
    total += x;
  }
  return total;
}

/** Those that only need their parts one at a time are done for every cell when they get a range, such as IF inside SUMPRODUCT. */
export const CELL_BY_CELL = new Set(['IF', 'IFERROR', 'ABS', 'ROUND', 'YEAR', 'MONTH', 'DAY', 'INT', 'N', 'ISBLANK', 'ISNUMBER', 'LEN', 'LEFT', 'RIGHT', 'UPPER', 'LOWER', 'TRIM']);

export const FUNCTIONS: Record<string, (c: Call) => Value> = {
  // ---- choosing ----
  IF: (c) => (truth(c, 0) ? (has(c, 1) ? c.value(1) : 0) : c.parts.length > 2 ? (has(c, 2) ? c.value(2) : 0) : false),
  IFS: (c) => {
    for (let i = 0; i + 1 < c.parts.length; i += 2) if (truth(c, i)) return c.value(i + 1);
    return NA;
  },
  SWITCH: (c) => {
    const v = one(c.value(0));
    for (let i = 1; i + 1 < c.parts.length; i += 2) if (order(v, one(c.value(i))) === 0) return c.value(i + 1);
    return c.parts.length % 2 ? NA : c.value(c.parts.length - 1);
  },
  CHOOSE: (c) => (num(c, 0) >= 1 && num(c, 0) < c.parts.length ? c.value(Math.trunc(num(c, 0))) : NUM),
  IFERROR: (c) => {
    const v = c.value(0);
    return one(v) instanceof Fault ? (has(c, 1) ? c.value(1) : null) : v;
  },
  IFNA: (c) => {
    const v = c.value(0);
    const x = one(v);
    return x instanceof Fault && x.name === NA.name ? c.value(1) : v;
  },
  AND: (c) => all(c).every((v) => v === null || v === '' || fine(asTruth(v))),
  OR: (c) => all(c).some((v) => v !== null && v !== '' && fine(asTruth(v))),
  XOR: (c) => all(c).filter((v) => fine(asTruth(v))).length % 2 === 1,
  NOT: (c) => !truth(c, 0),
  TRUE: () => true,
  FALSE: () => false,
  LET: (c) => {
    const names: Record<string, Value> = {};
    for (let i = 0; i + 2 < c.parts.length; i += 2) {
      const p = c.parts[i];
      if (p.is !== 'name') return VALUE;
      names[p.name] = c.work(c.parts[i + 1], names);
    }
    return c.work(c.parts[c.parts.length - 1], names);
  },
  // ---- adding up and counting ----
  SUM: (c) => sum(numbers(c)),
  AVERAGE: (c) => mean(numbers(c)),
  MIN: (c) => least(numbers(c)),
  MAX: (c) => -least(numbers(c).map((n) => -n)) || 0,
  PRODUCT: (c) => numbers(c).reduce((a, b) => a * b, 1),
  MEDIAN: (c) => {
    const n = sorted(numbers(c));
    return n.length ? (n[Math.floor((n.length - 1) / 2)] + n[Math.ceil((n.length - 1) / 2)]) / 2 : NUM;
  },
  STDEV: (c) => Math.sqrt(spread(numbers(c), 1)),
  STDEVP: (c) => Math.sqrt(spread(numbers(c), 0)),
  VAR: (c) => spread(numbers(c), 1),
  COUNT: (c) => all(c).filter((v) => typeof v === 'number').length,
  COUNTA: (c) => all(c).filter((v) => v !== null).length,
  COUNTBLANK: (c) => all(c).filter((v) => v === null || v === '').length,
  LARGE: (c) => sorted(block(c, 0).cells.filter((v) => typeof v === 'number')).reverse()[num(c, 1) - 1] ?? NUM,
  SMALL: (c) => sorted(block(c, 0).cells.filter((v) => typeof v === 'number'))[num(c, 1) - 1] ?? NUM,
  SUMPRODUCT: (c) => {
    const quick = c.parts.length === 1 ? sumOfProducts(factorsOf(c.parts[0]).map((p) => c.work(p))) : undefined;
    if (quick !== undefined) return quick;
    const blocks = c.parts.map((_, i) => block(c, i));
    if (blocks.some((b) => b.cells.length !== blocks[0].cells.length)) return VALUE;
    let total = 0;
    for (let i = 0; i < blocks[0].cells.length; i++) {
      let x = 1;
      for (const b of blocks) {
        const v = fine(b.cells[i]);
        x *= typeof v === 'number' ? v : 0;
      }
      total += x;
    }
    return total;
  },
  SUMIF: (c) => sum(ifOne(c)),
  AVERAGEIF: (c) => mean(ifOne(c)),
  COUNTIF: (c) => chosen(c, 0).filter(Boolean).length,
  COUNTIFS: (c) => chosen(c, 0).filter(Boolean).length,
  SUMIFS: (c) => sum(at(block(c, 0), chosen(c, 1))),
  AVERAGEIFS: (c) => mean(at(block(c, 0), chosen(c, 1))),
  MINIFS: (c) => least(at(block(c, 0), chosen(c, 1))),
  MAXIFS: (c) => -least(at(block(c, 0), chosen(c, 1)).map((n) => -n)) || 0,
  // ---- numbers ----
  ABS: maths(Math.abs),
  SIGN: maths(Math.sign),
  SQRT: maths(Math.sqrt),
  EXP: maths(Math.exp),
  LN: maths(Math.log),
  LOG10: maths(Math.log10),
  LOG: (c) => Math.log(num(c, 0)) / Math.log(num(c, 1, 10)),
  POWER: (c) => num(c, 0) ** num(c, 1),
  PI: () => Math.PI,
  INT: (c) => Math.floor(num(c, 0)),
  TRUNC: (c) => rounded(num(c, 0), num(c, 1, 0), Math.floor),
  ROUND: (c) => rounded(num(c, 0), num(c, 1, 0), Math.round),
  ROUNDUP: (c) => rounded(num(c, 0), num(c, 1, 0), Math.ceil),
  ROUNDDOWN: (c) => rounded(num(c, 0), num(c, 1, 0), Math.floor),
  CEILING: (c) => Math.ceil(num(c, 0) / num(c, 1, 1)) * num(c, 1, 1),
  FLOOR: (c) => Math.floor(num(c, 0) / num(c, 1, 1)) * num(c, 1, 1),
  MROUND: (c) => Math.round(num(c, 0) / num(c, 1)) * num(c, 1),
  MOD: (c) => (num(c, 1) ? num(c, 0) - num(c, 1) * Math.floor(num(c, 0) / num(c, 1)) : DIV),
  // ---- days ----
  TODAY: (c) => Math.floor(c.now()),
  NOW: (c) => c.now(),
  DATE: (c) => dateOf(...([num(c, 0), num(c, 1), num(c, 2)].map(Math.trunc) as [number, number, number])),
  YEAR: (c) => parts(num(c, 0))[0],
  MONTH: (c) => parts(num(c, 0))[1],
  DAY: (c) => parts(num(c, 0))[2],
  WEEKDAY: (c) => {
    const sundays = (Math.floor(num(c, 0)) - 1) % 7;
    return num(c, 1, 1) === 1 ? sundays + 1 : ((sundays + 6) % 7) + (num(c, 1) === 2 ? 1 : 0);
  },
  DAYS: (c) => num(c, 0) - num(c, 1),
  EDATE: (c) => inMonths(num(c, 0), Math.trunc(num(c, 1))),
  EOMONTH: (c) => {
    const [y, m] = parts(num(c, 0));
    return dateOf(y, m + Math.trunc(num(c, 1)) + 1, 0);
  },
  DATEDIF: (c) => between(num(c, 0), num(c, 1), text(c, 2)),
  YEARFRAC: (c) => {
    const [[y1, m1, d1], [y2, m2, d2]] = [parts(num(c, 0)), parts(num(c, 1))];
    return num(c, 2, 0) === 0 ? Math.abs((y2 - y1) * 360 + (m2 - m1) * 30 + Math.min(d2, 30) - Math.min(d1, 30)) / 360 : Math.abs(num(c, 1) - num(c, 0)) / (num(c, 2) === 2 ? 360 : num(c, 2) === 3 ? 365 : 365.25);
  },
  // ---- looking things up ----
  VLOOKUP: (c) => lookUp(c, block(c, 1)),
  HLOOKUP: (c) => lookUp(c, turned(block(c, 1))),
  LOOKUP: (c) => {
    const where = block(c, 1);
    const from = has(c, 2) ? block(c, 2) : where;
    const i = find(one(c.value(0)), where.cells, true);
    return i < 0 ? NA : (from.cells[i] ?? NA);
  },
  XLOOKUP: (c) => {
    const i = find(one(c.value(0)), block(c, 1).cells, false);
    return i >= 0 ? (block(c, 2).cells[i] ?? NA) : has(c, 3) ? c.value(3) : NA;
  },
  MATCH: (c) => {
    const i = find(one(c.value(0)), block(c, 1).cells, num(c, 2, 1) !== 0);
    return i < 0 ? NA : i + 1;
  },
  INDEX: (c) => {
    const b = block(c, 0);
    // In a single row, one number says which column.
    const [row, col] = b.rows === 1 && !has(c, 2) ? [1, num(c, 1)] : [num(c, 1, 0), num(c, 2, b.cols === 1 ? 1 : 0)];
    if (row > b.rows || col > b.cols || row < 0 || col < 0) return REF;
    if (!row) return { rows: b.rows, cols: 1, cells: column(b, col - 1) };
    return col ? b.cells[(row - 1) * b.cols + col - 1] : { rows: 1, cols: b.cols, cells: line(b, row - 1) };
  },
  FILTER: (c) => {
    const b = block(c, 0);
    const keep = c.parts.slice(1).map((_, i) => block(c, i + 1).cells);
    const rows = Array.from({ length: b.rows }, (_, r) => r).filter((r) => keep.every((k) => fine(asTruth(k[r] ?? null))));
    return rows.length ? { rows: rows.length, cols: b.cols, cells: rows.flatMap((r) => line(b, r)) } : NA;
  },
  ROW: (c) => {
    const p = c.parts[0];
    return !p ? c.row : p.is === 'cell' ? p.row : p.is === 'range' ? p.top : VALUE;
  },
  COLUMN: (c) => {
    const p = c.parts[0];
    return !p ? c.col : p.is === 'cell' ? p.col : p.is === 'range' ? p.left : VALUE;
  },
  ROWS: (c) => block(c, 0).rows,
  COLUMNS: (c) => block(c, 0).cols,
  // ---- words ----
  TEXT: (c) => asShown((one(c.value(0)) as string | number | boolean) ?? 0, text(c, 1)),
  VALUE: (c) => num(c, 0),
  N: (c) => {
    const v = fine(one(c.value(0)));
    return typeof v === 'number' ? v : v === true ? 1 : 0;
  },
  CONCATENATE: (c) => all(c).map((v) => fine(asText(v))).join(''),
  CONCAT: (c) => all(c).map((v) => fine(asText(v))).join(''),
  TEXTJOIN: (c) => all(c, 2).map((v) => fine(asText(v))).filter((t) => t || !truth(c, 1)).join(text(c, 0)),
  LEFT: (c) => text(c, 0).slice(0, num(c, 1, 1)),
  RIGHT: (c) => (num(c, 1, 1) ? text(c, 0).slice(-num(c, 1, 1)) : ''),
  MID: (c) => text(c, 0).substr(num(c, 1) - 1, num(c, 2)),
  LEN: (c) => text(c, 0).length,
  TRIM: (c) => text(c, 0).trim().replace(/ +/g, ' '),
  UPPER: (c) => text(c, 0).toUpperCase(),
  LOWER: (c) => text(c, 0).toLowerCase(),
  SUBSTITUTE: (c) => text(c, 0).split(text(c, 1)).join(text(c, 2)),
  FIND: (c) => text(c, 1).indexOf(text(c, 0), num(c, 2, 1) - 1) + 1 || VALUE,
  SEARCH: (c) => text(c, 1).toLowerCase().indexOf(text(c, 0).toLowerCase(), num(c, 2, 1) - 1) + 1 || VALUE,
  REGEXMATCH: (c) => pattern(c).test(text(c, 0)),
  REGEXEXTRACT: (c) => {
    const [whole, ...groups] = pattern(c).exec(text(c, 0)) ?? fail(NA);
    return groups.length > 1 ? { rows: 1, cols: groups.length, cells: groups } : (groups[0] ?? whole);
  },
  REGEXREPLACE: (c) => text(c, 0).replace(new RegExp(pattern(c), 'g'), text(c, 2)),
  FORMULATEXT: (c) => {
    const f = c.formula(c.parts[0]);
    return f === undefined ? NA : `=${f}`;
  },
  // ---- what something is ----
  ISBLANK: isA((v) => v === null),
  ISNUMBER: isA((v) => typeof v === 'number'),
  ISTEXT: isA((v) => typeof v === 'string'),
  ISERROR: isA((v) => v instanceof Fault),
  ISNA: isA((v) => v instanceof Fault && v.name === NA.name),
  NA: () => NA,
  // ---- loans and savings ----
  PMT: (c) => payment(num(c, 0), num(c, 1), num(c, 2), num(c, 3, 0), num(c, 4, 0)),
  FV: (c) => laterValue(num(c, 0), num(c, 1), num(c, 2), num(c, 3, 0), num(c, 4, 0)),
  PV: (c) => {
    const [rate, times, pay, later, early] = [num(c, 0), num(c, 1), num(c, 2), num(c, 3, 0), num(c, 4, 0)];
    return rate ? -(later + pay * (1 + rate * early) * ((growth(rate, times) - 1) / rate)) / growth(rate, times) : -(later + pay * times);
  },
  NPER: (c) => {
    const [rate, pay, now, later, early] = [num(c, 0), num(c, 1), num(c, 2), num(c, 3, 0), num(c, 4, 0)];
    if (!rate) return -(now + later) / pay;
    const each = (pay * (1 + rate * early)) / rate;
    return Math.log((each - later) / (each + now)) / Math.log(1 + rate);
  },
  RATE: (c) => {
    const [times, pay, now, later, early] = [num(c, 0), num(c, 1), num(c, 2), num(c, 3, 0), num(c, 4, 0)];
    return solve((r) => laterValue(r, times, pay, now, early) - later, num(c, 5, 0.1));
  },
  IPMT: (c) => interestIn(num(c, 0), num(c, 1), num(c, 2), num(c, 3), num(c, 4, 0), num(c, 5, 0)),
  PPMT: (c) => payment(num(c, 0), num(c, 2), num(c, 3), num(c, 4, 0), num(c, 5, 0)) - interestIn(num(c, 0), num(c, 1), num(c, 2), num(c, 3), num(c, 4, 0), num(c, 5, 0)),
  NPV: (c) => sum(numbers(c, 1).map((n, i) => n / growth(num(c, 0), i + 1))),
  IRR: (c) => {
    const flows = numbers({ ...c, parts: c.parts.slice(0, 1) });
    return solve((r) => sum(flows.map((n, i) => n / growth(r, i))), num(c, 1, 0.1));
  },
};
