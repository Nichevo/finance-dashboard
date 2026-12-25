/**
 * Resetting the plan by age. A plan that moves along with every figure can't tell how you are doing, and one from years
 * ago says nothing any more once too much has changed. So the tool keeps the plan as it is on a day that you choose, and
 * goes by that until the next time. The earlier ones stay, with why they were reset and what was typed in differently.
 */
import type { KeptPlan } from '../../../src/model/onTrack';
import { fingerprint } from '../../../src/data/load';
import type { Book } from './book';
import { planHeadersIn, planTabIn, planToKeep, thingsTabIn, type AppPart } from './forApp';
import { planByAge, planIn, type PlanPlace } from './graphs';
import { partsFor } from './sheetCalc';
import { cellName, partsOf } from './sheetFormula';
import { calcOf, sheetTime } from './tabCalc';
import { typedText } from './tabEdit';
import { cellIn, looksIn, sizeOf, type Tab } from './tabs';

/** Something typed into the plan that its formulas go by. */
export interface PlanInput {
  /** Such as "B4". */
  cell: string;
  /** What stands beside or above it, such as "Stop at age", or "Put in at 52". */
  name: string;
  /** The way that it would be typed, such as "5%". */
  says: string;
}

export interface PlanReset extends KeptPlan {
  /** The tab that it was in. */
  tab: string;
  /** Why it was reset, in your own words. */
  why?: string;
  /** What everything is worth by age, as the plan had it. */
  path: [age: number, worth: number][];
  inputs: PlanInput[];
  /** Tells whether its formulas are still the same. */
  rules: string;
}

const isWords = (v: unknown): v is string => typeof v === 'string' && /\p{L}{3}/u.test(v);
const plain = (v: string) => v.trim().replace(/\s+/g, ' ').replace(/\s*:$/, '');

/** What a cell is called, and where that stands. */
export interface Label {
  name: string;
  /** Missing when nothing says it, so that it goes by its own name, such as "B4". */
  at?: { row: number; col: number };
}

/** What a cell is about: the words beside it, or over it, or else the heading of its column. */
export function labelOf(tab: Tab, { head, age }: PlanPlace, row: number, col: number, isInput: (row: number, col: number) => boolean, ageAt: (row: number) => number | null): Label {
  const wordsAt = (r: number, c: number): Label | undefined => {
    const v = r > 0 && c > 0 && !isInput(r, c) ? cellIn(tab, r, c)?.v : undefined;
    return isWords(v) ? { name: plain(v), at: { row: r, col: c } } : undefined;
  };
  const heading = wordsAt(head, col);
  if (row > head) {
    if (!heading || col === age) return heading ?? { name: cellName(row, col) };
    const years = ageAt(row);
    return { ...heading, name: `${heading.name} ${years === null ? `in row ${row}` : `at ${years}`}` };
  }
  // Numbers in a line can all belong to the words in front of them, unless each has a heading right below it.
  let left = col - 1;
  while (left > 0 && typeof cellIn(tab, row, left)?.v === 'number') left--;
  const below = row + 1 === head ? heading : undefined;
  // Words over a cell are about it, unless they go with what is beside them.
  const beside = cellIn(tab, row - 1, col + 1)?.v;
  const above = beside === undefined || isWords(beside) ? wordsAt(row - 1, col) : undefined;
  return wordsAt(row, col - 1) ?? above ?? below ?? wordsAt(row, left) ?? wordsAt(row - 1, col) ?? heading ?? { name: cellName(row, col) };
}

/** A cell of a tab as one number. */
export const cellId = (row: number, col: number) => row * 10_000 + col;

/** The cells that the formulas of this tab look at, those in the rows from this one on. */
export function lookedAt(tab: Tab, from = 1): Set<number> {
  const { rows, cols } = sizeOf(tab.cells);
  const used = new Set<number>();
  for (const line of tab.cells.slice(from - 1)) {
    for (const cell of line) {
      const parts = cell?.f === undefined ? null : partsFor(cell.f);
      if (!parts) continue;
      for (const p of partsOf(parts)) {
        if ((p.is !== 'cell' && p.is !== 'range') || (p.tab !== undefined && p.tab.toLowerCase() !== tab.name.toLowerCase())) continue;
        if (p.is === 'cell') used.add(cellId(p.row, p.col));
        else for (let r = p.top; r <= Math.min(p.bottom, rows); r++) for (let c = p.left; c <= Math.min(p.right, cols); c++) used.add(cellId(r, c));
      }
    }
  }
  return used;
}

/** Tells whether something was typed into a cell that the formulas go by. */
export function inputsOf(tab: Tab): (row: number, col: number) => boolean {
  const used = lookedAt(tab);
  return (row, col) => {
    const c = cellIn(tab, row, col);
    return c?.f === undefined && c?.v !== undefined && c.v !== '' && used.has(cellId(row, col));
  };
}

/** What was typed into the plan and is looked at by its formulas. */
export function inputsIn(tab: Tab, place: PlanPlace, ageAt: (row: number) => number | null): PlanInput[] {
  const isInput = inputsOf(tab);
  return tab.cells.flatMap((line, r) => Array.from(line, (cell, c): PlanInput[] => {
    const [row, col] = [r + 1, c + 1];
    if (!cell || !isInput(row, col)) return [];
    return [{ cell: cellName(row, col), name: labelOf(tab, place, row, col, isInput, ageAt).name, says: typedText(cell, tab.looks[cell.s ?? 0]) }];
  }).flat());
}

