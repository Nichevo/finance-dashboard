/**
 * Taking what was changed in the holdings table to the Google sheet. Values are typed in once a month, so they come in
 * one block for a month where that can be. The cells in between then get what the sheet has in them already.
 */
import type { Book } from './book';
import { lastOver, monthsOf } from './figures';
import { GROWTH, isHolding, worthAt } from './holdingEdit';
import { signOf, valueDate, worthsOf, type Holding, type Worths } from './holdings';
import type { PlanBlock, PlanCell } from './planToGoogle';
import { addedMonths } from './planYears';
import { catKey } from './text';
import { worthFormula } from './worthEntry';
import { colLetters, colNumber } from './xlsx';

/** Changed cells to paste together. `same` is how many cells in between are as they were. */
export type WorthBlock = PlanBlock & { same: number };

export interface HoldingsPaste {
  tab: string;
  blocks: WorthBlock[];
  /** Cells to empty by hand, because nothing can't be pasted. */
  empty: PlanCell[];
  /** Months with changes that the sheet has no row for. */
  noRow: string[];
  /** Names of what the sheet has no column for, and of what it has no cell for with how much it grows. */
  noColumn: string[];
  noGrowth: string[];
}

/** The cell with the growth, unless something else that grows another way uses it as well. */
function growthCell(book: Book, key: string): string | undefined {
  const growth = book.google?.plan?.growth ?? {};
  const rateOf = (k: string) => book.holdings.find((h) => h.key === k)?.rate;
  return Object.entries(growth).some(([k, cell]) => k !== key && cell === growth[key] && rateOf(k) !== rateOf(key)) ? undefined : growth[key];
}

/** Whether this cell was changed here and has a place in the sheet that doesn't have the change yet. */
export function isWorthForGoogle(book: Book, when: string, key: string): boolean {
  const place = book.google?.plan;
  return !!book.changed[when]?.[key] && !!place && (when === GROWTH ? !!growthCell(book, key) : !!place.columns[key] && !!place.rows[when]);
}

const placeOf = (cell: string): [col: number, row: number] => [colNumber(cell.replace(/\d+/, '')), Number(cell.replace(/\D+/, ''))];

