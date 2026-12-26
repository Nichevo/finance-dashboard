/**
 * Finds the shares in a spreadsheet where each of them has a line with its value worked out from a price that Google
 * looks up, such as =12.5*GOOGLEFINANCE("NZE:ZZZQ"). What the columns are called doesn't matter.
 */
import type { Book } from './book';
import { holdingCalled, readSymbol, type Share } from './shares';
import type { Calc, Input } from './sheetCalc';
import { Fault } from './sheetFormula';
import { sizeOf, type Tab } from './tabs';
import { squash } from './text';
import type { Grid, Workbook } from './xlsx';

/** A share as the sheet has it. `at` is what the sheet says that it is in. */
export type FoundShare = Omit<Share, 'in'> & { at: string };

/** What Yahoo puts behind a symbol for each exchange. The American ones have nothing there. */
const BEHIND: Record<string, string> = {
  NZE: '.NZ', NZX: '.NZ', ASX: '.AX', LON: '.L', LSE: '.L', TSE: '.TO', CVE: '.V', HKG: '.HK', TYO: '.T', SGX: '.SI', ETR: '.DE', FRA: '.F', EPA: '.PA', AMS: '.AS', EBR: '.BR', BIT: '.MI', BME: '.MC', SWX: '.SW', VTX: '.SW', STO: '.ST', CPH: '.CO', HEL: '.HE', OSL: '.OL', SHA: '.SS', SHE: '.SZ', KRX: '.KS', TPE: '.TW', NSE: '.NS', BOM: '.BO',
  NASDAQ: '', NYSE: '', NYSEARCA: '', NYSEAMERICAN: '', BATS: '', OTCMKTS: '',
};

/** The indexes that people compare their shares with. Google and Yahoo have names of their own for each of them. */
const INDEXES: Record<string, string> = {
  'INDEXNZE:NZ50': '^NZ50', 'INDEXASX:XJO': '^AXJO', 'INDEXSP:.INX': '^GSPC', 'INDEXDJX:.DJI': '^DJI', 'INDEXNASDAQ:.IXIC': '^IXIC', 'INDEXNASDAQ:NDX': '^NDX', 'INDEXFTSE:UKX': '^FTSE', 'INDEXDB:DAX': '^GDAXI', 'INDEXNIKKEI:NI225': '^N225', 'INDEXHANGSENG:HSI': '^HSI', 'INDEXCBOE:VIX': '^VIX',
};

/** Yahoo's symbol for Google's "NZE:ZZZQ". Null when the exchange isn't known. */
export function fromGoogleSymbol(exchange: string, ticker: string): string | null {
  const index = INDEXES[`${exchange}:${ticker}`.toUpperCase()];
  if (index) return index;
  const [behind, t] = [exchange ? BEHIND[exchange.toUpperCase()] : '', ticker.toUpperCase()];
  if (behind === undefined) return null;
  // Yahoo has a line where Google has a dot, as in BRK.B, and four numbers in Hong Kong.
  return readSymbol(`${behind === '.HK' ? t.padStart(4, '0') : t.replace(/\./g, '-')}${behind}`);
}

const ASKED = /GOOGLEFINANCE\(\s*"([^"]*)"/gi;

/** Google leaves its own functions as text in an .xlsx file, with every quote in there twice. */
const inGoogle = (formula: string) => formula.match(/DUMMYFUNCTION\("([\s\S]*)"\)\s*,/)?.[1].replace(/""/g, '"') ?? formula;

/** How many, and of what. Null when the formula is about something else. */
export function fromFormula(formula: string): { units: number; symbol: string } | null {
  const f = inGoogle(formula).replace(/^=/, '').trim();
  const units = f.match(/^([\d,]*\.?\d+)\s*\*/)?.[1];
  if (!units) return null;
  const asked = [...f.matchAll(ASKED)].map((m) => m[1].split(':'));
  const shares = asked.filter(([a]) => a.toUpperCase() !== 'CURRENCY');
  const [exchange, ticker] = shares.find((x) => x.length === 2) ?? ['', shares[0]?.[0]];
  // Money in another currency only needs its rate: 100*GOOGLEFINANCE("CURRENCY:USDNZD").
  const money = !shares.length && asked[0]?.[1]?.match(/^([A-Z]{3})NZD$/i)?.[1];
  const symbol = money ? `$${money.toUpperCase()}` : ticker ? fromGoogleSymbol(exchange, ticker) : null;
  return symbol ? { units: Number(units.replace(/,/g, '')), symbol } : null;
}

