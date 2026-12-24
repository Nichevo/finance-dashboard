/**
 * Reads what everything is worth from the planning tab: a column for each investment, loan or account, with a value
 * typed in every month and forecasts that go on from the last one.
 *
 * Nothing about the sheet's layout is written down here either. The forecasts give these columns away: each month is
 * the one above it, with some growth or with what the plan puts in. The typed columns right beside them belong to them.
 */
import type { ByMonth } from './book';
import { fromSerial, monthOf } from './dates';
import type { Entry } from './entry';
import { VALUE_DAY, type Holding } from './holdings';
import { constant, readLinear, thing, type Linear } from './linear';
import { rowSum, type SheetFigure } from './planTab';
import { TABLE_NAMES } from './statements';
import { catKey, squash } from './text';
import { isRateName, worthFrom } from './worthEntry';
import { colLetters, colNumber, type Grid } from './xlsx';

export interface HoldingsTab {
  holdings: Holding[];
  worth: ByMonth<Entry>;
  /** Forecasts that are typed in, or that the sheet works out in a way of its own. */
  expect: ByMonth<Entry>;
  /** By month, the day that its values are for, when it isn't the usual one. */
  days: Record<string, number>;
  /** The forecasts, as Google shows them. */
  figures: SheetFigure[];
  /** By key, the number of the column, the one that has its forecasts when that is another, and the cell with the growth. */
  columns: Record<string, number>;
  ahead: Record<string, number>;
  growth: Record<string, string>;
  /** The column with the days. */
  dates?: number;
}

/** The planning tab, as far as it has been read. */
export interface PlanSheet {
  grid: Grid;
  nameRow: number;
  monthCol: number;
  /** By row number. */
  months: Map<number, string>;
  /** The last row that is over. */
  over: number;
  /** What the plan knows its columns by, by column number. */
  keys: Map<number, string>;
}

/** How a month follows from the one above it. */
interface Step {
  /** Growth in a month, and the cell that it is in. */
  grows: number;
  cell?: string;
  /** Other columns that it adds, from its own row or so many rows higher up. */
  adds: { col: number; back: number; times: number }[];
  plus: number;
}

interface Column {
  col: number;
  name: string;
  typed: number[];
  steps: Map<number, Step>;
  /** Rows with a formula that does something else. */
  others: number[];
}

/** What comes before a dash: "Everyday - 21st" and "Everyday" are about the same thing. */
const baseOf = (name: string) => catKey(name.split(/\s[-–]\s/)[0]);

