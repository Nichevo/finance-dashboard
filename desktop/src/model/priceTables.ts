/**
 * Tables that a formula fills, such as =GOOGLEFINANCE("NZE:ABC","close",DATE(2024,1,1),TODAY(),"WEEKLY"). In Google they
 * grow by themselves. Here, what Google had in them stays, and MarketMonitor's prices go on from there.
 */
import type { Book } from './book';
import { isFundList } from './funds';
import { pricesFor } from './googlePrices';
import { weekOf } from './pastPrices';
import type { Prices } from './prices';
import { IMPORT, partsFor, PRICE, type Ask, type Calc } from './sheetCalc';
import { cellName, type One, type Part } from './sheetFormula';
import { isBlock, type Block } from './sheetValues';
import { calcOf } from './tabCalc';
import { numberOf } from './tabEdit';
import { cellIn, type Tab, type TabCell } from './tabs';
import { changeInside, workbookIn } from './workbooks';

const FILLS = new RegExp(`${PRICE}|${IMPORT}`, 'i');
const AROUND = new Set(['IFERROR', 'IFNA', 'ARRAYFORMULA']);
/** Whether a formula fills a table with prices of earlier days. */
const isTable = (p: Part | null | undefined): boolean => p?.is === 'call' && (p.name === PRICE ? p.parts.length > 2 : isFundList(p) || (AROUND.has(p.name) && isTable(p.parts[0])));
export const fillsTable = (f: string | undefined) => !!f && FILLS.test(f) && isTable(partsFor(f));

/** The formula whose table a cell is in. Nobody can type there, in Google either. */
export function tableOf(tab: Tab, row: number, col: number): { row: number; col: number } | undefined {
  const cell = cellIn(tab, row, col);
  if (cell?.v === undefined || cell.f !== undefined) return undefined;
  for (let r = row; r > 0; r--) {
    for (const c of [col, col - 1]) if (c > 0 && fillsTable(cellIn(tab, r, c)?.f)) return cell.grown || r === row || row <= linesOf(tab, r, c).end ? { row: r, col: c } : undefined;
  }
  return undefined;
}

/** How much a price can differ before the two can't be about the same thing. When a share is split, all of its earlier prices change. */
const MOST_OFF = 0.08;
/** How many of the last prices that both have are compared. */
const COMPARED = 12;

const DATES = 'd/mm/yyyy';
interface Line {
  at: number;
  price: number;
  /** The place in the tab, when Google put it there. */
  isTheirs: boolean;
  s: [number | undefined, number | undefined];
}

/** The lines that are in the tab now below a formula: those from Google, and those that were put there before. Rows can have come in between. */
function linesOf(tab: Tab, row: number, col: number): { lines: Line[]; end: number } {
  const lines: Line[] = [];
  let end = row;
  for (let r = row + 1; r <= tab.cells.length; r++) {
    const [day, price] = [cellIn(tab, r, col), cellIn(tab, r, col + 1)];
    if (!hasSomething(day) && !hasSomething(price)) continue;
    if (day?.f !== undefined || price?.f !== undefined || typeof day?.v !== 'number' || typeof price?.v !== 'number' || day.v <= (lines.at(-1)?.at ?? 0)) break;
    lines.push({ at: day.v, price: price.v, isTheirs: !day.grown, s: [day.s, price.s] });
    end = r;
  }
  return { lines, end };
}

const middle = (all: number[]) => [...all].sort((a, b) => a - b)[all.length >> 1];

/** What Google had in the table, as it was, with the prices since then behind it. All of it is new when the formula is. */
function joined(had: Line[], block: Block, ask: Ask, isNew: boolean): Line[] {
  const key = (at: number) => (ask.isWeekly ? weekOf(at) : Math.floor(at));
  const fresh = new Map<number, Line>();
  for (let i = 1; i < block.rows; i++) {
    const [at, price] = [block.cells[i * 2], block.cells[i * 2 + 1]];
    if (typeof at === 'number' && typeof price === 'number') fresh.set(key(at), { at, price, isTheirs: false, s: [undefined, undefined] });
  }
  // Where it is still the day before when Google is asked, its table starts a little earlier.
  const isIn = ({ at }: Line) => key(at) >= key(ask.from) - 1 && Math.floor(at) <= ask.to;
  const both = had.filter((l) => l.isTheirs && fresh.has(key(l.at))).slice(-COMPARED);
  const off = both.length ? middle(both.map((l) => fresh.get(key(l.at))!.price / l.price)) : 1;
  const stays = isNew || Math.abs(off - 1) > MOST_OFF ? [] : had.filter(isIn);
  const theirs = stays.filter((l) => l.isTheirs);
  const until = theirs.length ? key(theirs.at(-1)!.at) : -Infinity;
  // What was put here before stays where nothing newer is known.
  const mine = new Map([...stays.filter((l) => !l.isTheirs).map((l) => [key(l.at), l] as const), ...fresh]);
  return [...theirs, ...[...mine].filter(([k]) => k > until).sort(([a], [b]) => a - b).map(([, l]) => l)];
}