export interface InputChange {
  name: string;
  cell: string;
  /** Empty when nothing was typed there, or a formula. */
  was: string;
  now: string;
}

/** What was typed in differently. A cell that moved, because the sheet got another row, is still the same one. */
export function changesIn(was: PlanInput[], now: PlanInput[]): InputChange[] {
  const left = new Map(was.map((i) => [i.cell, i]));
  const out: { at: number; change: InputChange }[] = [];
  const add = (at: number, a: PlanInput | undefined, b: PlanInput | undefined) => a?.says !== b?.says && out.push({ at, change: { name: (b ?? a)!.name, cell: (b ?? a)!.cell, was: a?.says ?? '', now: b?.says ?? '' } });
  const others = now.flatMap((i, at) => {
    const same = left.get(i.cell);
    if (same?.name !== i.name) return [{ i, at }];
    left.delete(i.cell);
    add(at, same, i);
    return [];
  });
  for (const { i, at } of others) {
    const there = left.get(i.cell);
    // The same thing in the same cell, with other words around it, isn't a change.
    const same = [...left.values()].find((x) => x.name === i.name) ?? (there?.says === i.says ? there : undefined);
    if (same) left.delete(same.cell);
    add(at, same, i);
  }
  for (const gone of left.values()) add(now.length, gone, undefined);
  return out.sort((a, b) => a.at - b.at).map((o) => o.change);
}

/** The plan as it is now, the way that a reset keeps it. Null when there is none. */
export function planNow(book: Book, part: AppPart, now: Date, on: string): PlanReset | null {
  const tab = book.tabs.find((t) => t.name === planTabIn(part));
  const place = tab && planIn(tab, planHeadersIn(part));
  const kept = place && planToKeep(book, part, now, on);
  if (!tab || !place || !kept) return null;
  const calc = calcOf(book, sheetTime(now));
  const plan = planByAge(tab, place, calc, null, { row: 0, col: place.worth[0].col }, now.getFullYear());
  const ageAt = (row: number) => {
    const v = calc.value(tab.name, row, place.age);
    return typeof v === 'number' ? v : null;
  };
  return {
    ...kept,
    tab: tab.name,
    path: plan ? plan.ages.map((age, i): [number, number] => [age, Math.round(plan.now[i])]) : [],
    inputs: inputsIn(tab, place, ageAt),
    rules: fingerprint(JSON.stringify(tab.cells.map((line) => Array.from(line, (c) => c?.f ?? 0)))),
  };
}

/** Goes by this one from here on. Another one of the same day takes the place of the first. */
export function resetPlan(book: Book, plan: PlanReset, why: string): Book {
  const words = why.trim();
  const { why: _, ...rest } = plan;
  return { ...book, resets: [...book.resets.filter((r) => r.on !== plan.on), { ...rest, ...(words ? { why: words } : {}) }] };
}

export const forgetReset = (book: Book, on: string): Book => ({ ...book, resets: book.resets.filter((r) => r.on !== on) });

/**
 * The tabs that are out of the list: those that you put away, those that are hidden in Google, and every plan by age that
 * isn't the one that counts.
 */
export function awayIn(book: Book, part: AppPart | null): Set<string> {
  const main = planTabIn(part);
  const headers = planHeadersIn(part);
  const isThere = book.tabs.some((t) => t.name === main);
  const isOut = (t: Tab) => t.name !== main && (!!t.isHidden || (isThere && !!planIn(t, headers)));
  return new Set(book.tabs.filter((t) => book.away[t.name] ?? isOut(t)).map((t) => t.name));
}

export const putAway = (book: Book, name: string, away: boolean): Book => ({ ...book, away: { ...book.away, [name]: away } });

/** A tab with a button of its own in the menu, and what it says there. */
export interface BarTab {
  tab: string;
  label: string;
}

/** The tabs with a button of their own: the plan by age that counts, what you bought, and those that you put there. */
export function inBar(book: Book, part: AppPart | null): BarTab[] {
  const usual = [planTabIn(part), thingsTabIn(part)];
  const away = awayIn(book, part);
  const own = book.tabs.map((t) => t.name).filter((name) => !away.has(name) && (book.bar[name] ?? usual.includes(name)));
  // A sheet can have more than one version of the plan, with names such as FIRE and FIRE2. Only one of them counts.
  return [...usual.filter((name) => name !== undefined && own.includes(name)), ...own.filter((name) => !usual.includes(name))].map((tab) => ({ tab: tab!, label: tab === usual[0] ? 'FIRE' : tab! }));
}

export const putInBar = (book: Book, name: string, isIn: boolean): Book => ({ ...book, bar: { ...book.bar, [name]: isIn } });

/** The other tabs with a formula that looks at this one. */
export const usedBy = (book: Book, name: string): string[] =>
  book.tabs.filter((t) => t.name !== name && t.cells.some((line) => line.some((c) => c?.f?.toLowerCase().includes(name.toLowerCase()) && looksIn(c.f, name)))).map((t) => t.name);
