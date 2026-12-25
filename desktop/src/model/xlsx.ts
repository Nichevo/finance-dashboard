/**
 * Reads the values and formulas out of an .xlsx file, as Google Sheets writes it (File > Download > Microsoft Excel),
 * and what the cells look like: how numbers are written, and the colours. Charts and the rest are ignored.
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

/** What the cells with the same style look like. Only what isn't usual is there. */
export interface Look {
  /** How numbers are written, such as "0.00%". */
  format?: string;
  /** The colours behind it and of the text, such as "FFF7CC". */
  fill?: string;
  ink?: string;
  bold?: true;
  italic?: true;
  side?: 'left' | 'center' | 'right';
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
  hiddenRows = new Set<number>();
  /** How wide columns are, in pixels, and how many rows and columns stay in view. */
  widths = new Map<number, number>();
  frozen = { rows: 0, cols: 0 };
  /** Empty cells with a colour behind them, with the number of their style. */
  filled: [row: number, col: number, s: number][] = [];
  lastRow = 0;
  lastCol = 0;

  /** `looks` has what a cell looks like, by the number of its style. */
  constructor(readonly looks: Look[] = []) {}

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
    return this.looks[this.get(row, col)?.s ?? 0]?.format ?? 'General';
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

/**
 * Moves the relative parts of a formula, as filling it down or across does. What is moved off the sheet becomes #REF!,
 * the way that Google does it.
 */
export function shiftFormula(f: string, down: number, across: number): string {
  if (!down && !across) return f;
  const column = (fixed: string, letters: string) => (fixed ? letters : colLetters(colNumber(letters) + across));
  const line = (fixed: string, row: string) => (fixed ? row : Number(row) + down > 0 ? String(Number(row) + down) : '');
  // Leaves quoted text and the names of tabs alone.
  return f.replace(/"[^"]*"|'[^']*'|(\$?)\b([A-Z]{1,3})(\$?)(\d+)\b(?![(!])|(\$?)\b(?:([A-Z]{1,3}):(\$?)([A-Z]{1,3})|(\d+):(\$?)(\d+))\b(?![(!\d])/g, (all, a: string, col: string, b: string, row: string, c: string, from: string, d: string, to: string, top: string, e: string, bottom: string) => {
    if (col) return column(a, col) && line(b, row) ? `${a}${column(a, col)}${b}${line(b, row)}` : '#REF!';
    if (from) return column(c, from) && column(d, to) ? `${c}${column(c, from)}:${d}${column(d, to)}` : '#REF!';
    if (top) return line(c, top) && line(e, bottom) ? `${c}${line(c, top)}:${e}${line(e, bottom)}` : '#REF!';
    return all;
  });
}

/** The number formats that a file doesn't have to spell out. */
const USUAL_FORMATS: Record<string, string> = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%',
  14: 'd/mm/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'd/mm/yyyy h:mm',
};

/** "FF9FC5E8" -> "9FC5E8". Colours that go by a theme are left as usual. */
const colourIn = (xml: string | undefined) => xml?.match(/rgb="[0-9A-F]{2}([0-9A-F]{6})"/i)?.[1].toUpperCase();

/** What each style looks like. */
function readLooks(xml: string): Look[] {
  const own = new Map<string, string>();
  for (const m of xml.matchAll(/<numFmt\s([^>]*?)\/?>/g)) own.set(attr(m[1], 'numFmtId') ?? '', attr(m[1], 'formatCode') ?? '');
  const list = (name: string, one: string) => [...(xml.match(new RegExp(`<${name}[ >][\\s\\S]*?</${name}>`))?.[0] ?? '').matchAll(new RegExp(`<${one}(?:\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${one}>)`, 'g'))].map((m) => m[1] ?? '');
  const fonts = list('fonts', 'font').map((f): Look => {
    const ink = colourIn(f.match(/<color\s[^>]*>/)?.[0]);
    return { ...(ink && ink !== '000000' ? { ink } : {}), ...(/<b(?:\s*\/>|\s+val="1")/.test(f) ? { bold: true } : {}), ...(/<i(?:\s*\/>|\s+val="1")/.test(f) ? { italic: true } : {}) };
  });
  const fills = list('fills', 'fill').map((f) => (/patternType="solid"/.test(f) ? colourIn(f.match(/<fgColor\s[^>]*>/)?.[0]) : undefined));
  const cells = xml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? '';
  return [...cells.matchAll(/<xf\s([^>]*?)(?:\/>|>([\s\S]*?)<\/xf>)/g)].map((m) => {
    const id = attr(m[1], 'numFmtId') ?? '0';
    const format = own.get(id) ?? USUAL_FORMATS[id];
    const fill = fills[Number(attr(m[1], 'fillId') ?? 0)];
    const side = m[2]?.match(/horizontal="(left|center|right)"/)?.[1] as Look['side'];
    return { ...(format ? { format } : {}), ...(fill && fill !== 'FFFFFF' ? { fill } : {}), ...fonts[Number(attr(m[1], 'fontId') ?? 0)], ...(side ? { side } : {}) };
  });
}

