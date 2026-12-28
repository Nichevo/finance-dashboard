/**
 * The other tabs in the spreadsheet copy, with their formulas. Those look at the planning tab where Google has it, and
 * the copy's own is laid out otherwise. So a tab beside them has the figures where the formulas look for them, each of
 * them taken from the copy's own tabs.
 */
import type { Book } from './book';
import { toSerial } from './dates';
import type { Figures } from './figures';
import type { Worths } from './holdings';
import type { OutCell, OutTab } from './makeXlsx';
import { ownCells, planPlaces } from './ownCells';
import { partsFor, PRICE, type Market } from './sheetCalc';
import { Fault, partsOf, type One, type Part } from './sheetFormula';
import { FUNCTIONS } from './sheetFunctions';
import { calcOf } from './tabCalc';
import { hiddenHere } from './tabHidden';
import { cellIn, inView, looksIn, sizeOf, widthOf } from './tabs';

/** Functions that a file has under another name, and those that other programs work out in a way of their own. */
const NEWER = new Set(['IFS', 'SWITCH', 'XLOOKUP', 'CONCAT', 'TEXTJOIN', 'MINIFS', 'MAXIFS', 'XOR', 'IFNA', 'DAYS']);
const OTHERWISE = new Set(['LET', 'FILTER', 'FORMULATEXT', 'REGEXMATCH', 'REGEXEXTRACT', 'REGEXREPLACE']);
/** Whether Google fills the cells around it as well. The copy has the values of those, and Google wouldn't write over them. */
const spreads = (p: Part) => p.is === 'call' && (/^IMPORT(DATA|RANGE|HTML|XML|FEED)$/.test(p.name) || (p.name === PRICE && p.parts.length > 2));
/** The most that a file can have: letters in the name of a tab, and rows in it. */
const [LONGEST, LAST_ROW] = [31, 1_048_576];

export interface TabsCopy {
  tabs: OutTab[];
  /** The tab with the planning figures where Google has them, when the others look at that. */
  plan?: string;
  /** How many formulas only have their value here, because they look at the bank tab. */
  noRows: number;
}

/** Does something with the parts of a formula that aren't a text in quotes. */
const outside = (f: string, how: (part: string) => string) =>
  f
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) => (i % 2 ? part : how(part)))
    .join('');

const quoted = (name: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`);

function literal(v: One): string {
  if (v instanceof Fault) return `"${v.name}"`;
  if (typeof v === 'string') return `"${v.replace(/"/g, '""')}"`;
  return typeof v === 'boolean' ? String(v).toUpperCase() : String(v ?? '""');
}

/** The width of a column in characters. The opposite of `pixels` in xlsx.ts. */
const characters = (width: number) => Number((width / 8 + 0.13).toFixed(2));
const shown = (v: One): Pick<OutCell, 'v' | 'fault'> => (v instanceof Fault ? { fault: v.name } : v === null ? {} : { v });

/** Names for the tabs that every program takes, and that no other tab has. */
class Names {
  private readonly used: Set<string>;
  private readonly names = new Map<string, string>();

  constructor(taken: string[]) {
    this.used = new Set(taken.map((n) => n.toLowerCase()));
  }

  add(tab: string, wanted = tab): string {
    const plain = wanted.replace(/[[\]*?/\\:]/g, ' ');
    let name = plain.slice(0, LONGEST);
    for (let n = 2; this.used.has(name.toLowerCase()); n++) name = `${plain.slice(0, LONGEST - 5)} (${n})`;
    this.used.add(name.toLowerCase());
    this.names.set(tab.toLowerCase(), name);
    return name;
  }

  of(tab: string): string | undefined {
    return this.names.get(tab.toLowerCase());
  }
}

