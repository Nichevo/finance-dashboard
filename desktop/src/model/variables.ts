/**
 * The variables of a plan by age: the cells above its table that the formulas go by, such as the age to stop at. They
 * stay where they are in the sheet. The tool shows them at the top by their names, and formulas have those names in
 * place of the cells: "=IF(A12<[Stop at age],…)" is "=IF(A12<$B$8,…)" in the sheet.
 */
import type { Book } from './book';
import { planIn, type PlanByAge, type PlanPlace } from './graphs';
import { cellId, inputsOf, labelOf, lookedAt } from './resets';
import { partsFor, type Calc } from './sheetCalc';
import { cellName, Fault, NotAFormula, partsOf, type One, type Part } from './sheetFormula';
import { enterCells, kindOf } from './tabEdit';
import { hiddenHere } from './tabHidden';
import { cellIn, type Tab, type TabCell } from './tabs';
import { catKey, squash } from './text';
import { reachOf } from './tryOut';

/** What someone chose for a variable. */
export interface OwnWay {
  name?: string;
  /** Whether it stands at the top. Without this, it does when the plan comes to something else with another value. */
  top?: boolean;
  /** What it is about, when that is something else than its words say. */
  kind?: Kind;
}

/** What a variable is about, in the order that they stand in. */
export const KINDS = { time: 'Ages', income: 'Income', spending: 'Spending', house: 'House and loan', worth: 'Investments', other: 'Other' } as const;
export type Kind = keyof typeof KINDS;

export interface Variable {
  /** Such as "B8". */
  cell: string;
  row: number;
  col: number;
  /** What the sheet calls it, with its cell when something else has the same name. */
  label: string;
  /** What you call it, or else the same. */
  name: string;
  value: One;
  /** A formula works it out, so it can't be another way by itself. */
  isWorkedOut?: true;
  /** What a click on + adds, when it is a number. For one that is worked out, how much more of it is worth asking about. */
  step?: number;
  /** What it can be, when the formulas ask for certain words. */
  options?: string[];
  /** Whether the plan looks at it, straight away or through other cells. */
  isInPlan: boolean;
  /** It is about one column of the plan, such as how much dearer food gets in a year. */
  isDetail?: true;
  /** It stands right above the heading of that column. */
  isNear?: true;
  /** No formula goes by it now. */
  isUnused?: true;
  /** Formulas have its name. One that only goes by the heading of a column doesn't, because that means the column there. */
  isCalled?: true;
  top?: boolean;
  kind: Kind;
  /** What the column that it is about has in common with others, such as "Expenses". */
  group?: string;
  /** It is about a column that is hidden, and the plan doesn't look at it. */
  isHidden?: true;
  /** The cell with its name. */
  words?: { row: number; col: number };
}

/** Steps that people think in: a year, half a percent, or about a twentieth of an amount. */
function stepOf(n: number, isPercent: boolean): number {
  const size = Math.abs(n);
  // A part of something can be there as 0.3 as well.
  if (isPercent || (size > 0 && size < 1)) return size >= 0.2 ? 0.05 : size >= 0.02 ? 0.005 : 0.001;
  if (size <= 120) return Number.isInteger(n) ? 1 : 0.1;
  const ten = 10 ** Math.floor(Math.log10(size / 20));
  const by = size / 20 / ten;
  return ten * (by >= 5 ? 5 : by >= 2 ? 2 : 1);
}

/** The words that formulas compare a cell with, by the cell. */
function wordsAsked(tab: Tab): Map<number, Set<string>> {
  const out = new Map<number, Set<string>>();
  const take = (a: Part, b: Part) => {
    if (a.is !== 'cell' || a.tab !== undefined || b.is !== 'value' || typeof b.v !== 'string' || !b.v) return;
    const key = cellId(a.row, a.col);
    out.set(key, (out.get(key) ?? new Set()).add(b.v));
  };
  for (const line of tab.cells) {
    for (const c of line) {
      const parts = c?.f === undefined ? null : partsFor(c.f);
      if (!parts) continue;
      for (const p of partsOf(parts)) if (p.is === 'sign' && (p.sign === '=' || p.sign === '<>')) (take(p.a, p.b), take(p.b, p.a));
    }
  }
  return out;
}

