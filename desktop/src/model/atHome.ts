/**
 * What there is at home, for the day that you need to say so: what buying it again would cost by room, what a claim
 * would miss, and a list for the insurer.
 */
import { costNow, skippedGroups } from '../../../src/model/assetGroups';
import type { Asset } from '../../../src/model/extras';
import { nameAt, widthOfList } from './besideList';
import type { Book } from './book';
import { dateLabel } from './dates';
import { makeXlsx, type OutCell, type OutTab } from './makeXlsx';
import { partsFor, type Calc } from './sheetCalc';
import { partsOf } from './sheetFormula';
import { textIn } from './tabCalc';
import { cellIn, lookIn, sizeOf, type Tab } from './tabs';
import type { Things } from './things';

export const NO_ROOM = 'No room';
const known = (n: number) => (Number.isFinite(n) ? n : 0);

/** What is in a room now. */
export interface Room {
  name: string;
  count: number;
  /** What it cost, and what it costs to buy all of it again. */
  paid: number;
  anew: number;
  /** It only has a house or cars in it, which have an insurance of their own. */
  isApart: boolean;
}

/** The app's name for the kind that cars are in. */
const CARS = 'vehicles';

/** The ones that cost the most to buy again first. */
export function roomsOf({ inUse, config }: Things): Room[] {
  const apart = new Set([...skippedGroups(config), CARS]);
  const rooms = new Map<string, Asset[]>();
  for (const a of inUse) rooms.set(a.room || NO_ROOM, [...(rooms.get(a.room || NO_ROOM) ?? []), a]);
  return [...rooms]
    .map(([name, its]): Room => ({
      name,
      count: its.length,
      paid: its.reduce((n, a) => n + known(a.paid), 0),
      anew: its.reduce((n, a) => n + known(costNow(a)), 0),
      isApart: its.every((a) => apart.has(a.group.toLowerCase())),
    }))
    .sort((a, b) => b.anew - a.anew || a.name.localeCompare(b.name));
}

// ---- what a claim would miss ----

/** A price that is older than this says little about what a new one costs. */
const OLD_PRICE = 5;

/** Nothing says what a new one costs but what was paid for this one, years ago. */
export const hasOldPrice = (a: Asset) => a.age > OLD_PRICE && Number.isFinite(costNow(a)) && costNow(a) === a.paid;

const nameOf = ({ item }: Pick<Asset, 'item'>) => item.trim().toLowerCase();

/**
 * What is past its life, while there is a newer one by the same name. Such a thing is often gone without anybody having
 * written that down. One with something in its status was looked at.
 */
export function maybeGone({ inUse }: Things): Asset[] {
  return inUse.filter((a) => a.age > a.life && !a.status && inUse.some((b) => b.age < a.age && nameOf(b) === nameOf(a)));
}

// ---- the list for the insurer ----

export const isInsurersList = (name: string) => /^For the insurer \d{4}-\d\d-\d\d( \d+)?\.xlsx$/.test(name);

/** What can matter for a claim, also when it is a number. */
const PROOF = /serial|model|receipt|invoice|warrant|guarant|number|\bno\b/i;

/** The other columns of the list that say something about these things: their number and name. */
function sayingMore(tab: Tab, things: Things, rows: number[]): { col: number; name: string }[] {
  const [first, last] = widthOfList(tab, things);
  const has = Object.values(things.columns);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i).flatMap((col) => {
    const name = nameAt(tab, things, col);
    if (!name || has.includes(col)) return [];
    const cells = rows.map((r) => cellIn(tab, r, col)).filter((c) => c?.f === undefined && c?.v !== undefined && c.v !== '');
    return cells.some((c) => typeof c!.v === 'string' || PROOF.test(name)) ? [{ col, name }] : [];
  });
}

const HEAD_FILL = 'E6F2F6';
const head = (names: string[]): OutCell[] => names.map((v) => ({ v, look: 'head', fill: HEAD_FILL }));
const MONEY = '"$"#,##0';

