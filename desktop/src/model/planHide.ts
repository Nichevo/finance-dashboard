/** Which columns stay out of the way: the ones that nothing goes on in any more, and the ones that you hid yourself. */
import { rowMonth, type Book, type PlanColumn } from './book';
import { addMonths } from './dates';
import { worth } from './entry';
import type { Figures } from './figures';
import { headsOf, mainOf } from './planColumns';
import { isYear } from './planEdit';
import { notesOf } from './shape';
import { catKey } from './text';

/**
 * Why a column is hidden: `you` chose it, it is `old`, with nothing in it any more, or it stands `apart`: a category
 * that has been in use for a while and never got a column in the plan.
 */
export type Why = 'you' | 'old' | 'apart';
/** By key. */
export type Hidden = ReadonlyMap<string, Why>;

/** Whether there is anything in it in this month. A detail can be a small number, such as a price. */
const hasSome = (book: Book, f: Figures, c: PlanColumn, m: string) => (c.holds === 'words' ? !!book.words[m]?.[c.key] : Math.abs(f.at(m, c.key) ?? 0) >= (c.detail ? 1e-7 : 0.005));

/**
 * The columns that something goes on in: a figure, a note or a bank row in the last twelve months that are over or in
 * any month after them, or a budget for this year or a later one. New columns count as well. `first` is the month of
 * each category's first bank row.
 */
function columnsInUse(book: Book, f: Figures): { used: Set<string>; first: Map<string, string> } {
  const used = new Set(book.shape?.added.map((c) => c.key));
  const first = new Map<string, string>();
  const since = addMonths(f.over, -11);
  for (const r of book.rows) {
    if (!r.category) continue;
    const [key, month] = [catKey(r.category), rowMonth(r)];
    if (month < (first.get(key) ?? '9')) first.set(key, month);
    if (month >= since) used.add(key);
  }
  const thisYear = addMonths(f.over, 1).slice(0, 4);
  for (const [when, cells] of Object.entries(book.entered)) {
    if (isYear(when) && when >= thisYear) for (const [key, e] of Object.entries(cells)) if (worth(e, () => 0)) used.add(key);
  }
  const months = f.months.filter((m) => m >= since);
  for (const c of book.plan) {
    if (c.holds !== 'total' && !used.has(c.key) && months.some((m) => hasSome(book, f, c, m))) used.add(c.key);
  }
  return { used, first };
}

export function hiddenColumns(book: Book, f: Figures): Hidden {
  const out = new Map<string, Why>();
  if (!f.over) return out;
  const { show = {} } = book;
  const plan = mainOf(book.plan);
  const { used, first } = columnsInUse(book, f);
  const heads = headsOf(plan);
  const parts = new Map<string, PlanColumn[]>();
  /** Notes and what they are about are one thing. By the key of the notes. */
  const about = new Map<string, string>();
  for (const c of plan) {
    if (c.under) parts.set(c.under, [...(parts.get(c.under) ?? []), c]);
    const notes = c.holds === 'words' ? undefined : notesOf(plan, c.key);
    if (!notes) continue;
    about.set(notes.key, c.key);
    if (used.has(notes.key)) used.add(c.key);
  }
  // A group is there for what is in it. Totals over several groups always are.
  const isUsed = (c: PlanColumn): boolean => used.has(c.key) || (c.holds === 'total' && (!heads.has(c.key) || (parts.get(c.key) ?? []).some((p) => show[p.key] || isUsed(p))));
  const look = (c: PlanColumn, above?: Why, all = false) => {
    const [own, beside] = [show[c.key], about.get(c.key)];
    const byItself = () => (beside !== undefined ? out.get(beside) : all || isUsed(c) ? undefined : 'old');
    const why = above ?? (own === undefined ? byItself() : own ? undefined : 'you');
    if (why) out.set(c.key, why);
    // An old group that you want to see comes with everything in it.
    if (heads.has(c.key)) for (const p of parts.get(c.key) ?? []) look(p, why, all || own);
  };
  for (const c of plan) if (!c.under || !heads.has(c.under)) look(c);
  for (const c of book.plan) if (c.detail) look(c);
  // A new category without a column stays in view for some months, so that nobody misses that no total counts it.
  const columns = new Set(book.plan.map((c) => c.key));
  const isNew = addMonths(f.over, -2);
  for (const [key, month] of first) {
    if (columns.has(key) || show[key]) continue;
    const why = show[key] === false ? 'you' : !used.has(key) ? 'old' : plan.length && month < isNew ? 'apart' : undefined;
    if (why) out.set(key, why);
  }
  return out;
}

/** The book with a column shown or hidden. Only what isn't so by itself is remembered. */
export function withShown(book: Book, f: Figures, key: string, isShown: boolean): Book {
  const isSo = (b: Book) => hiddenColumns(b, f).has(key) !== isShown;
  if (isSo(book)) return book;
  const { show: had, ...rest } = book;
  const show = { ...had };
  delete show[key];
  // A column can only be seen when the groups around it can.
  const groupOf = (k: string) => mainOf(book.plan).find((c) => c.key === k)?.under;
  if (isShown) for (let g = groupOf(key); g; g = groupOf(g)) if (show[g] === false) delete show[g];
  const without: Book = { ...rest, ...(Object.keys(show).length ? { show } : {}) };
  return isSo(without) ? without : { ...rest, show: { ...show, [key]: isShown } };
}

/** The last month with anything in it, or '' when there never was. */
export function lastUsed(book: Book, f: Figures, key: string): string {
  const c = book.plan.find((x) => x.key === key) ?? { key, name: key, income: false };
  return f.months.findLast((m) => hasSome(book, f, c, m)) ?? '';
}