/** The cells that say how much more something gets, such as 2% in "(1+$E$8)" or in "D15+D15*D$5". */
function growthsIn(tab: Tab): Set<number> {
  const out = new Set<number>();
  const take = (p: Part) => p.is === 'cell' && p.tab === undefined && out.add(cellId(p.row, p.col));
  const from = (a: Part, b: Part) => {
    if (a.is === 'value' && a.v === 1) take(b);
    if (a.is !== 'cell' || b.is !== 'sign' || b.sign !== '*') return;
    const isSame = (x: Part) => x.is === 'cell' && x.row === a.row && x.col === a.col && x.tab === a.tab;
    if (isSame(b.a)) take(b.b);
    else if (isSame(b.b)) take(b.a);
  };
  for (const line of tab.cells) {
    for (const c of line) {
      const parts = c?.f === undefined ? null : partsFor(c.f);
      if (!parts) continue;
      for (const p of partsOf(parts)) if (p.is === 'sign' && p.sign === '+') (from(p.a, p.b), from(p.b, p.a));
    }
  }
  return out;
}

/** What a variable can be, when that is a choice. */
function optionsOf(v: string | boolean, words: Set<string> | undefined): string[] | null {
  if (typeof v === 'boolean') return ['TRUE', 'FALSE'];
  if (!words) return null;
  // Yes or no is often only asked for as yes.
  const options = new Set([...words, ...(words.size === 1 && words.has('Y') ? ['N'] : []), v]);
  return options.size > 1 ? [...options] : null;
}

interface Listed extends Pick<Variable, 'cell' | 'row' | 'col' | 'label' | 'isWorkedOut' | 'isUnused' | 'words'> {
  has: TabCell;
  /** What the sheet calls it, also when something else has the same name. */
  said: string;
}

/**
 * The cells above the plan that formulas go by, column by column. What stands together in the sheet is about the same thing.
 * After those come the numbers that no formula looks at, so that nothing gets lost when its row is out of view.
 */
function listedIn(tab: Tab, place: PlanPlace): Listed[] {
  const [isInput, inTable] = [inputsOf(tab), lookedAt(tab, place.head + 1)];
  const all = tab.cells.slice(0, place.head - 1).flatMap((line, r) => Array.from(line, (has, c): Listed[] => {
    const [row, col] = [r + 1, c + 1];
    const isWorkedOut = has?.f !== undefined;
    const isUsed = isWorkedOut ? inTable.has(cellId(row, col)) : isInput(row, col);
    if (!has || (!isUsed && (isWorkedOut || typeof has.v !== 'number'))) return [];
    const { name, at } = labelOf(tab, place, row, col, isInput, () => null);
    return [{ cell: cellName(row, col), row, col, has, said: name, label: name, ...(isWorkedOut ? { isWorkedOut } : {}), ...(isUsed ? {} : { isUnused: true }), ...(at ? { words: at } : {}) }];
  }).flat()).sort((a, b) => Number(!!a.isUnused) - Number(!!b.isUnused) || a.col - b.col || a.row - b.row);
  const taken = new Set<string>();
  return all.map((v) => {
    const isFree = !taken.has(catKey(v.said));
    taken.add(catKey(v.said));
    return isFree ? v : { ...v, label: `${v.said} (${v.cell})` };
  });
}

/** The first of these that fits says what a variable is about. "House loan payments" are spending, and "Age now" is no income. */
const ABOUT: [Kind, RegExp][] = [
  ['spending', /expen[sd]|spen[dt]|\bcosts?\b|food|grocer|travel|shelter|utilit|\bcars?\b|\bpets?\b|\bpup\b|\bmisc|clothing/],
  ['house', /house|\bhome|\bloans?\b|mortgage|\bbuy\b/],
  ['income', /income|pension|salary|wages|\bpay\b|inherit|\bwork/],
  ['time', /\bages?\b|\byears? (to|of)\b/],
  ['worth', /invest|\brates?\b|returns?\b|reserve|portfolio|\bsav(ed|ings?)\b|\bput in\b|growth|balance/],
];
/** What it is called says most about it, and then what stands over its column. */
function kindFrom(...said: string[]): Kind {
  for (const words of said) {
    const found = ABOUT.find(([, is]) => is.test(words.toLowerCase().replace(/_/g, ' ')));
    if (found) return found[0];
  }
  return 'other';
}

