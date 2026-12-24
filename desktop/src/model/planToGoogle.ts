/**
 * Taking what was changed in the planning table to the Google sheet: blocks of cells to paste, and how the plan here
 * differs from the sheet's.
 */
import type { Book, PlanColumn } from './book';
import { formulaFor, writeEntry } from './entry';
import { asText } from './googleSync';
import { addMonths } from './dates';
import { lastOver, monthsOf } from './figures';
import { fullName, overallTotals, typesOf } from './planColumns';
import { entryAt, isNewHere, isYear } from './planEdit';
import { addedMonths, onceOnly } from './planYears';
import { asInSheet, countOf } from './shape';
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

/** A year that was added here. The sheet can get it by copying its own rows of the year before. */
export interface NewYear {
  year: string;
  /** The months of it that the sheet has nothing for. */
  from: string;
  to: string;
  /** Set when only a fresh copy of the sheet can tell whether there is room for it. */
  unsure?: true;
  /** The first and last row to copy, and the first row to paste them in. Missing when the sheet has no such rows. */
  copy?: [number, number];
  into: number;
  /** Rows to insert before that, when something else comes too soon. */
  insert?: { rows: number; above: number };
  /** What to empty again after that: costs that only come once. */
  once: PlanCell[];
  /** The years after it that were added here as well. */
  then: string[];
}

export interface PlanPaste {
  tab: string;
  blocks: PlanBlock[];
  /** Cells to empty by hand, because nothing can't be pasted. */
  empty: PlanCell[];
  /** How many of all those cells only say more about something in the plan. */
  details: number;
  /** Months and years with changes that the sheet has no row for. */
  noRow: string[];
  newYear?: NewYear;
}

/** Whether this cell was changed here and has a place in the sheet that doesn't have the change yet. */
export function isForGoogle(book: Book, when: string, key: string): boolean {
  const place = book.google?.plan;
  return !!book.changed[when]?.[key] && !!place?.columns[key] && !!place.rows[when] && (isYear(when) || !book.until || when <= place.over || !isNewHere(book, when));
}

function newYearOf(book: Book, added: string[]): NewYear | undefined {
  const place = book.google!.plan!;
  if (!added.length) return undefined;
  const year = added[0].slice(0, 4);
  const months = added.filter((m) => m.startsWith(year));
  const before = months.map((m) => addMonths(m, -12));
  const into = place.rows[months[0]] ?? place.rows[addMonths(months[0], -1)] + 1;
  const last = before[before.length - 1];
  const then = [...new Set(added.map((m) => m.slice(0, 4)))].slice(1);
  if (place.below === undefined) return { year, from: months[0], to: months[months.length - 1], unsure: true, into, once: [], then };
  const short = into + months.length - (place.below || Infinity);
  const once = onceOnly(book.plan);
  // What the sheet itself has there, and not what was changed here since.
  const inSheet = (c: PlanColumn, m: string) => (book.changed[m]?.[c.key] ?? { was: entryAt(book, c, m) }).was;
  return {
    year,
    from: months[0],
    to: months[months.length - 1],
    // Rows of months that are over add up bank rows, so those make no forecasts.
    ...(before[0] > place.over && place.rows[before[0]] && place.rows[last] ? { copy: [place.rows[before[0]], place.rows[last]] } : {}),
    into,
    ...(short > 0 ? { insert: { rows: short, above: place.below } } : {}),
    once: months.flatMap((when, i) => book.plan.flatMap((c) => (once.has(c.key) && place.columns[c.key] && inSheet(c, before[i]) !== null ? [{ cell: `${colLetters(place.columns[c.key])}${into + i}`, name: fullName(book.plan, c), when }] : []))),
    then,
  };
}

/**
 * The planning cells that were changed here and aren't in Google yet. Null when there are none. What was typed into a
 * column that the sheet doesn't have only stays here (see `planNews`).
 */
