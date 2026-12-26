/**
 * What was done to keep the things at home going, and when that is due again. That is a table beside the list, with a row
 * for each time: which thing, what was done, on what day and for how much. A job with a number of years behind it comes
 * back after that long.
 */
import type { Asset, AssetRow } from '../../../src/model/extras';
import { tableBeside, type JobField, type TableBeside } from './besideList';
import type { Book } from './book';
import { fromDmy, fromSerial, toSerial } from './dates';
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
      const ahead = (from: number) => (Number.isFinite(from) ? (from - now.getTime()) / YEAR + every : 0);
      // Without a day it counts from the day that the thing was bought. Nobody knows how late it is then, so it is due now at the most.
      return [{ job, thing, years: Number.isFinite(job.day) ? ahead(job.day) : Math.max(0, ahead(job.thing!.bought)) }];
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

/** Something that was done, and not only something to do. */
export const isDone = (job: Job) => Number.isFinite(job.day) || !(job.every > 0);

// ---- what usually needs doing ----

/** What things usually need, by a word in their name, and about how often. That is only what to start with. */
const USUAL: [thing: RegExp, what: string, years: number, isLike: RegExp][] = [
  [/\b(car|van|ute|motorbike|motorcycle|campervan)\b/i, 'Service', 1, /servic/i],
  [/\b(e-?bike|bike|bicycle)\b/i, 'Service', 1, /servic/i],
  [/heat ?pump|air ?con/i, 'Clean or service', 1, /servic|clean/i],
  [/mower|chain ?saw|line trimmer/i, 'Service', 1, /servic|oil|blade/i],
  [/water filter|purifier|ventilation/i, 'New filter', 1, /filter/i],
  [/(smoke|carbon monoxide) (alarm|detector)/i, 'Test, or a new battery', 1, /batter|test/i],
  [/(wood|log) ?burner|fire ?place|chimney/i, 'Sweep the chimney', 1, /sweep|chimney|clean/i],
  [/gas (heater|fire)|boiler|water heater|hot water/i, 'Service', 2, /servic/i],
];

/** Something that a thing usually needs, while nothing says when. */
export interface ToSetUp {
  thing: Asset;
  what: string;
  every: number;
  /** The last time that something like it was written down. */
  last?: Job;
}

/** What you have that usually needs something, and that no job says a number of years for. It doesn't take a history. */
export function toSetUp(upkeep: Upkeep | null, due: DueJob[], { inUse }: Things): ToSetUp[] {
  return inUse.flatMap((thing): ToSetUp[] => {
    const usual = USUAL.find(([name]) => name.test(thing.item));
    if (!usual || due.some((d) => d.thing.row === thing.row)) return [];
    const [, what, every, isLike] = usual;
    const were = upkeep ? jobsFor(upkeep, thing.row).filter((j) => isLike.test(j.what) && isDone(j)) : [];
    const dated = were.find((j) => Number.isFinite(j.day));
    // Jobs are written down one below the other, so one without a day further down came later.
    const last = were.find((j) => !Number.isFinite(j.day) && j.row > (dated?.row ?? 0)) ?? dated;
    return [{ thing, what: last?.what || what, every, last }];
  }).sort((a, b) => a.thing.item.localeCompare(b.thing.item) || a.thing.row - b.thing.row);
}

// ---- another one ----

/** What a job has under this heading already, the way that a cell has it. */
const upkeepValue = (job: Job, field: JobField): string | number | undefined =>
  field === 'day' ? (Number.isFinite(job.day) ? toSerial(new Date(job.day).toISOString().slice(0, 10)) : undefined) : field === 'id' ? undefined : job[field];

/**
 * Whether this is the day of the last time, which is in the table already then. One without a day gets it now, and
 * without any day it is something to do.
 */
export function isLast(last: Job | undefined, day: string): boolean {
  if (!last || !day.trim()) return false;
  return !Number.isFinite(last.day) || Date.parse(fromDmy(day.trim()) ?? '') === last.day;
}

/** What is typed for a job. */
export type NewJob = Record<Exclude<JobField, 'id' | 'item'>, string>;

/** A free column between the list and the table. */
const GAP = 1;

/**
 * Writes down a job in the first free row of the table, which is made beside the list when there is none. With `onto`, it
 * is one that was written down before, and says more now.
 */
export function addJob(book: Book, tab: Tab, things: Things, upkeep: Upkeep | null, thing: Pick<AssetRow, 'row' | 'item'>, typed: NewJob, onto?: Job): { book: Book; row: number } {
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
  let row = onto?.row ?? Math.max(at.head, ...at.jobs.map((j) => j.row)) + 1;
  while (!onto && !isEmpty(row)) row++;
  const put = (field: JobField, text: string) => {
    const col = columns[field];
    if (!col || !text.trim()) return;
    // It looks like the last one that has something there.
    const like = at.jobs.findLast((j) => cellIn(tab, j.row, col)?.v !== undefined);
    const look = like && lookIn(tab, like.row, col);
    const { look: said, ...to } = readTyped(text.trim(), look?.format ? look : undefined);
    // What it says already stays the way that it is, such as a sum.
    if (onto && to.v !== undefined && upkeepValue(onto, field) === to.v) return;
    entries.push({ row, col, to, look: look?.format ? look : (said ?? look) });
  };
  const idAt = onto ? undefined : numberColumn(tab, things, at);
  if (idAt) put('id', String(cellIn(tab, thing.row, idAt)?.v ?? ''));
  if (!onto) put('item', thing.item);
  for (const f of ['what', 'day', 'cost', 'by', 'every'] as const) put(f, typed[f]);
  return { book: enterCells(book, tab.name, entries), row };
}