/** Leaves out a part that only counts in some cases. Whether it does shows in what the cell comes to. */
function withoutChoices(f: string): string {
  const at = f.search(/\bIF(?:ERROR)?\(/i);
  if (at < 0) return f;
  let depth = 0;
  for (let i = f.indexOf('(', at); i < f.length; i++) {
    if (f[i] === '(') depth++;
    if (f[i] === ')' && !--depth) return withoutChoices(`${f.slice(0, at)}0${f.slice(i + 1)}`);
  }
  return f;
}

/** A total that never goes below zero, as IF(sum<0,0,sum), is still that sum. */
const whole = (f: string) => f.match(/^IF\([^,]*<0,0,([^,]*)\)$/i)?.[1] ?? f;

function stepOf(grid: Grid, formula: string, row: number, col: number, top: number): Step | null {
  let cell: string | undefined;
  let isNext = false;
  const a = readLinear(withoutChoices(whole(formula.replace(/\s/g, ''))), (text): { length: number; is: Linear } | null => {
    const m = text.match(/^\$?([A-Z]{1,3})\$?(\d+)(?![\w(:])/i);
    if (!m) return null;
    const [c, r] = [colNumber(m[1].toUpperCase()), Number(m[2])];
    const found = (is: Linear) => ({ length: m[0].length, is });
    if (c === col && r === row - 1) {
      isNext = true;
      return found(thing('above'));
    }
    if (r < top) {
      cell ??= `${colLetters(c)}${r}`;
      return found(constant(grid.number(r, c) ?? 0));
    }
    return c !== col && (r === row || r === row - 1) ? found(thing(`${c} ${row - r}`)) : null;
  });
  if (!a || !isNext) return null;
  const { above = 0, ...others } = a.of;
  const adds = Object.entries(others).map(([name, times]) => {
    const [c, back] = name.split(' ').map(Number);
    return { col: c, back, times };
  });
  return { grows: cell || above !== 1 ? above - 1 : 0, ...(cell ? { cell } : {}), adds, plus: a.plus };
}

/** Columns that something is paid into from as well as from the plan's own, such as shares that somebody was given. */
export function besidesPlan(grid: Grid, rows: number[], over: number, plan: ReadonlySet<number>): Set<number> {
  const found = new Set<number>();
  for (let c = 1; c <= grid.lastCol; c++) {
    if (plan.has(c)) continue;
    for (const r of rows.filter((x) => Math.abs(x - over) <= 2)) {
      const adds = (grid.formula(r, c) && stepOf(grid, grid.formula(r, c), r, c, rows[0])?.adds) || [];
      if (adds.some((a) => plan.has(a.col))) for (const a of adds) if (!plan.has(a.col)) found.add(a.col);
    }
  }
  return found;
}

const sameStep = (s: Step) => JSON.stringify([s.cell ?? s.grows, s.adds, s.plus]);

export function readHoldings({ grid, nameRow, monthCol, months, over, keys }: PlanSheet, today: string): HoldingsTab {
  const out: HoldingsTab = { holdings: [], worth: {}, expect: {}, days: {}, figures: [], columns: {}, ahead: {}, growth: {} };
  const rows = [...months.keys()];
  const top = rows[0];
  /** The last row that can have a value: later ones are what somebody expects. */
  const current = rows.findLast((r) => months.get(r)! <= monthOf(today)) ?? 0;

  // ---- what is in each column ----
  const looked = new Map<number, Column>();
  const look = (c: number): Column => {
    const had = looked.get(c);
    if (had) return had;
    const column: Column = { col: c, name: squash(grid.text(nameRow, c)), typed: [], steps: new Map(), others: [] };
    for (const r of rows) {
      const f = grid.formula(r, c);
      const step = f ? stepOf(grid, f, r, c, top) : null;
      if (step) column.steps.set(r, step);
      else if (f && !worthFrom(f, (col, row) => (row === r && isRateName(grid.text(nameRow, colNumber(col))) ? 'usd' : undefined))) column.others.push(r);
      else if (grid.number(r, c) !== null) column.typed.push(r);
    }
    looked.set(c, column);
    return column;
  };
  const all: Column[] = [];
  for (let c = monthCol + 1; c <= grid.lastCol; c++) if (!keys.has(c)) all.push(look(c));
  const stepsOf = (c: Column) => [...c.steps.values()];
  const usesPlan = (s: Step) => s.adds.some((a) => keys.has(a.col));
  /** What has gone in so far, which the plan adds up in the months that are over as well. */
  const isRunning = (c: Column) => [...c.steps].filter(([r, s]) => r <= over && !s.cell && usesPlan(s)).length >= 6;
  const isForecast = (c: Column) => {
    const lastTyped = c.typed.findLast((r) => r <= current) ?? 0;
    return c.typed.length >= 3 && c.steps.size >= 3 && (stepsOf(c).some((s) => s.cell) || (lastTyped >= over && stepsOf(c).some(usesPlan) && [...c.steps.keys()].every((r) => r > lastTyped)));
  };
  const seeds = all.filter(isForecast).map((c) => c.col);
  if (!seeds.length) return out;
  const isEmpty = (c: Column) => !c.typed.length && !c.steps.size && !c.others.length;
  /** The day that a month's values are for, which is somewhere around the start of its row. */
  const isDay = (c: Column) => {
    const filled = rows.map((r) => [grid.number(r, monthCol)!, grid.number(r, c.col)] as const).filter(([, n]) => n !== null);
    return filled.length > 0 && filled.every(([month, n]) => Math.abs(n! - month) <= 45);
  };
  const fits = (c: Column) => isDay(c) || (!!c.typed.length && c.others.length * 4 <= c.typed.length + c.steps.size && !isRunning(c));
  const beside = (from: number, step: 1 | -1) => {
    let end = from;
    // An empty column or two in between doesn't matter.
    for (let c = from + step; c > monthCol && c <= grid.lastCol && Math.abs(c - end) <= 3 && !keys.has(c); c += step) {
      if (fits(look(c))) end = c;
      else if (!isEmpty(look(c))) break;
    }
    return end;
  };
  const [left, right] = [beside(Math.min(...seeds), -1), beside(Math.max(...seeds), 1)];
  const block = all.filter((c) => c.col >= left && c.col <= right && fits(c));
  const days = block.find(isDay);
  const columns = block.filter((c) => c !== days && c.name);
  const byCol = new Map(columns.map((c) => [c.col, c]));

  // ---- which ones count ----
  const wealth = all
    .flatMap((c) => {
      const row = [current, current - 1].find((r) => grid.formula(r, c.col)) ?? 0;
      const parts = row ? rowSum(grid.formula(row, c.col).replace(/\s/g, ''), row) : null;
      const own = Object.keys(parts ?? {}).map(colNumber).filter((p) => byCol.has(p));
      return own.length > 1 ? [own] : [];
    })
    .sort((a, b) => b.length - a.length)[0];
  const isRate = (c: Column) => isRateName(c.name) && !wealth?.includes(c.col) && !c.steps.size;
  const counted = new Set(wealth ?? columns.filter((c) => !isRate(c)).map((c) => c.col));
  // Money on an account that the tool has the statements of is there as well, whether or not the sheet's own total has it.
  const banks = Object.values(TABLE_NAMES).map(catKey);
  for (const c of columns) if (banks.includes(catKey(c.name)) && ![...counted].some((x) => baseOf(byCol.get(x)!.name) === catKey(c.name))) counted.add(c.col);

  // ---- how they go on ----
  const rules = new Map<number, Step>();
  const elsewhere = new Map<number, number>();
  const usual = (c: Column): Step | undefined => {
    const ahead = [...c.steps].filter(([r]) => r > current).map(([, s]) => s);
    const times = new Map<string, number>();
    for (const s of ahead) times.set(sameStep(s), (times.get(sameStep(s)) ?? 0) + 1);
    return ahead.sort((a, b) => times.get(sameStep(b))! - times.get(sameStep(a))!)[0];
  };
  for (const c of columns) {
    const rule = usual(c);
    if (rule) rules.set(c.col, rule);
  }
  /** Something that has a column of its own for its forecasts, which is what is typed here in the months that are over. */
  for (const c of all) {
    if (byCol.has(c.col) || !c.others.length) continue;
    const rule = usual(c);
    const same = c.others.map((r) => grid.formula(r, c.col).match(/^\s*\$?([A-Z]{1,3})\$?(\d+)\s*$/i)).filter((m, i) => m && Number(m[2]) === c.others[i]);
    const of = same.length >= 6 ? colNumber(same.at(-1)![1].toUpperCase()) : 0;
    if (!rule || !byCol.has(of) || rules.has(of)) continue;
    rules.set(of, rule);
    elsewhere.set(of, c.col);
  }
  for (const c of columns) {
    if (rules.has(c.col) || !counted.has(c.col)) continue;
    const other = columns.find((x) => rules.has(x.col) && baseOf(x.name) === baseOf(c.name));
    if (other) rules.set(c.col, rules.get(other.col)!);
  }
  // Something that adds what another column goes up by, such as the money that was put in so far, adds what that one adds.
  for (const [col, rule] of rules) {
    const now = rule.adds.find((a) => byCol.has(a.col) && !a.back && rule.adds.some((b) => b.col === a.col && b.back === 1 && b.times === -a.times));
    const its = now && rules.get(now.col);
    if (now && its && !its.grows) rules.set(col, { ...rule, adds: [...rule.adds.filter((a) => a.col !== now.col), ...its.adds.map((a) => ({ ...a, times: a.times * now.times }))], plus: rule.plus + its.plus * now.times });
  }

  // ---- what they are ----
  const taken = new Set<string>();
  const order = [...columns.filter((c) => counted.has(c.col)), ...columns.filter((c) => !counted.has(c.col))];
  const keyOf = new Map<number, string>();
  for (const c of order) {
    const base = `$ ${catKey(c.name)}`;
    let key = base;
    for (let n = 2; taken.has(key); n++) key = `${base} ${n}`;
    taken.add(key);
    keyOf.set(c.col, key);
  }
  const running = all.filter((c) => !byCol.has(c.col) && isRunning(c));
  const interestOf = (principal: string) => {
    const words = (s: string) => s.toLowerCase().split(/[^a-z\d]+/).filter((w) => w && !/^(principal|interest|repayments?|payments?)$/.test(w)).join(' ');
    const name = (col: number) => squash(grid.text(nameRow, col));
    const own = [...keys].find(([, k]) => k === principal)?.[0];
    return own && [...keys].find(([col, k]) => k !== principal && !k.startsWith('= ') && /\binterest\b/i.test(name(col)) && words(name(col)) === words(name(own)))?.[1];
  };
  for (const c of columns) {
    const key = keyOf.get(c.col)!;
    const rule = rules.get(c.col);
    out.columns[key] = c.col;
    if (elsewhere.has(c.col)) out.ahead[key] = elsewhere.get(c.col)!;
    const values = c.typed.map((r) => grid.number(r, c.col)!).filter((v) => v).slice(-24);
    const isOwed = values.reduce((a, b) => a + b, 0) < 0;
    const paid = [...new Set([...(rule?.adds ?? []).filter((a) => a.times > 0), ...running.filter((x) => baseOf(x.name) === baseOf(c.name)).flatMap((x) => usual(x)?.adds ?? [])].flatMap((a) => keys.get(a.col) ?? []))];
    const grows = !!rule?.cell || !!rule?.grows;
    const isPlain = paid.some((k) => !k.startsWith('= '));
    const is = isRate(c) ? 'rate' : !counted.has(c.col) ? 'apart' : isOwed ? 'loan' : grows || isPlain ? 'investment' : 'account';
    const h: Holding = { key, name: c.name, is };
    if (is === 'apart' || is === 'rate') h.under = sectionOf(grid, nameRow - 1, c.col, left);
    if (paid.length && is !== 'rate') h.paid = paid;
    const own = (rule?.adds ?? []).filter((a) => keys.has(a.col));
    if (own.length && own.every((a) => a.back)) h.later = true;
    if (rule?.plus) h.plus = rule.plus;
    if (is === 'loan' && isPlain) {
      const interest = interestOf(paid.find((k) => !k.startsWith('= '))!);
      if (interest) h.interest = interest;
    }
    if (grows) h.rate = Number((rule!.grows * 12).toPrecision(10));
    // Only a cell that has the growth in a month can get another one.
    if (rule?.cell && Math.abs((grid.number(Number(rule.cell.replace(/\D+/, '')), colNumber(rule.cell.replace(/\d+/, ''))) ?? 0) - rule.grows) < 1e-9) out.growth[key] = rule.cell;
    out.holdings.push(h);
  }

  // ---- what is in them ----
  const put = (to: ByMonth<Entry>, r: number, key: string, v: Entry) => ((to[months.get(r)!] ??= {})[key] = v);
  const last = Math.max(...columns.filter((c) => counted.has(c.col)).flatMap((c) => c.typed.filter((r) => r <= current)));
  const rateName = (col: string, row: number, r: number) => {
    const c = byCol.get(colNumber(col));
    return c && row === r && isRate(c) ? c.name : undefined;
  };
  for (const c of columns) {
    const key = keyOf.get(c.col)!;
    const rule = rules.get(c.col);
    const at = (r: number, col = c.col) => grid.number(r, col);
    /** Whether the tool comes to the same from the month above it. It can only add what the plan has. */
    const follows = (r: number, v: number) => rule?.adds.every((a) => keys.has(a.col)) && Math.abs((at(r - 1) ?? 0) * (1 + rule.grows) + rule.adds.reduce((n, a) => n + a.times * (at(r - a.back, a.col) ?? 0), 0) + rule.plus - v) < 0.005;
    for (const r of rows) {
      const v = at(r);
      if (v === null) continue;
      const isForecastRow = r > last;
      if (isForecastRow && counted.has(c.col)) {
        out.figures.push({ cell: `${colLetters(c.col)}${r}`, key, name: c.name, month: months.get(r)!, value: v, of: 'forecast' });
      }
      if ((c.steps.has(r) || c.others.includes(r)) && follows(r, v)) continue;
      const f = grid.formula(r, c.col);
      // What was never typed over is no value: the month before it goes on.
      if (r > current && isRate(c)) continue;
      put(r > current ? out.expect : out.worth, r, key, (f && worthFrom(f, (col, row) => rateName(col, row, r))) || v);
    }
    if (!counted.has(c.col)) continue;
    // Where nothing was typed for some months, it was gone: that counts as nothing, as it does in the sheet's total.
    let before = 0;
    let gap = 0;
    for (const r of rows.filter((x) => x <= last)) {
      const v = at(r);
      if (v !== null) [before, gap] = [v, 0];
      else if (before && ++gap === 2) {
        put(out.worth, r - 1, key, 0);
        before = 0;
      }
    }
  }
  if (days) {
    out.dates = days.col;
    for (const r of rows) {
      const n = r <= current ? grid.number(r, days.col) : null;
      const day = n === null ? '' : fromSerial(n);
      if (day && monthOf(day) === months.get(r) && Number(day.slice(8)) !== VALUE_DAY) out.days[months.get(r)!] = Number(day.slice(8));
    }
  }
  return out;
}

/** The heading over a column, which can start some columns to the left of it. */
function sectionOf(grid: Grid, row: number, col: number, first: number): string {
  for (let c = col; row > 0 && c >= first; c--) {
    const v = grid.value(row, c);
    if (typeof v === 'string' && squash(v)) return squash(v);
  }
  return 'Other';
}