/** The tab with the table of this formula as it should be. The same one comes back when it is like that already, or when something is in its way. */
function grow(tab: Tab, row: number, col: number, block: Block, ask: Ask, isNew: boolean): Tab {
  const { lines, end } = linesOf(tab, row, col);
  const next = joined(lines, block, ask, isNew);
  const last = row + next.length;
  // Google doesn't write over what somebody typed either.
  for (let r = end + 1; r <= last; r++) for (const c of [col, col + 1]) if (hasSomething(cellIn(tab, r, c))) return tab;
  const heading = cellIn(tab, row, col + 1);
  if (heading?.f !== undefined) return tab;
  if (hasSomething(heading) && next.length === lines.length && end === row + lines.length && next.every((l, i) => l.at === lines[i].at && l.price === lines[i].price)) return tab;

  const cells = [...tab.cells];
  const looks = [...tab.looks];
  const above = lines.at(-1)?.s ?? [numberOf(looks, { format: DATES }), undefined];
  const put = (r: number, c: number, cell: TabCell | undefined) => {
    while (cells.length < r) cells.push([]);
    if (cells[r - 1] === tab.cells[r - 1]) cells[r - 1] = [...cells[r - 1]];
    if (cell) cells[r - 1][c - 1] = cell;
    else delete cells[r - 1][c - 1];
  };
  const cell = (v: One, isTheirs: boolean, s: number | undefined): TabCell => ({ v: v as number, ...(isTheirs ? {} : { grown: true }), ...(s ? { s } : {}) });
  if (!hasSomething(heading)) put(row, col + 1, cell(block.cells[1], false, heading?.s));
  next.forEach((l, i) => [l.at, l.price].forEach((v, c) => put(row + 1 + i, col + c, cell(v, l.isTheirs, lines[i]?.s[c] ?? above[c]))));
  for (let r = last + 1; r <= end; r++) for (const [c, s] of [[col, above[0]], [col + 1, above[1]]] as const) put(r, c, s ? { s } : undefined);
  return { ...tab, cells, looks: looks.length === tab.looks.length ? tab.looks : looks };
}
const hasSomething = (cell: TabCell | undefined) => cell?.v !== undefined || cell?.f !== undefined;

/** Cells that were put in a table whose formula isn't there any more. */
function withoutLoose(tab: Tab): Tab {
  let isNew = false;
  const cells = tab.cells.map((line, r) => {
    if (!line.some((c, i) => c?.grown && !tableOf(tab, r + 1, i + 1))) return line;
    isNew = true;
    return line.map((c, i) => (c?.grown && !tableOf(tab, r + 1, i + 1) ? (c.s ? { s: c.s } : undefined) : c));
  });
  return isNew ? { ...tab, cells } : tab;
}

/** Of something that no price is known of yet, only the headings are there. */
const NOTHING: Block = { rows: 1, cols: 2, cells: ['Date', 'Close'] };

/** Every table in these tabs with the prices that there are now. The same tabs come back when nothing is new. */
export function growTables(tabs: Tab[], calc: Calc): Tab[] {
  const next = tabs.map((tab) => {
    let now = withoutLoose(tab);
    tab.cells.forEach((line, r) => line.forEach((cell, c) => {
      if (!fillsTable(cell?.f)) return;
      const { v, asks } = calc.whole(tab.name, r + 1, c + 1);
      if (asks.length !== 1) return;
      // What is under a formula that was typed here can be about something else.
      const isNew = !!tab.changed?.[cellName(r + 1, c + 1)];
      if (v !== undefined && isBlock(v) && v.cols === 2) now = grow(now, r + 1, c + 1, v, asks[0], isNew);
      else if (isNew) now = grow(now, r + 1, c + 1, NOTHING, asks[0], true);
    }));
    return now;
  });
  return next.some((t, i) => t !== tabs[i]) ? next : tabs;
}

/** The book with these tables in one of its workbooks as they are now. */
export const growIn = (book: Book, key: string, prices: Prices | null, now: number): Book =>
  prices ? changeInside(book, key, (its) => {
    const tabs = growTables(its.tabs, calcOf(its, now, undefined, undefined, pricesFor(workbookIn(book, key)!, prices)));
    return tabs === its.tabs ? its : { ...its, tabs };
  }) : book;
