/**
 * Reads the values and formulas out of an .xlsx file, as Google Sheets writes it (File > Download > Microsoft Excel),
 * and how the numbers in it are written. Colours, charts and the rest are ignored.
 */
import { strFromU8, unzipSync, type Unzipped } from 'fflate';

export type CellValue = string | number | boolean;

export interface Cell {
  /** The saved value. Missing when the cell only has a formula with no result, or an error. */
  v?: CellValue;
  /** The formula without its "=". Filled-down formulas are written out in full. */
  f?: string;
  /** The number of its style. */
  s?: number;
}

/** "AB" -> 28 */
export function colNumber(letters: string): number {
  let n = 0;
  for (const c of letters) n = n * 26 + c.charCodeAt(0) - 64;
  return n;
}

/** 28 -> "AB" */
export function colLetters(n: number): string {
  let s = '';
  for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

/** Cells by row and column, both counted from 1. */
export class Grid {
  private rows = new Map<number, Map<number, Cell>>();
  /** How deep each column that folds away is under another one, and which columns are out of sight. */
  folds = new Map<number, number>();
  hidden = new Set<number>();
  lastRow = 0;
  lastCol = 0;

  /** `formats` has how numbers are written, by the number of the style. */
  constructor(private formats: string[] = []) {}

  set(row: number, col: number, cell: Cell) {
    let r = this.rows.get(row);
    if (!r) this.rows.set(row, (r = new Map()));
    r.set(col, cell);
    if (row > this.lastRow) this.lastRow = row;
    if (col > this.lastCol) this.lastCol = col;
  }

  get(row: number, col: number): Cell | undefined {
    return this.rows.get(row)?.get(col);
  }

  value(row: number, col: number): CellValue | undefined {
    return this.get(row, col)?.v;
  }

  /** The value as text, the way it would be typed: 2026120101, not 2026120101.0. */
  text(row: number, col: number): string {
    const v = this.value(row, col);
    return v === undefined ? '' : String(v);
  }

  number(row: number, col: number): number | null {
    const v = this.value(row, col);
    return typeof v === 'number' ? v : null;
  }

  formula(row: number, col: number): string {
    return this.get(row, col)?.f ?? '';
  }

  /** Such as "0.00%". */
  format(row: number, col: number): string {
    return this.formats[this.get(row, col)?.s ?? 0] ?? 'General';
  }

  *cells(): Generator<[number, number, Cell]> {
    for (const [r, cols] of this.rows) for (const [c, cell] of cols) yield [r, c, cell];
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string) =>
  s.includes('&') ? s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e] ?? all))) : s;