/** Names tell variables apart by what stands over their columns, and by the cell only when nothing else does. */
function namesFor(all: Variable[]): Variable[] {
  const often = new Map<string, number>();
  for (const v of all) often.set(catKey(v.name), (often.get(catKey(v.name)) ?? 0) + 1);
  const taken = new Set<string>();
  const names = new Map<string, string>();
  // One that formulas have the name of comes first.
  for (const v of all.toSorted((a, b) => Number(!!b.isCalled) - Number(!!a.isCalled))) {
    const both = v.group && often.get(catKey(v.name))! > 1 ? `${v.name}, ${v.group}` : v.name;
    const name = taken.has(catKey(both)) ? `${both} (${v.cell})` : both;
    taken.add(catKey(name));
    names.set(v.cell, name);
  }
  return all.map((v) => ({ ...v, name: names.get(v.cell)! }));
}

/** The variables of a plan by age. */
export function variablesIn(tab: Tab, place: PlanPlace, plan: PlanByAge, calc: Calc): Variable[] {
  const counts = reachOf(tab, plan.rows.map((row) => ({ row, col: plan.col })));
  const [asked, growths] = [wordsAsked(tab), growthsIn(tab)];
  const listed = listedIn(tab, place);
  const groups = groupsAbove(tab, place.head, listed);
  const hidden = hiddenHere(tab, 'cols');
  return namesFor(listed.flatMap(({ has, said, words, ...at }): Variable[] => {
    const { row, col, isWorkedOut } = at;
    const value = isWorkedOut ? calc.value(tab.name, row, col) : (has.v ?? null);
    const kind = kindOf(tab.looks[has.s ?? 0]?.format);
    const isHeading = words?.row === place.head;
    const isDetail = isHeading && (isWorkedOut || kind === 'percent');
    // "House value" is not what 2% is, so this says what it does to that. Then it can stand in formulas as well.
    const isGrowth = isDetail && kind === 'percent' && growths.has(cellId(row, col));
    const group = groups.find((g) => col >= g.col && col <= g.last)?.text;
    const heading = String(cellIn(tab, place.head, col)?.v ?? '');
    const isInPlan = counts.has(cellId(row, col));
    const v: Variable = {
      ...at, name: isGrowth ? `${said} growth` : said, value,
      kind: kindFrom(said, group ?? '', heading),
      isInPlan,
      ...(group ? { group } : {}),
      ...(hidden.has(col) && !isInPlan ? { isHidden: true } : {}),
      ...(isDetail ? { isDetail: true } : {}),
      ...(isDetail && row === place.head - 1 ? { isNear: true } : {}),
      ...(isGrowth && row === place.head - 1 ? { isCalled: true } : {}),
      ...(words && !isHeading ? { isCalled: true, words } : {}),
    };
    if (typeof value === 'number') return [kind === 'date' ? v : { ...v, step: stepOf(value, kind === 'percent') }];
    if (isWorkedOut || value === null) return [v];
    const options = value instanceof Fault ? null : optionsOf(value, asked.get(cellId(row, col)));
    return options ? [{ ...v, options }] : [];
  }));
}

/** The variables with the names that someone gave them. Those come first where two would have the same one. */
export function withOwnWays(all: Variable[], own: Record<string, OwnWay> = {}): Variable[] {
  const ways = all.map((v) => (Object.hasOwn(own, v.label) ? own[v.label] : {}));
  const given = new Set(ways.flatMap((w) => (w.name ? [catKey(w.name)] : [])));
  return all.map((v, i): Variable => {
    const { name, top, kind } = ways[i];
    return {
      ...v,
      ...(name ? { name, isCalled: true } : given.has(catKey(v.name)) ? { name: `${v.name} (${v.cell})` } : {}),
      ...(top === undefined ? {} : { top }),
      ...(kind && kind in KINDS ? { kind } : {}),
    };
  });
}