export function planForGoogle(book: Book): PlanPaste | null {
  const place = book.google?.plan;
  if (!place) return null;
  const out: PlanPaste = { tab: place.tab, blocks: [], empty: [], details: 0, noRow: [] };
  const over = lastOver(book);
  const added = addedMonths(book, { months: monthsOf(book, over), over });
  const newYear = newYearOf(book, added);
  if (newYear) out.newYear = newYear;
  const columns = new Map(book.plan.map((c) => [c.key, c]));
  const cellAt = (key: string, row: number) => {
    const col = place.ahead?.[key] ?? place.columns[key];
    return col ? `${colLetters(col)}${row}` : undefined;
  };
  const runs: { col: number; name: string; top: number; whens: string[]; lines: string[] }[] = [];
  const byColumn = new Map<string, string[]>();
  for (const when of Object.keys(book.changed).sort()) for (const key of Object.keys(book.changed[when])) byColumn.set(key, [...(byColumn.get(key) ?? []), when]);
  for (const [key, whens] of byColumn) {
    const c = columns.get(key);
    const col = place.columns[key];
    if (!c || !col) continue;
    const name = fullName(book.plan, c);
    for (const when of whens) {
      if (added.includes(when)) continue;
      const row = place.rows[when];
      if (!row) {
        if (!out.noRow.includes(when)) out.noRow.push(when);
        continue;
      }
      if (c.detail) out.details++;
      const e = entryAt(book, c, when, over);
      if (e === null) {
        out.empty.push({ cell: `${colLetters(col)}${row}`, name, when });
        continue;
      }
      // A formula can look at a column that the sheet doesn't have. Then it gets what that comes to.
      const line = c.holds === 'words' ? asText(String(e)) : (formulaFor(e, (back, of) => cellAt(of ?? key, row - back)) ?? writeEntry(book.forecast[when]?.[key] ?? 0));
      const last = runs[runs.length - 1];
      if (last?.col === col && last.top + last.lines.length === row && isYear(last.whens[0]) === isYear(when)) {
        last.whens.push(when);
        last.lines.push(line);
      } else runs.push({ col, name, top: row, whens: [when], lines: [line] });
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
  return out.blocks.length || out.empty.length || out.noRow.length || newYear ? out : null;
}

/** A `detail` only says more about something in the plan. */
type What = 'category' | 'group' | 'notes' | 'type' | 'detail';

/** How the plan here differs from the one in the sheet. */
export interface PlanNews {
  /** `group` is the group that it is in, or what it says more about, and `rows` how many bank rows Google has no column for. */
  added: { name: string; is: What; group?: string; rows: number }[];
  removed: { name: string; is: What }[];
  /** `inRows` when bank rows have that name. */
  renamed: { name: string; was: string; inRows: boolean }[];
  /** Without a name it is in no group. */
  moved: { name: string; is: What; to?: string; from?: string }[];
  /** Totals over several groups that count something here and not in the sheet, or the other way round. */
  counts: { total: string; more: string[]; less: string[] }[];
}

export function planNews(book: Book): PlanNews | null {
  const { shape, plan } = book;
  if (!shape) return null;
  const mine = new Set(shape.added.map((c) => c.key));
  const gone = new Set(shape.removed.map((c) => c.key));
  const columnOf = (key: string) => plan.find((c) => c.key === key) ?? shape.removed.find((c) => c.key === key);
  const nameOf = (key: string) => columnOf(key)?.name;
  const kept = plan.filter((c) => !mine.has(c.key)).map((c) => asInSheet(c, shape));
  const theirs = [...kept, ...shape.removed];
  const types = new Set([...typesOf(plan), ...typesOf(theirs)].map((c) => c.key));
  const whatIs = (c: PlanColumn): What => (c.detail ? 'detail' : types.has(c.key) ? 'type' : c.holds === 'total' ? 'group' : c.holds === 'words' ? 'notes' : 'category');
  const out: PlanNews = {
    added: shape.added.map((c) => ({
      name: c.name, is: whatIs(c), group: c.under && nameOf(c.under), rows: c.holds ? 0 : book.rows.filter((r) => r.category && catKey(r.category) === c.key).length,
    })),
    // What comes along with its category, or goes with it, goes without saying.
    removed: shape.removed.filter((c) => !c.detail || !gone.has(c.under!)).map((c) => ({ name: fullName(theirs, c), is: whatIs(c) })),
    renamed: shape.names.map((n) => {
      const c = columnOf(n.key);
      return { name: c ? fullName(plan, c) : n.name, was: n.was.name, inRows: !c?.holds };
    }),
    moved: Object.entries(shape.under).flatMap(([key, u]) => {
      const c = columnOf(key)!;
      return c.holds === 'words' && !c.detail ? [] : [{ name: c.name, is: whatIs(c), to: nameOf(u.is), from: nameOf(u.was) }];
    }),
    counts: [],
  };
  for (const t of overallTotals(theirs)) {
    const here = plan.find((c) => c.key === t.key);
    if (!here) continue;
    const both = kept.filter((c) => !c.holds || c.holds === 'typed');
    const [more, less] = [1, -1].map((n) => both.filter((c) => Math.sign(Math.abs(countOf(plan, here, c.key)) - Math.abs(countOf(theirs, t, c.key))) === n).map((c) => c.name));
    if (more.length || less.length) out.counts.push({ total: t.name, more, less });
  }
  return out;
}
