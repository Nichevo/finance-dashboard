/**
 * What was done to keep the things at home going, and when that is due again. That is a table beside the list, with a row
 * for each time: which thing, what was done, on what day and for how much. A job with a number of years behind it comes
 * back after that long.
 */
import type { Asset, AssetRow } from '../../../src/model/extras';
import { tableBeside, type JobField, type TableBeside } from './besideList';
import type { Book } from './book';
import { fromSerial } from './dates';
import type { Calc } from './sheetCalc';
import { textIn } from './tabCalc';
import { enterCells, readTyped, type TabEntry } from './tabEdit';
import { cellIn, lookIn, sizeOf, type Tab } from './tabs';
import { PRICE_RISE, type Things } from './things';

/** The headings that the tool gives a table of its own, and one that a table doesn't have yet. */
const NAMES: Record<Exclude<JobField, 'id'>, string> = { item: 'Item', what: 'What was done', day: 'Done on', cost: 'Cost', by: 'By', every: 'Again after (years)' };
const TITLE = 'Upkeep';

/** One time that something was done. */
export interface Job {
  row: number;
  /** The thing in the list. Missing when nothing there has this name. */
  thing?: AssetRow;
  item: string;
  what: string;
  by: string;
  /** NaN when it isn't known, and so are the other two. */
  cost: number;
  day: number;
  /** In years. */
  every: number;
}

export interface Upkeep extends TableBeside {
  jobs: Job[];
}

const YEAR = 365.25 * 864e5;
const nameOf = (text: string) => text.trim().toLowerCase();
const timeOf = (serial: number) => Date.parse(`${fromSerial(Math.floor(serial))}T00:00:00Z`);

/** The column of the list that has a number for each thing, when the table goes by those too. */
function numberColumn(tab: Tab, { head }: Things, { head: its, first, columns }: TableBeside): number | undefined {
  const name = (row: number, col: number) => nameOf(String(cellIn(tab, row, col)?.v ?? ''));
  return columns.id && Array.from({ length: first - 1 }, (_, i) => i + 1).find((col) => name(head, col) === name(its, columns.id!));
}

/** Null when there is no such table. */
export function upkeepIn(tab: Tab, calc: Calc, things: Things): Upkeep | null {
  const at = tableBeside(tab, things);
  if (!at) return null;
  const { columns, head } = at;
  const text = textIn(tab, calc);
  const says = (row: number, col?: number) => (col ? (text[row - 1]?.[col - 1] ?? '').trim() : '');
  const number = (row: number, col?: number) => {
    const v = col ? calc.value(tab.name, row, col) : null;
    return typeof v === 'number' ? v : NaN;
  };
  const idAt = numberColumn(tab, things, at);
  const thingOf = (row: number, item: string, day: number) => {
    const id = says(row, columns.id);
    const same = things.all.filter((r) => (idAt && id ? says(r.row, idAt) === id : nameOf(r.item) === nameOf(item)));
    // The one that was there on that day, or else the last one.
    const there = same.filter((r) => !(r.bought > day) && !(r.ended < day));
    return there.findLast((r) => !r.gone) ?? there.at(-1) ?? same.findLast((r) => !r.gone) ?? same.at(-1);
  };
  const jobs = tab.cells.flatMap((_, i): Job[] => {
    const row = i + 1;
    const item = says(row, columns.item);
    if (row <= head || !item) return [];
    const day = number(row, columns.day);
    const time = day > 0 ? timeOf(day) : NaN;
    const every = number(row, columns.every);
    return [{ row, thing: thingOf(row, item, time), item, what: says(row, columns.what), by: says(row, columns.by), cost: number(row, columns.cost), day: time, every: every > 0 ? every : NaN }];
  });
  return { ...at, jobs };
}

// ---- what is due ----

export interface DueJob {
  job: Job;
  thing: Asset;
  /** Years from now, below zero when it should have been done. */
  years: number;
}

/** Such a job comes back at most this often. */
const LEAST = 1 / 12;

/**
 * The last job of each kind for each thing that you still have, when it or one before it says after how long it comes
 * back. The first due comes first.
 */
export function dueJobs({ jobs }: Upkeep, { inUse }: Things, now: Date): DueJob[] {
  const there = new Map(inUse.map((a) => [a.row, a]));
  const kinds = new Map<string, Job[]>();
  for (const job of jobs) {
    if (!job.thing || !there.has(job.thing.row)) continue;
    const key = `${job.thing.row} ${nameOf(job.what)}`;
    kinds.set(key, [...(kinds.get(key) ?? []), job]);
  }
  return [...kinds.values()]
    .flatMap((its): DueJob[] => {
      const inOrder = [...its].sort((a, b) => (a.day || 0) - (b.day || 0) || a.row - b.row);
      const every = inOrder.findLast((j) => j.every > 0)?.every;
      if (!every) return [];
      // Without a cost it is about what it was the time before.
      const cost = inOrder.findLast((j) => j.cost > 0)?.cost ?? NaN;
      const job = { ...inOrder[inOrder.length - 1], every, cost };
      const thing = there.get(job.thing!.row)!;
      // One that was never done counts from the day that the thing was bought.
      const from = Number.isFinite(job.day) ? job.day : job.thing!.bought;
      return [{ job, thing, years: Number.isFinite(from) ? (from - now.getTime()) / YEAR + every : 0 }];
    })
    .sort((a, b) => a.years - b.years);
}

