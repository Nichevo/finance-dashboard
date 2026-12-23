/**
 * Taking what was changed in the planning table to the Google sheet: blocks of cells to paste, and how the plan here
 * differs from the sheet's.
 */
import type { Book, PlanColumn } from './book';
import { formulaFor } from './entry';
import { asText } from './googleSync';
import { lastOver } from './figures';
import { entryAt, isYear } from './planEdit';
import { asInSheet, countOf, overallTotals } from './shape';
import { catKey } from './text';
import { colLetters } from './xlsx';

export interface PlanCell {
  /** Such as "EG201". */
  cell: string;
  name: string;
  /** The month, or the year for its budget. */
  when: string;
}

/** Changed cells that are side by side in the sheet, so that they can be pasted together. */
export interface PlanBlock {
  /** The cell to click before pasting. */
  cell: string;
  /** Its columns, and its first and last month. */
  names: string[];
  from: string;
  to: string;
  cells: number;
  /** Tab-separated text for the clipboard, with formulas as the sheet needs them. */
  text: string;
}

export interface PlanPaste {
  tab: string;
  blocks: PlanBlock[];
  /** Cells to empty by hand, because nothing can't be pasted. */
  empty: PlanCell[];
  /** Months and years with changes that the sheet has no row for. */
  noRow: string[];
}

/**
 * The planning cells that were changed here and aren't in Google yet. Null when there are none. What was typed into a
 * column that the sheet doesn't have only stays here (see `planNews`).
 */
export function planForGoogle(book: Book): PlanPaste | null {
  const place = book.google?.plan;
  if (!place) return null;
  const out: PlanPaste = { tab: place.tab, blocks: [], empty: [], noRow: [] };
  const over = lastOver(book);
  const columns = new Map(book.plan.map((c) => [c.key, c]));
  const runs: { col: number; name: string; top: number; whens: string[]; lines: string[] }[] = [];
  const byColumn = new Map<string, string[]>();
  for (const when of Object.keys(book.changed).sort()) for (const key of Object.keys(book.changed[when])) byColumn.set(key, [...(byColumn.get(key) ?? []), when]);
  for (const [key, whens] of byColumn) {
    const c = columns.get(key);
    const col = place.columns[key];
    if (!c || !col) continue;
    for (const when of whens) {
      const row = place.rows[when];
      if (!row) {
        if (!out.noRow.includes(when)) out.noRow.push(when);
        continue;
      }
      const e = entryAt(book, c, when, over);
      if (e === null) {
        out.empty.push({ cell: `${colLetters(col)}${row}`, name: c.name, when });
        continue;
      }
      const line = c.holds === 'words' ? asText(String(e)) : formulaFor(e, (n) => `${colLetters(col)}${row - n}`);
      const last = runs[runs.length - 1];
      if (last?.col === col && last.top + last.lines.length === row && isYear(last.whens[0]) === isYear(when)) {
        last.whens.push(when);
        last.lines.push(line);
      } else runs.push({ col, name: c.name, top: row, whens: [when], lines: [line] });
    }
  }
  runs.sort((a, b) => a.top - b.top || a.lines.length - b.lines.length || a.col - b.col);
  let right = 0;
  let above: (typeof runs)[number] | undefined;
  for (const r of runs) {
    const block = out.blocks[out.blocks.length - 1];
    if (above && above.top === r.top && above.lines.length === r.lines.length && right + 1 === r.col) {
      block.names.push(r.name);
      block.cells += r.lines.length;
      block.text = block.text.split('\n').map((line, i) => `${line}\t${r.lines[i]}`).join('\n');
    } else out.blocks.push({ cell: `${colLetters(r.col)}${r.top}`, names: [r.name], from: r.whens[0], to: r.whens[r.whens.length - 1], cells: r.lines.length, text: r.lines.join('\n') });
    above = r;
    right = r.col;
  }
  return out.blocks.length || out.empty.length || out.noRow.length ? out : null;
}

type What = 'category' | 'group' | 'notes';
const whatIs = (c: PlanColumn): What => (c.holds === 'total' ? 'group' : c.holds === 'words' ? 'notes' : 'category');

/** How the plan here differs from the one in the sheet. */
export interface PlanNews {
  /** `group` is the group that it is in, and `rows` how many bank rows Google has no column for. */
  added: { name: string; is: What; group?: string; rows: number }[];
  removed: { name: string; is: What }[];
  renamed: { name: string; was: string }[];
  /** Without a name it is in no group. */
  moved: { name: string; to?: string; from?: string }[];
  /** Totals over several groups that count something here and not in the sheet, or the other way round. */
  counts: { total: string; more: string[]; less: string[] }[];
}

export function planNews(book: Book): PlanNews | null {
  const { shape, plan } = book;
  if (!shape) return null;
  const mine = new Set(shape.added.map((c) => c.key));
  const nameOf = (key: string) => plan.find((c) => c.key === key)?.name ?? shape.removed.find((c) => c.key === key)?.name;
  const out: PlanNews = {
    added: shape.added.map((c) => ({
      name: c.name, is: whatIs(c), group: c.under && nameOf(c.under), rows: c.holds ? 0 : book.rows.filter((r) => r.category && catKey(r.category) === c.key).length,
    })),
    removed: shape.removed.map((c) => ({ name: c.name, is: whatIs(c) })),
    renamed: shape.names.map((n) => ({ name: n.name, was: n.was.name })),
    // What comes along with its category goes without saying.
    moved: Object.entries(shape.under).filter(([key]) => plan.find((c) => c.key === key)?.holds !== 'words').map(([key, u]) => ({ name: nameOf(key)!, to: nameOf(u.is), from: nameOf(u.was) })),
    counts: [],
  };
  const kept = plan.filter((c) => !mine.has(c.key)).map((c) => asInSheet(c, shape));
  const theirs = [...kept, ...shape.removed];
  for (const t of overallTotals(theirs)) {
    const here = plan.find((c) => c.key === t.key);
    if (!here) continue;
    const both = kept.filter((c) => !c.holds || c.holds === 'typed');
    const [more, less] = [1, -1].map((n) => both.filter((c) => Math.sign(Math.abs(countOf(plan, here, c.key)) - Math.abs(countOf(theirs, t, c.key))) === n).map((c) => c.name));
    if (more.length || less.length) out.counts.push({ total: t.name, more, less });
  }
  return out;
}