/** A spreadsheet with what there is now in these rooms, room by room, the dearest things first. `today` is a date like 2026-12-26. */
export function insurersList(things: Things, tab: Tab, calc: Calc, rooms: string[], today: string, from: string): { bytes: Uint8Array; count: number } {
  const { columns, inUse } = things;
  const its = rooms.flatMap((room) => inUse.filter((a) => (a.room || NO_ROOM) === room).sort((a, b) => known(costNow(b)) - known(costNow(a)) || a.item.localeCompare(b.item)));
  const more = sayingMore(tab, things, its.map((a) => a.row));
  const text = textIn(tab, calc);
  const bought = (a: Asset): OutCell | undefined => {
    const v = columns.bought && calc.value(tab.name, a.row, columns.bought);
    return typeof v === 'number' ? { v: Math.floor(v), look: 'day' } : a.bought ? { v: a.bought } : undefined;
  };
  const amount = (n: number): OutCell | undefined => (Number.isFinite(n) && n > 0 ? { v: n, format: MONEY } : undefined);
  const basis = (a: Asset) => (!Number.isFinite(costNow(a)) ? 'Not known' : costNow(a) === a.paid ? 'What was paid' : 'What it costs now');
  const names = ['Room', 'What it is', 'Brand', ...more.map((m) => m.name), 'Bought', 'Paid', 'To buy again', 'That price is'];
  const [first, last] = [5, 4 + its.length];
  const letter = (name: string) => String.fromCharCode(65 + names.lastIndexOf(name));
  // More columns than letters doesn't happen with a list like this, and then the totals just have no formula.
  const sum = (name: string, v: number): OutCell => ({ v, f: names.length <= 26 ? `SUM(${letter(name)}${first}:${letter(name)}${last})` : undefined, look: 'sum', format: MONEY });
  const [paid, anew] = [its.reduce((n, a) => n + known(a.paid), 0), its.reduce((n, a) => n + known(costNow(a)), 0)];
  const list: OutTab = {
    name: 'What there is',
    widths: [14, 26, 18, ...more.map(() => 26), 13, 12, 13, 18],
    freeze: { rows: 4, columns: 2 },
    rows: [
      [{ v: `What there is at home on ${dateLabel(today)}`, look: 'head' }],
      [{ v: `${its.length} things in ${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'}` }],
      [],
      head(names),
      ...its.map((a) => [{ v: a.room || NO_ROOM }, { v: a.item }, { v: a.brand }, ...more.map(({ col }) => ({ v: (text[a.row - 1]?.[col - 1] ?? '').replace(/\s+/g, ' ').trim() })), bought(a), amount(a.paid), amount(costNow(a)), { v: basis(a) }]),
      [{ v: 'All of it', look: 'head' }, ...names.slice(1, -3).map(() => undefined), sum('Paid', paid), sum('To buy again', anew)],
    ],
  };
  const [roomAt, paidAt, anewAt] = [`'${list.name}'!$A$${first}:$A$${last}`, ...['Paid', 'To buy again'].map((n) => `'${list.name}'!$${letter(n)}$${first}:$${letter(n)}$${last}`)];
  const by = roomsOf(things).filter((r) => rooms.includes(r.name));
  const totals: OutTab = {
    name: 'By room',
    widths: [18, 10, 13, 13],
    freeze: { rows: 1, columns: 0 },
    rows: [
      head(['Room', 'Things', 'Paid', 'To buy again']),
      ...by.map((r, i): OutCell[] => [
        { v: r.name },
        { v: r.count, f: `COUNTIF(${roomAt},A${i + 2})` },
        { v: r.paid, f: `SUMIF(${roomAt},A${i + 2},${paidAt})`, format: MONEY },
        { v: r.anew, f: `SUMIF(${roomAt},A${i + 2},${anewAt})`, format: MONEY },
      ]),
      [{ v: 'All of it', look: 'head' }, ...[its.length, paid, anew].map((v, i): OutCell => ({ v, f: `SUM(${'BCD'[i]}2:${'BCD'[i]}${by.length + 1})`, look: 'sum', ...(i ? { format: MONEY } : {}) }))],
    ],
  };
  return { bytes: makeXlsx([list, totals], { program: 'Finance Tool', from }), count: its.length };
}

// ---- totals by room in the sheet itself ----

/** Rows are counted from 1. */
export interface RoomTable {
  first: number;
  last: number;
}

/**
 * How far down a formula goes that adds up something from the list, or null when it is about something else. The list can
 * have rows below that, which it misses then.
 */