/** What you call a cell above a plan, for a list that has the names of the sheet. */
export function ownNames(tab: Tab, place: PlanPlace, own: Record<string, OwnWay> = {}): (cell: string, said: string) => string {
  const all = new Map(listedIn(tab, place).map((v) => [v.cell, v]));
  return (cell, said) => {
    const v = all.get(cell);
    return (v?.said === said && Object.hasOwn(own, v.label) ? own[v.label].name : undefined) ?? said;
  };
}

/** Whether it stands at the top. `counting` are the cells with which the plan comes to something else. */
export const isAtTop = (v: Variable, counting: ReadonlySet<string>) => v.top ?? (v.isInPlan && (!v.isDetail || !!v.isNear) && counting.has(v.cell));

/** Words in the row right above the headings that say what the columns below have in common, up to the next ones or to a column without a heading. */
export function groupsAbove(tab: Tab, head: number, all: Pick<Variable, 'row' | 'col' | 'words'>[]): { col: number; last: number; text: string }[] {
  const own = new Set(all.flatMap((v) => [cellId(v.row, v.col), ...(v.words ? [cellId(v.words.row, v.words.col)] : [])]));
  const hasWords = (row: number, col: number) => typeof cellIn(tab, row, col)?.v === 'string' && !!squash(String(cellIn(tab, row, col)!.v));
  const cols = Array.from(tab.cells[head - 2] ?? [], (c, i) => (c?.f === undefined && hasWords(head - 1, i + 1) && !own.has(cellId(head - 1, i + 1)) ? [i + 1] : [])).flat();
  return cols.map((col, i) => {
    let last = col;
    while (last + 1 < (cols[i + 1] ?? Infinity) && hasWords(head, last + 1)) last++;
    return { col, last, text: squash(String(cellIn(tab, head - 1, col)!.v)) };
  });
}

/** Gives a column of the plan another name. When that can't be done, it says why. */
export function renameHeading(book: Book, tab: Tab, place: PlanPlace, headers: Record<string, string>, col: number, name: string): Book | string {
  const [said, was] = [squash(name), cellIn(tab, place.head, col)];
  const old = squash(String(was?.v ?? ''));
  if (said === old && was?.f === undefined) return book;
  if (was?.f !== undefined) return `A formula in ${cellName(place.head, col)} says what this column is called.`;
  const finds = Object.values(headers).some((h) => old && catKey(h.split('#')[0]) === catKey(old));
  if (finds) return `The app finds this column by its name, ${old}, so it has to stay that. The app’s settings have it under plan_columns.`;
  const next = enterCells(book, tab.name, [{ row: place.head, col, to: said ? { v: said } : null }]);
  // Without settings for them, the tool finds the ages and the investments by the usual words.
  const [before, after] = [place, planIn(next.tabs.find((t) => t.name === tab.name)!, headers)].map((p) => JSON.stringify(p));
  return before === after ? next : 'The tool finds the plan by the names of its columns, and with this one it would find another.';
}

/** Names go between square brackets in a formula, so they can't have those themselves. */
const clean = (name: string) => squash(name.replace(/\[/g, '(').replace(/\]/g, ')'));

/** What is wrong with a name for this one, in words. Null when nothing is. Without a name, it has the one of the sheet. */
export function wrongWith(name: string, v: Variable, all: Variable[]): string | null {
  const key = catKey(clean(name));
  const other = key && all.find((x) => x.cell !== v.cell && catKey(x.name) === key);
  return other ? `${other.cell} is called that already.` : null;
}