const TAB = /(?:'((?:[^']|'')+)'|([A-Za-z_][\w.]*))!/g;
/** A range that goes on to the end of the tab, such as "B4:B". Other programs want to know where that is. */
const OPEN = /(\$?[A-Za-z]{1,3}\$?\d+:\$?[A-Za-z]{1,3})(?![\w$(])/g;

/** The formula as the copy can have it, with the names that the tabs have there. Null when only its value can be there. */
function written(f: string, v: One, names: Names): string | null {
  const parts = partsFor(f);
  if (!parts || spreads(parts)) return null;
  const [functions, tabs] = [new Set<string>(), new Set<string>()];
  let isOpen = false;
  for (const p of partsOf(parts)) {
    if (p.is === 'call') functions.add(p.name);
    if (p.is !== 'cell' && p.is !== 'range') continue;
    if (p.tab !== undefined) tabs.add(p.tab);
    if (p.is === 'range' && p.bottom === Infinity) isOpen = true;
  }
  if ([...tabs].some((t) => !names.of(t))) return null;
  // There are tens of thousands of formulas, so each of them only gets what it needs.
  let text = /[\r\n\t]/.test(f) ? outside(f, (part) => part.replace(/\s+/g, ' ')) : f;
  if ([...tabs].some((t) => names.of(t) !== t)) text = outside(text, (part) => part.replace(TAB, (_, a?: string, b?: string) => `${quoted(names.of(a === undefined ? b! : a.replace(/''/g, "'"))!)}!`));
  if (isOpen) text = outside(text, (part) => part.replace(OPEN, (range) => `${range}${LAST_ROW}`));
  const all = [...functions];
  // Google itself writes what no other program knows in this way. It works again when the copy goes back to Google.
  if (all.some((name) => OTHERWISE.has(name) || !Object.hasOwn(FUNCTIONS, name))) return `IFERROR(__xludf.DUMMYFUNCTION("${text.replace(/"/g, '""')}"),${literal(v)})`;
  if (!all.some((name) => NEWER.has(name))) return text;
  return outside(text, (part) => part.replace(/\b[A-Za-z]+(?=\()/g, (name) => (NEWER.has(name.toUpperCase()) ? `_xlfn.${name.toUpperCase()}` : name)));
}

/** Where the copy has its own figures: `at` says it for one of a month, such as "Planning!K17". */
export interface OwnFigures {
  figures: Figures;
  worths: Worths;
  at: (key: string, month: string) => string | undefined;
}

/** `taken` are the names that the copy's own tabs have. Another workbook has no figures of the tool in it. */
export function tabsCopy(book: Book, now: number, taken: string[], ours?: OwnFigures, market?: Market): TabsCopy {
  if (!book.tabs.length) return { tabs: [], noRows: 0 };
  const calc = calcOf(book, now, ours?.figures, ours?.worths, market);
  const place = book.google?.plan;
  const bankTab = book.google?.tab;
  const names = new Names(taken);
  for (const t of book.tabs) names.add(t.name);
  const plan = place && names.add(place.tab, `${place.tab} in Google`);
  let noRows = 0;
  /** Every formula, with the tab that it is in. Those of the planning tab come along when another one looks at them. */
  const formulas: [tab: string, f: string][] = [];

  const tabs = book.tabs.map((t): OutTab => {
    const { rows, cols } = sizeOf(t.cells);
    const hidden = hiddenHere(t, 'cols');
    const columns = Array.from({ length: cols }, (_, i) => i + 1);
    return {
      name: names.of(t.name)!,
      widths: columns.map((c) => characters(widthOf(t, c))),
      hidden: columns.map((c) => hidden.has(c)),
      hiddenRows: [...hiddenHere(t, 'rows')],
      freeze: { rows: Math.min(inView(t).rows, rows), columns: Math.min(inView(t).cols, cols) },
      rows: t.cells.map((line, r) =>
        Array.from(line, (cell, c): OutCell | undefined => {
          if (!cell) return undefined;
          const like = t.looks[cell.s ?? 0] ?? {};
          if (cell.f === undefined) return { v: cell.v, like };
          const v = calc.value(t.name, r + 1, c + 1);
          const f = written(cell.f, v, names);
          if (f !== null) formulas.push([t.name, cell.f]);
          else if (bankTab !== undefined && looksIn(cell.f, bankTab)) noRows++;
          return { ...shown(v), ...(f === null ? {} : { f }), like };
        }),
      ),
    };
  });
  if (!place || !plan || !ours) return { tabs, noRows };

  const own = ownCells(book, ours.figures, ours.worths);
  const behind = book.behind.find((t) => t.name === place.tab);
  const { keyIn, aheadIn, whenIn } = planPlaces(place);
  const size = { rows: Math.max(sizeOf(behind?.cells ?? []).rows, ...whenIn.keys()), cols: Math.max(sizeOf(behind?.cells ?? []).cols, ...keyIn.keys(), ...Object.values(place.ahead ?? {})) };
  /** Where the copy's own tabs have this figure. A budget only has its value. */
  const linked = (row: number, col: number): string | undefined => {
    const [key, when] = [keyIn.get(col) ?? aheadIn.get(col), whenIn.get(row)];
    return key !== undefined && when?.length === 7 ? ours.at(key, when) : undefined;
  };
  const rows: (OutCell | undefined)[][] = [];
  const done = new Set<number>();
  const fill = (row: number, col: number) => {
    const id = row * 1000 + col;
    if (done.has(id)) return;
    done.add(id);
    const had = own(place.tab, row, col);
    if (had === null) return;
    const line = (rows[row - 1] ??= []);
    if (had !== undefined) {
      line[col - 1] = { v: had, f: linked(row, col) };
      return;
    }
    const cell = cellIn(behind, row, col);
    if (!cell) return;
    const v = calc.value(place.tab, row, col);
    const f = cell.f === undefined ? null : written(cell.f, v, names);
    const when = whenIn.get(row);
    line[col - 1] = { ...shown(v), ...(f === null ? {} : { f }), ...(when?.length === 7 && v === toSerial(`${when}-01`) ? { look: 'month' } : {}) };
    if (f !== null) formulas.push([place.tab, cell.f!]);
  };
  for (let next = formulas.pop(); next; next = formulas.pop()) {
    const [tab, f] = next;
    for (const p of partsOf(partsFor(f)!)) {
      if ((p.is !== 'cell' && p.is !== 'range') || (p.tab ?? tab).toLowerCase() !== place.tab.toLowerCase()) continue;
      const { top, left, bottom, right } = p.is === 'range' ? p : { top: p.row, left: p.col, bottom: p.row, right: p.col };
      for (let r = top; r <= Math.min(bottom, size.rows); r++) for (let c = left; c <= Math.min(right, size.cols); c++) fill(r, c);
    }
  }
  if (!rows.length) return { tabs, noRows };
  return { tabs: [...tabs, { name: plan, rows: Array.from(rows, (line) => line ?? []), widths: Array.from({ length: size.cols }, () => 12) }], plan, noRows };
}