function endInList(f: string, { all, last }: Things): number | null {
  const [parts, first] = [partsFor(f), all[0].row];
  if (!parts) return null;
  const ends = [...partsOf(parts)].flatMap((p) => (p.is === 'range' && !p.tab && p.top <= first && p.bottom >= (first + last) / 2 ? [p.bottom] : []));
  return ends.length ? Math.min(...ends) : null;
}

/** The rows below the list with a total for each room, and the headings above them. They say the same as what the tool shows beside the list. */
export function roomTotals(tab: Tab, things: Things): RoomTable | null {
  const { columns, all, last, planned } = things;
  const { room } = columns;
  if (!room) return null;
  const names = new Set(all.map((r) => r.room.toLowerCase()).filter(Boolean));
  const width = sizeOf(tab.cells).cols;
  const line = (row: number) => Array.from({ length: width }, (_, i) => cellIn(tab, row, i + 1));
  const isFilled = (row: number) => line(row).some((c) => c && (c.v !== undefined || c.f !== undefined));
  const isTotal = (row: number) => {
    const cells = line(row);
    return names.has(String(cells[room - 1]?.v ?? '').trim().toLowerCase())
      && cells.some((c) => c?.f !== undefined)
      && cells.every((c, i) => i === room - 1 || !c || (c.f === undefined ? c.v === undefined || c.v === '' : endInList(c.f, things) !== null));
  };
  const isWords = (row: number) => isFilled(row) && line(row).every((c) => c?.f === undefined && typeof (c?.v ?? '') === 'string');
  const from = Math.max(last, ...planned.map((p) => p.row)) + 1;
  let first = from;
  while (first <= tab.cells.length && !isTotal(first)) first++;
  let end = first;
  while (isTotal(end + 1)) end++;
  // One row by itself can be about anything.
  if (first > tab.cells.length || end === first) return null;
  while (first - 1 >= from && isWords(first - 1)) first--;
  return { first, last: end };
}

/** The totals by room, when no formula somewhere else needs them. */
export function roomTable(book: Book, tab: Tab, things: Things): RoomTable | null {
  const table = roomTotals(tab, things);
  if (!table) return null;
  const { first, last: end } = table;
  const isIn = (row: number) => row >= first && row <= end;
  for (const t of [...book.tabs, ...book.behind]) {
    for (const [r, cells] of t.cells.entries()) {
      if (t.name === tab.name && isIn(r + 1)) continue;
      for (const c of cells) {
        const parts = c?.f === undefined ? null : partsFor(c.f);
        if (!parts) continue;
        for (const p of partsOf(parts)) {
          if ((p.is !== 'cell' && p.is !== 'range') || (p.tab ?? t.name).toLowerCase() !== tab.name.toLowerCase()) continue;
          const [top, bottom] = p.is === 'cell' ? [p.row, p.row] : [p.top, p.bottom];
          // A range over the whole column has these totals in it by accident.
          if (top <= end && bottom >= first && Number.isFinite(bottom)) return null;
        }
      }
    }
  }
  return table;
}

// ---- the list's own totals ----

/** A cell outside the list that adds up one of its columns. */
export interface ListTotal {
  row: number;
  col: number;
  /** What the column is called that it stands in. */
  name: string;
  value: number;
  format?: string;
  /** So many things at the end of the list aren't in it. */
  misses: number;
}

/** The totals above the list, and right below it, by column. */
export function listTotals(tab: Tab, calc: Calc, things: Things): ListTotal[] {
  const { head, last, planned } = things;
  const [from, to] = widthOfList(tab, things);
  const end = Math.min(roomTotals(tab, things)?.first ?? Infinity, ...planned.map((p) => p.row), tab.cells.length + 1);
  const rows = tab.cells.flatMap((_, i) => (i + 1 < head || (i + 1 > last && i + 1 < end) ? [i + 1] : []));
  return rows.flatMap((row) => Array.from({ length: to - from + 1 }, (_, i) => from + i).flatMap((col): ListTotal[] => {
    const f = cellIn(tab, row, col)?.f;
    const name = nameAt(tab, things, col);
    const bottom = f === undefined || !name ? null : endInList(f, things);
    if (bottom === null) return [];
    const value = calc.value(tab.name, row, col);
    return typeof value === 'number' ? [{ row, col, name, value, format: lookIn(tab, row, col).format, misses: things.all.filter((r) => r.row > bottom).length }] : [];
  }));
}