/** What the jobs that come back cost in a year, all together. */
export const upkeepAYear = (due: DueJob[]) => due.reduce((n, { job }) => n + (job.cost > 0 ? job.cost / Math.max(job.every, LEAST) : 0), 0);

/** What they cost in each of these years, prices rising. What is late counts in the first one. */
export function upkeepByYear(due: DueJob[], years: number[], now: Date): Map<number, { cost: number; names: string[] }> {
  const by = new Map(years.map((y) => [y, { cost: 0, names: [] as string[] }]));
  for (const { job, thing, years: first } of due) {
    if (!(job.cost > 0)) continue;
    for (let t = Math.max(first, 0); ; t += Math.max(job.every, LEAST)) {
      const its = by.get(new Date(now.getTime() + t * YEAR).getUTCFullYear());
      if (!its) break;
      its.cost += job.cost * (1 + PRICE_RISE) ** t;
      const name = job.what ? `${thing.item} (${job.what})` : thing.item;
      if (!its.names.includes(name)) its.names.push(name);
    }
  }
  return by;
}

/** The jobs that were done for a thing, the last one first. */
export const jobsFor = ({ jobs }: Upkeep, row: number) => jobs.filter((j) => j.thing?.row === row).sort((a, b) => (b.day || 0) - (a.day || 0) || b.row - a.row);

/** What you have that something was done for, without a job that says when it is due again. */
export function withoutNext({ jobs }: Upkeep, due: DueJob[], { inUse }: Things): Asset[] {
  const rows = new Set(jobs.map((j) => j.thing?.row));
  return inUse.filter((a) => rows.has(a.row) && !due.some((d) => d.thing.row === a.row));
}

// ---- another one ----

/** What is typed for a job. */
export type NewJob = Record<Exclude<JobField, 'id' | 'item'>, string>;

/** A free column between the list and the table. */
const GAP = 1;

/** Writes down a job in the first free row of the table, which is made beside the list when there is none. */
export function addJob(book: Book, tab: Tab, things: Things, upkeep: Upkeep | null, thing: Pick<AssetRow, 'row' | 'item'>, typed: NewJob): { book: Book; row: number } {
  const entries: TabEntry[] = [];
  const headLook = lookIn(tab, things.head, things.columns.item!);
  let at = upkeep;
  if (!at) {
    const { head } = things;
    const first = sizeOf(tab.cells).cols + GAP + 1;
    const fields = Object.keys(NAMES) as (keyof typeof NAMES)[];
    fields.forEach((f, i) => entries.push({ row: head, col: first + i, to: { v: NAMES[f] }, look: headLook }));
    if (head > 1) entries.push({ row: head - 1, col: first, to: { v: TITLE }, look: { bold: true } });
    at = { head, first, last: first + fields.length - 1, columns: Object.fromEntries(fields.map((f, i) => [f, first + i])), jobs: [] };
  }
  const columns = { ...at.columns };
  // A table that somebody made has no column for how often. It gets one once it is needed.
  if (typed.every.trim() && !columns.every) {
    columns.every = at.last + 1;
    entries.push({ row: at.head, col: columns.every, to: { v: NAMES.every }, look: lookIn(tab, at.head, at.last) });
  }
  const its = Object.values(columns);
  const isEmpty = (row: number) => its.every((col) => {
    const c = cellIn(tab, row, col);
    return !c || (c.f === undefined && (c.v === undefined || c.v === ''));
  });
  let row = Math.max(at.head, ...at.jobs.map((j) => j.row)) + 1;
  while (!isEmpty(row)) row++;
  const put = (field: JobField, text: string) => {
    const col = columns[field];
    if (!col || !text.trim()) return;
    // It looks like the last one that has something there.
    const like = at.jobs.findLast((j) => cellIn(tab, j.row, col)?.v !== undefined);
    const look = like && lookIn(tab, like.row, col);
    const { look: said, ...to } = readTyped(text.trim(), look?.format ? look : undefined);
    entries.push({ row, col, to, look: look?.format ? look : (said ?? look) });
  };
  const idAt = numberColumn(tab, things, at);
  if (idAt) put('id', String(cellIn(tab, thing.row, idAt)?.v ?? ''));
  put('item', thing.item);
  for (const f of ['what', 'day', 'cost', 'by', 'every'] as const) put(f, typed[f]);
  return { book: enterCells(book, tab.name, entries), row };
}