const attr = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`));
  return m ? unescape(m[1]) : undefined;
};

/** All the <t> pieces of a text, without the reading aids some languages add. */
const joinText = (xml: string) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescape(m[1])).join('');

/** Moves the relative parts of a formula, as filling it down or across does. */
export function shiftFormula(f: string, down: number, across: number): string {
  if (!down && !across) return f;
  // Leaves quoted text and tab names in quotes alone.
  return f.replace(/"[^"]*"|'[^']*'|(\$?)\b([A-Z]{1,3})(\$?)(\d+)\b(?!\()/g, (all, a: string, col: string, b: string, row: string) => {
    if (!col) return all;
    const c = a ? col : colLetters(colNumber(col) + across);
    const r = b ? row : String(Number(row) + down);
    return `${a}${c}${b}${r}`;
  });
}

/** The number formats that a file doesn't have to spell out. */
const USUAL_FORMATS: Record<string, string> = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%',
  14: 'd/mm/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'd/mm/yyyy h:mm',
};

/** How each style writes its numbers. */
function readFormats(xml: string): string[] {
  const own = new Map<string, string>();
  for (const m of xml.matchAll(/<numFmt\s([^>]*?)\/?>/g)) own.set(attr(m[1], 'numFmtId') ?? '', attr(m[1], 'formatCode') ?? '');
  const cells = xml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? '';
  return [...cells.matchAll(/<xf\s([^>]*?)\/?>/g)].map((m) => {
    const id = attr(m[1], 'numFmtId') ?? '0';
    return own.get(id) ?? USUAL_FORMATS[id] ?? 'General';
  });
}

function readSheet(xml: string, strings: string[], formats: string[]): Grid {
  const grid = new Grid(formats);
  for (const m of xml.match(/<cols>([\s\S]*?)<\/cols>/)?.[1].matchAll(/<col\s([^>]*?)\/?>/g) ?? []) {
    const [level, isHidden] = [Number(attr(m[1], 'outlineLevel') ?? 0), attr(m[1], 'hidden') === '1'];
    for (let c = Number(attr(m[1], 'min')); (level || isHidden) && c <= Number(attr(m[1], 'max')); c++) {
      if (level) grid.folds.set(c, level);
      if (isHidden) grid.hidden.add(c);
    }
  }
  const shared = new Map<string, { f: string; row: number; col: number }>();
  for (const m of xml.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const body = m[2];
    if (!body) continue;
    const ref = attr(m[1], 'r')?.match(/^([A-Z]+)(\d+)$/);
    if (!ref) continue;
    const row = Number(ref[2]);
    const col = colNumber(ref[1]);
    const type = attr(m[1], 't');
    const style = Number(attr(m[1], 's') ?? 0);
    const cell: Cell = style ? { s: style } : {};
    const raw = body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1];
    if (type === 'inlineStr') cell.v = joinText(body);
    else if (raw !== undefined) {
      if (type === 's') cell.v = strings[Number(raw)] ?? '';
      else if (type === 'str') cell.v = unescape(raw);
      else if (type === 'b') cell.v = raw === '1';
      else if (type !== 'e') cell.v = Number(raw);
    }
    const f = body.match(/<f(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/f>)/);
    if (f) {
      const id = f[1] && attr(f[1], 't') === 'shared' ? attr(f[1], 'si') : undefined;
      const own = f[2] ? unescape(f[2]) : '';
      if (id !== undefined && own) shared.set(id, { f: own, row, col });
      const first = id !== undefined && !own ? shared.get(id) : undefined;
      const text = first ? shiftFormula(first.f, row - first.row, col - first.col) : own;
      if (text) cell.f = text;
    }
    if (cell.v !== undefined || cell.f) grid.set(row, col, cell);
  }
  return grid;
}

export interface Workbook {
  names: string[];
  /** Read on first use, then kept. */
  sheet(name: string): Grid | null;
}

export function openWorkbook(bytes: Uint8Array): Workbook {
  let files: Unzipped;
  try {
    files = unzipSync(bytes, { filter: (f) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/.test(f.name) });
  } catch {
    throw new Error('This file isn’t a spreadsheet the tool can open. In Google Sheets, use File > Download > Microsoft Excel (.xlsx).');
  }
  const book = files['xl/workbook.xml'];
  const rels = files['xl/_rels/workbook.xml.rels'];
  if (!book || !rels) throw new Error('This file isn’t a spreadsheet the tool can open. In Google Sheets, use File > Download > Microsoft Excel (.xlsx).');
  const target = new Map<string, string>();
  for (const m of strFromU8(rels).matchAll(/<Relationship\s([^>]*?)\/?>/g)) {
    const id = attr(m[1], 'Id');
    const to = attr(m[1], 'Target');
    if (id && to) target.set(id, to.startsWith('/') ? to.slice(1) : `xl/${to}`);
  }
  const sheets = new Map<string, string>();
  for (const m of strFromU8(book).matchAll(/<sheet\s([^>]*?)\/?>/g)) {
    const name = attr(m[1], 'name');
    const path = target.get(attr(m[1], 'r:id') ?? '');
    if (name && path) sheets.set(name, path);
  }
  let strings: string[] | undefined;
  const formats = files['xl/styles.xml'] ? readFormats(strFromU8(files['xl/styles.xml'])) : [];
  const done = new Map<string, Grid>();
  return {
    names: [...sheets.keys()],
    sheet(name) {
      const had = done.get(name);
      if (had) return had;
      const file = files[sheets.get(name) ?? ''];
      if (!file) return null;
      strings ??= files['xl/sharedStrings.xml'] ? [...strFromU8(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => joinText(m[1] ?? '')) : [];
      const grid = readSheet(strFromU8(file), strings, formats);
      done.set(name, grid);
      return grid;
    },
  };
}
