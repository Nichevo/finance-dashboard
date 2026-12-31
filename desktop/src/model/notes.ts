/**
 * Notes about companies, from their annual reports and other public sources. Somebody else writes them each month, into a
 * file next to the master file, and they go into the two tabs that the app shows them from. They used to be written into
 * Google. The writer gets a list with the names of the companies and what there is about them, and never an amount.
 */
import { parseRange } from '../../../src/data/a1';
import type { ResearchCompany } from '../../../src/model/watchlist';
import { settingsIn } from './appSettings';
import type { Book } from './book';
import { fromSerial } from './dates';
import { numberIn } from './sheetValues';
import { enterCells, type TabEntry } from './tabEdit';
import { textIn } from './tabCalc';
import type { Tab } from './tabs';
import { catKey, squash } from './text';

export type NoteKind = 'notes' | 'figures';
/** A row, by the headings of its tab. */
export type NoteRow = Record<string, string>;
export type Notes = Record<NoteKind, NoteRow[]>;

/** The app's name for each list, the tab that it usually is, its headings, and which of them say that two rows are the same. */
const LISTS: Record<NoteKind, { dataset: string; tab: string; heads: string[]; same: string[]; needs: string[] }> = {
  notes: { dataset: 'companynotes', tab: 'Company notes', heads: ['Company', 'Ticker', 'Date', 'Kind', 'Headline', 'Detail', 'Source', 'Period', 'Written by'], same: ['Company', 'Kind', 'Headline', 'Period', 'Date'], needs: ['Company', 'Kind', 'Headline'] },
  figures: { dataset: 'companyfigures', tab: 'Company figures', heads: ['Company', 'Ticker', 'Period', 'Metric', 'Group', 'Value', 'Unit', 'Source', 'Written by'], same: ['Company', 'Period', 'Metric', 'Group'], needs: ['Company', 'Metric', 'Value'] },
};
const KINDS = Object.keys(LISTS) as NoteKind[];
/** Far more than a month has, and longer than any note. */
const MOST = 3000;
const LONGEST = 2000;

const headKey = (s: string) => squash(s).toLowerCase();
const datasetOf = (book: Book, kind: NoteKind) => settingsIn(book).datasets.findLast((d) => d.key === LISTS[kind].dataset && d.workbook === '');
export const noteTabs = (book: Book): string[] => KINDS.map((kind) => datasetOf(book, kind)?.tab ?? LISTS[kind].tab);

/** Where a list is in a tab: the row with its headings, and the column of each, from 1. */
function placeIn(tab: Tab | undefined, kind: NoteKind): { head: number; at: Map<string, number>; lines: string[][] } | null {
  if (!tab) return null;
  const lines = textIn(tab, { value: () => null });
  const head = lines.slice(0, 10).findIndex((line) => line.some((t) => headKey(t) === 'company'));
  if (head < 0) return null;
  const names = lines[head].map(headKey);
  return { head: head + 1, lines, at: new Map(LISTS[kind].heads.flatMap((h) => (names.includes(headKey(h)) ? [[h, names.indexOf(headKey(h)) + 1] as const] : []))) };
}

/** What is in a list already. Dates are as "2027-01-31", however they were typed. */
function rowsIn(tab: Tab | undefined, kind: NoteKind): NoteRow[] {
  const place = placeIn(tab, kind);
  if (!place) return [];
  return place.lines.slice(place.head).flatMap((line, i) => {
    const row = Object.fromEntries([...place.at].map(([h, col]) => {
      const v = tab!.cells[place.head + i]?.[col - 1]?.v;
      return [h, h === 'Date' && typeof v === 'number' ? fromSerial(v) : (line[col - 1] ?? '').trim()];
    }));
    return row.Company ? [row] : [];
  });
}

/** A date however it was typed. */
function dayIn(text: string): string {
  const n = /[/-]|[a-z]/i.test(text) ? numberIn(text) : null;
  return n === null ? text : fromSerial(n);
}
const idOf = (row: NoteRow, kind: NoteKind) => LISTS[kind].same.map((h) => catKey(h === 'Date' ? dayIn(row[h] ?? '') : (row[h] ?? ''))).join('|');

/** These, but for the ones that are here already. */
export function newIn(book: Pick<Book, 'tabs'>, tabs: string[], notes: Notes): Notes {
  const left = (kind: NoteKind, i: number) => {
    const seen = new Set(rowsIn(book.tabs.find((t) => t.name === tabs[i]), kind).map((r) => idOf(r, kind)));
    return notes[kind].filter((r) => !seen.has(idOf(r, kind)) && seen.add(idOf(r, kind)));
  };
  return { notes: left('notes', 0), figures: left('figures', 1) };
}

