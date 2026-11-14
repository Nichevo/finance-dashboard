/** One spreadsheet tab, as rows keyed by the header row's column names. */
export interface Table {
  name: string;
  columns: string[];
  rows: Record<string, string>[];
}

/** Everything the app knows about the workbook, keyed by tab name. */
export type Workbook = Record<string, Table>;

/** Turns a 2D array of cell values (first row = headers) into a Table. */
export function toTable(name: string, values: string[][]): Table {
  const [header = [], ...body] = values;
  const columns = header.map((h) => h.trim());
  const rows = body
    .filter((r) => r.some((c) => c !== undefined && String(c).trim() !== ''))
    .map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] === undefined ? '' : String(r[i])])));
  return { name, columns, rows };
}

/** Parses a cell like "1,234.50", "$1,234", "(250)" or "-12%" into a number. */
export function toNumber(cell: string | undefined): number {
  if (cell === undefined) return NaN;
  let s = cell.trim();
  if (s === '') return NaN;
  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1);
  }
  const percent = s.endsWith('%');
  s = s.replace(/[^0-9.\-]/g, '');
  let n = Number(s);
  if (Number.isNaN(n) || s === '' || s === '-') return NaN;
  if (percent) n /= 100;
  return negative ? -n : n;
}