/** Gives a variable a name of its own, or puts it at the top or takes it from there. */
export function setVariable(book: Book, tab: string, label: string, to: OwnWay): Book {
  const all = book.variables[tab] ?? {};
  const next = { ...(Object.hasOwn(all, label) ? all[label] : {}), ...to };
  const name = clean(next.name ?? '');
  const way: OwnWay = { ...(name && name !== label ? { name } : {}), ...(next.top === undefined ? {} : { top: next.top }), ...(next.kind ? { kind: next.kind } : {}) };
  const { [label]: _, ...others } = all;
  return { ...book, variables: { ...book.variables, [tab]: Object.keys(way).length ? { ...others, [label]: way } : others } };
}

/** The columns with a formula that looks at this cell, and how many of those there are. What is above the table goes by its cell. */
export function usersOf(tab: Tab, head: number, { row, col }: Pick<Variable, 'row' | 'col'>): { name: string; n: number }[] {
  const found = new Map<number, { name: string; n: number }>();
  tab.cells.forEach((line, r) => line.forEach((cell, c) => {
    const parts = cell?.f === undefined ? null : partsFor(cell.f);
    if (!parts) return;
    const looks = [...partsOf(parts)].some((p) => (p.is === 'cell' ? p.tab === undefined && p.row === row && p.col === col : p.is === 'range' && p.tab === undefined && p.top <= row && p.bottom >= row && p.left <= col && p.right >= col));
    if (!looks) return;
    const heading = cellIn(tab, head, c + 1)?.v;
    const isAbove = r + 1 < head;
    const key = isAbove ? -cellId(r + 1, c + 1) : c;
    const had = found.get(key);
    if (had) had.n++;
    else found.set(key, { name: isAbove ? cellName(r + 1, c + 1) : typeof heading === 'string' && heading.trim() ? squash(heading) : `column ${cellName(1, c + 1).slice(0, -1)}`, n: 1 });
  }));
  return [...found.values()];
}

// ---- names in formulas ----

export interface CellNames {
  /** By cell, such as "B8". */
  at: ReadonlyMap<string, string>;
  /** By name in small letters. */
  of: ReadonlyMap<string, string>;
}

export const NO_NAMES: CellNames = { at: new Map(), of: new Map() };

/** The names that formulas have for cells. All variables can be typed by their names. */
export const cellNames = (all: Variable[]): CellNames => ({
  at: new Map(all.flatMap((v) => (v.isCalled ? [[v.cell, clean(v.name)] as const] : []))),
  of: new Map(all.map((v) => [catKey(clean(v.name)), v.cell])),
});

/** Text in quotes, the name of a tab, or else a cell of this tab that keeps its row when it is filled down: "$B$8" or "B$8". */
const FIXED = /"[^"]*"|'(?:[^']|'')*'|(?<![\w.$!:])\$?([A-Za-z]{1,3})\$(\d+)(?![\w(.!:])/g;
const CALLED = /"[^"]*"|\[([^[\]]*)\]?/g;

/** A formula with the names in place of the cells. */
export const withNames = (f: string, { at }: CellNames): string =>
  f.replace(FIXED, (all, col?: string, row?: string) => {
    const name = col && at.get(`${col.toUpperCase()}${row}`);
    return name ? `[${name}]` : all;
  });

/**
 * What was typed, with the cells in place of the names. Those of `was`, the formula that was there, are written the same
 * way as in it: "B$8" goes along when it is filled to the right, and "$B$8" doesn't.
 */
export function withoutNames(text: string, { of }: CellNames, was = ''): string {
  if (!text.trimStart().startsWith('=')) return text;
  const ways = new Map<string, string[]>();
  for (const [way, col, row] of was.matchAll(FIXED)) if (col) ways.set(`${col.toUpperCase()}${row}`, [...(ways.get(`${col.toUpperCase()}${row}`) ?? []), way]);
  const seen = new Map<string, number>();
  return text.replace(CALLED, (all, name?: string) => {
    if (name === undefined) return all;
    const cell = of.get(catKey(name));
    if (!cell) throw new NotAFormula(name.trim() ? `Nothing above the table is called “${squash(name)}”.` : 'There is no name between the brackets.');
    const nth = seen.get(cell) ?? 0;
    seen.set(cell, nth + 1);
    const those = ways.get(cell);
    return those?.[nth] ?? those?.[0] ?? cell.replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2');
  });
}