/** Google writes a column of 100 pixels as 12.63. */
const pixels = (width: number) => Math.round((width - 0.13) * 8);

function readSheet(xml: string, strings: string[], looks: Look[]): Grid {
  const grid = new Grid(looks);
  const pane = xml.match(/<pane\s([^>]*?)\/?>/)?.[1];
  if (pane && attr(pane, 'state') === 'frozen') grid.frozen = { rows: Number(attr(pane, 'ySplit') ?? 0), cols: Number(attr(pane, 'xSplit') ?? 0) };
  for (const m of xml.matchAll(/<row\s([^>]*?)\/?>/g)) if (attr(m[1], 'hidden') === '1') grid.hiddenRows.add(Number(attr(m[1], 'r')));
  for (const m of xml.match(/<cols>([\s\S]*?)<\/cols>/)?.[1].matchAll(/<col\s([^>]*?)\/?>/g) ?? []) {
    const [level, isHidden, width] = [Number(attr(m[1], 'outlineLevel') ?? 0), attr(m[1], 'hidden') === '1', Number(attr(m[1], 'width') ?? 0)];
    // The last one can go on for thousands of columns that have nothing in them.
    for (let c = Number(attr(m[1], 'min')); c <= Math.min(Number(attr(m[1], 'max')), 1000); c++) {
      if (level) grid.folds.set(c, level);
      if (isHidden) grid.hidden.add(c);
      if (width) grid.widths.set(c, pixels(width));
    }
  }
  const shared = new Map<string, { f: string; row: number; col: number }>();
  for (const m of xml.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const body = m[2];
    const style = Number(attr(m[1], 's') ?? 0);
    if (!body && !looks[style]?.fill) continue;
    const ref = attr(m[1], 'r')?.match(/^([A-Z]+)(\d+)$/);
    if (!ref) continue;
    const row = Number(ref[2]);
    const col = colNumber(ref[1]);
    if (!body) {
      grid.filled.push([row, col, style]);
      continue;
    }
    const type = attr(m[1], 't');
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
    else if (looks[style]?.fill) grid.filled.push([row, col, style]);
  }
  return grid;
}

export interface Workbook {
  names: string[];
  /** The names of the sheets that are hidden. */
  hidden: Set<string>;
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
  const hidden = new Set<string>();
  for (const m of strFromU8(book).matchAll(/<sheet\s([^>]*?)\/?>/g)) {
    const name = attr(m[1], 'name');
    const path = target.get(attr(m[1], 'r:id') ?? '');
    if (name && path) sheets.set(name, path);
    if (name && /hidden/i.test(attr(m[1], 'state') ?? '')) hidden.add(name);
  }
  let strings: string[] | undefined;
  const looks = files['xl/styles.xml'] ? readLooks(strFromU8(files['xl/styles.xml'])) : [];
  const done = new Map<string, Grid>();
  return {
    names: [...sheets.keys()],
    hidden,
    sheet(name) {
      const had = done.get(name);
      if (had) return had;
      const file = files[sheets.get(name) ?? ''];
      if (!file) return null;
      strings ??= files['xl/sharedStrings.xml'] ? [...strFromU8(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => joinText(m[1] ?? '')) : [];
      const grid = readSheet(strFromU8(file), strings, looks);
      done.set(name, grid);
      return grid;
    },
  };
}