export const countNotes = ({ notes, figures }: Notes) => notes.length + figures.length;
/** What is about the economy or a whole sector isn't about a company, but is counted by its name just the same. */
export const companiesOf = ({ notes, figures }: Notes): string[] => [...new Map([...notes, ...figures].map((r) => [catKey(r.Company), r.Company])).values()];

/** What another version of the book has in the two lists, and this one doesn't. */
export const notesFrom = (book: Book, other: Pick<Book, 'tabs'>): Notes => {
  const tabs = noteTabs(book);
  const all = (kind: NoteKind, i: number) => rowsIn(other.tabs.find((t) => t.name === tabs[i]), kind);
  return newIn(book, tabs, { notes: all('notes', 0), figures: all('figures', 1) });
};

/** A file from the writer. It is text from elsewhere, so only what belongs in the lists is taken. */
export function readNotes(text: string): Notes {
  let j: unknown;
  try {
    j = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('it isn’t whole.');
  }
  const read = (kind: NoteKind): NoteRow[] => {
    const list = (j as Record<string, unknown> | null)?.[kind] ?? [];
    if (!Array.isArray(list)) throw new Error(`“${kind}” isn’t a list.`);
    const { heads, needs } = LISTS[kind];
    return list.slice(0, MOST).flatMap((r: unknown) => {
      if (!r || typeof r !== 'object') return [];
      const given = new Map(Object.entries(r).map(([k, v]) => [headKey(k), v]));
      const row = Object.fromEntries(heads.map((h) => {
        const v = given.get(headKey(h));
        return [h, typeof v === 'string' || typeof v === 'number' ? squash(String(v)).slice(0, LONGEST) : ''];
      }));
      // The app makes a link of it.
      if (!/^https?:\/\//i.test(row.Source)) row.Source = '';
      return needs.every((h) => row[h]) ? [row] : [];
    });
  };
  return { notes: read('notes'), figures: read('figures') };
}

/** Puts these under what is there. Everything goes in as text, never as a formula, but for a figure that is a number. */
export function putNotes(book: Book, notes: Notes): Book {
  let next = book;
  noteTabs(book).forEach((name, i) => {
    const kind = KINDS[i];
    const tab = next.tabs.find((t) => t.name === name);
    const place = placeIn(tab, kind);
    if (!notes[kind].length) return;
    if (!tab || !place) throw new Error(`There is no tab ${name} with a heading Company to put them in.`);
    const last = place.lines.findLastIndex((line) => line.some((t) => t !== '')) + 1;
    const entries = notes[kind].flatMap((row, n): TabEntry[] => [...place.at].flatMap(([h, col]) => {
      const text = row[h];
      if (!text) return [];
      return [{ row: last + 1 + n, col, to: { v: h === 'Value' && /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text } }];
    }));
    next = enterCells(next, name, entries);
  });
  return next;
}

/** The tabs with rows further down than the app reads, by its settings. */
export function beyondReach(book: Book): { tab: string; to: number }[] {
  return KINDS.flatMap((kind) => {
    const d = datasetOf(book, kind);
    const tab = d && book.tabs.find((t) => t.name === d.tab);
    if (!d || !tab) return [];
    const { r1 } = parseRange(`T!${d.range}`);
    return r1 !== undefined && tab.cells.findLastIndex((line) => line.some((c) => c?.v !== undefined && c.v !== '')) > r1 ? [{ tab: d.tab, to: r1 + 1 }] : [];
  });
}

/** Remembers the files that were dealt with. */
export const settleNotes = (book: Book, files: string[]): Book => ({ ...book, notesFrom: [...new Set([...(book.notesFrom ?? []), ...files])].slice(-200) });

/**
 * What the writer gets: which companies to write about, and what there is already, so that nothing is written twice. Names,
 * tickers and public notes only.
 */
export function listForWriter(book: Book, companies: ResearchCompany[]): string {
  const tabs = noteTabs(book);
  const [notes, figures] = KINDS.map((kind, i) => rowsIn(book.tabs.find((t) => t.name === tabs[i]), kind));
  const some = (rows: NoteRow[], heads: string[]) => rows.map((r) => heads.map((h) => r[h] ?? ''));
  const has = { notes: ['Company', 'Kind', 'Period', 'Date', 'Headline'], figures: ['Company', 'Period', 'Metric', 'Group'] };
  const list = {
    about: 'Companies to write notes about, and the notes that the Finance Tool has already. The writer puts a new file “New notes <date>.json” in this folder.',
    companies: companies.filter((c) => c.follow !== false).map((c) => ({ name: c.name, ticker: c.ticker, ...(c.unlisted ? { unlisted: true } : {}) })),
    columns: has,
    notes: some(notes, has.notes),
    figures: some(figures, has.figures),
  };
  return `${JSON.stringify(list, null, 1)}\n`;
}