/** "Zedcorp (ZZZQ, ASX) – 12.5 shares" -> "Zedcorp", because the rest is in columns of its own here. */
function shortName(name: string): string {
  const short = squash(name.replace(/\s[–—-]\s[\d.,]+\s.*$/, '').replace(/\(([A-Z\d.]+)(,\s*[A-Z]+|\s[A-Z]+)?\)/g, ' '));
  return short.length > 1 ? short : squash(name);
}

/** What a share is found by. */
interface Lines extends Pick<Grid, 'lastCol' | 'number' | 'value' | 'text'> {
  cells(): Iterable<[row: number, col: number, cell: Input]>;
}

function inGrid(grid: Lines): FoundShare[] {
  const found = new Map<number, { units: number; symbol: string }>();
  const rows = new Set<number>();
  for (const [row, , cell] of grid.cells()) {
    rows.add(row);
    const its = cell.f && !found.has(row) ? fromFormula(cell.f) : null;
    if (its) found.set(row, its);
  }
  if (!found.size) return [];
  // One of the columns may have the units as well. There, a share can have them without a formula for its value.
  const cols = Array.from({ length: grid.lastCol }, (_, i) => i + 1);
  const inUnits = (col: number) => [...found].filter(([row, x]) => Math.abs((grid.number(row, col) ?? NaN) - x.units) < 1e-6).length;
  const units = cols.map((col) => ({ col, n: inUnits(col) })).sort((a, b) => b.n - a.n)[0];
  const words = (row: number) => cols.flatMap((col) => (typeof grid.value(row, col) === 'string' ? [squash(grid.text(row, col))] : [])).filter(Boolean);
  if (units.n > found.size / 2) {
    for (const row of rows) {
      const n = grid.number(row, units.col);
      const ticker = found.has(row) ? undefined : words(row)[1]?.match(/\(([A-Z][A-Z\d.]{1,5})\)/)?.[1];
      const symbol = n && ticker ? fromGoogleSymbol('NZE', ticker) : null;
      if (n && symbol) found.set(row, { units: n, symbol });
    }
  }
  return [...found].sort(([a], [b]) => a - b).flatMap(([row, its]) => {
    const [at = '', name = ''] = words(row);
    return name ? [{ at, name: shortName(name), ...its }] : [];
  });
}

/** The shares in the tab that has the most of them. */
export const findShares = (workbook: Workbook): FoundShare[] =>
  workbook.names.map((name) => inGrid(workbook.sheet(name)!)).reduce((most, some) => (some.length > most.length ? some : most), []);

/** The same in the tabs that the tool has, with what their formulas come to. */
export function sharesInTabs(tabs: Tab[], calc: Calc): FoundShare[] {
  const all = tabs.filter((t) => t.cells.some((line) => line.some((c) => c?.f && fromFormula(c.f)))).map((tab) => {
    const value = (row: number, col: number) => {
      const v = calc.value(tab.name, row, col);
      return v === null || v instanceof Fault ? undefined : v;
    };
    return inGrid({
      cells: () => tab.cells.flatMap((line, r) => line.flatMap((c, i): [number, number, Input][] => (c ? [[r + 1, i + 1, c]] : []))),
      lastCol: sizeOf(tab.cells).cols,
      value,
      number: (row, col) => (typeof value(row, col) === 'number' ? (value(row, col) as number) : null),
      text: (row, col) => String(value(row, col) ?? ''),
    });
  });
  return all.reduce((most, some) => (some.length > most.length ? some : most), []);
}

/** The same shares in the holdings that the sheet means. `lost` has what the others are in. */
export function placeShares(book: Pick<Book, 'holdings'>, found: FoundShare[]): { shares: Share[]; lost: string[] } {
  const shares: Share[] = [];
  const lost = new Set<string>();
  for (const { at, ...share } of found) {
    const h = holdingCalled(book, at);
    if (h) shares.push({ in: h.key, ...share });
    else lost.add(at);
  }
  return { shares, lost: [...lost] };
}