/** The holdings' cells that were changed here and aren't in Google yet. Null when there are none. */
export function holdingsForGoogle(book: Book, w: Worths = worthsOf(book)): HoldingsPaste | null {
  const place = book.google?.plan;
  if (!place) return null;
  const { columns, rows } = place;
  const holdings = new Map(book.holdings.map((h) => [h.key, h]));
  const out: HoldingsPaste = { tab: place.tab, blocks: [], empty: [], noRow: [], noColumn: [], noGrowth: [] };
  const say = (list: string[], what: string) => !list.includes(what) && list.push(what);
  const over = lastOver(book);
  const added = new Set(addedMonths(book, { months: monthsOf(book, over), over }));
  const keyIn = new Map(Object.entries(columns).flatMap(([k, c]) => (isHolding(k) ? [[c, k] as const] : [])));

  /** The cell with an exchange rate for a month: that month's, or the last one before it. */
  const rateCell = (when: string) => (name: string) => {
    const key = book.holdings.find((h) => h.is === 'rate' && catKey(h.name) === name)?.key;
    if (!key) return undefined;
    const month = w.months.findLast((m) => m <= when && typeof book.worth[m]?.[key] === 'number');
    return month && columns[key] && rows[month] ? `${colLetters(columns[key])}${rows[month]}` : String(w.rateIn(when)(name) ?? name);
  };
  /** The formula that makes a cell go on from the one above it again. Null when the sheet doesn't have all that takes. */
  const goingOn = (h: Holding, when: string): string | null => {
    const row = rows[when];
    if (w.at(when, h.key) === undefined || rows[w.months[w.months.indexOf(when) - 1]] !== row - 1) return null;
    const above = `${colLetters(columns[h.key])}${row - 1}`;
    const grows = h.rate ? place.growth?.[h.key]?.replace(/(\d+)$/, '$$$1') : '';
    const paid = (h.paid ?? []).map((k) => columns[k] && `${signOf(book.plan.find((c) => c.key === k)) < 0 ? '-' : '+'}${colLetters(columns[k])}${h.later ? row - 1 : row}`);
    if (grows === undefined || paid.includes(undefined as never)) return null;
    return `=${above}${grows && `+${above}*${grows}`}${paid.join('')}${h.plus ? `${h.plus < 0 ? '' : '+'}${h.plus}` : ''}`;
  };
  /** What a cell gets that wasn't changed, so that a block can go over it. Null when that could undo something there. */
  const asItIs = (col: number, when: string): string | null => {
    if (col === place.dates) return `=DATE(${valueDate(book, when).split('-').map(Number).join(',')})`;
    const key = keyIn.get(col);
    if (!key) return null;
    const typed = book.worth[when]?.[key];
    if (typed !== undefined) return worthFormula(typed, rateCell(when));
    // Something that is gone has an empty cell. Anything else there is a formula that goes on from the month before.
    return Math.abs(w.at(when, key) ?? 0) < 0.005 ? '' : null;
  };

  const put = (row: number, cells: { col: number; name: string; when: string; text: string }[], between: (col: number) => string | null) => {
    let texts: string[] = [];
    let [first, last] = [0, 0];
    let block: WorthBlock | undefined;
    const close = () => {
      if (!block) return;
      block.text = texts.join('\t');
      const above = out.blocks.at(-1);
      // The same columns in the next month go in together with it.
      if (above && !above.names.some((n, i) => n !== block!.names[i]) && above.names.length === block.names.length && above.cell === `${colLetters(first)}${row - above.text.split('\n').length}`) {
        above.text += `\n${block.text}`;
        above.to = block.to;
        above.cells += block.cells;
        above.same += block.same;
      } else out.blocks.push(block);
    };
    for (const { col, name, when, text } of cells.sort((a, b) => a.col - b.col)) {
      const gap = block ? Array.from({ length: col - last - 1 }, (_, i) => between(last + 1 + i)) : [null];
      if (block && !gap.includes(null)) {
        texts.push(...(gap as string[]), text);
        block.names.push(name);
        block.cells++;
        block.same += gap.length;
      } else {
        close();
        [first, texts] = [col, [text]];
        block = { cell: `${colLetters(col)}${row}`, names: [name], from: when, to: when, cells: 1, same: 0, text };
      }
      last = col;
    }
    close();
  };

  for (const when of Object.keys(book.changed).sort()) {
    const changed = Object.keys(book.changed[when]).flatMap((key) => holdings.get(key) ?? []);
    if (when === GROWTH) continue;
    const cells: Parameters<typeof put>[1] = [];
    for (const h of changed) {
      const col = columns[h.key];
      if (!col) say(out.noColumn, h.name);
      else if (!rows[when]) {
        if (!added.has(when)) say(out.noRow, when);
      } else {
        const e = worthAt(book, when, h.key);
        const text = e === null ? goingOn(h, when) : worthFormula(e, rateCell(when));
        if (text === null) out.empty.push({ cell: `${colLetters(col)}${rows[when]}`, name: h.name, when });
        else cells.push({ col, name: h.name, when, text });
      }
    }
    put(rows[when], cells, (col) => asItIs(col, when));
  }
  const grown: Parameters<typeof put>[1] = [];
  let row = 0;
  for (const key of Object.keys(book.changed[GROWTH] ?? {})) {
    const h = holdings.get(key);
    const cell = growthCell(book, key);
    if (!h) continue;
    if (!columns[key]) say(out.noColumn, h.name);
    else if (!cell) say(out.noGrowth, h.name);
    else {
      const [col, r] = placeOf(cell);
      if (row && r !== row) put(row, grown.splice(0), () => null);
      row = r;
      grown.push({ col, name: h.name, when: GROWTH, text: `=${Number(((h.rate ?? 0) * 100).toPrecision(10))}%/12` });
    }
  }
  if (grown.length) put(row, grown, () => null);
  return out.blocks.length || out.empty.length || out.noRow.length || out.noColumn.length || out.noGrowth.length ? out : null;
}
