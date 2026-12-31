/**
 * The other workbooks that the app reads besides the finance sheet, such as the one with your investments. The tool has
 * all of their tabs, with their formulas, which only look within their own workbook. Everything that works on the tabs of
 * a book works on theirs too: `inside` gives a book that has nothing but them.
 */
import { emptyBook, type Book } from './book';
import { tabsApart, tabsStill, type TabApart } from './leads';
import { compareTabs, sheetTime, type TabComparison } from './tabCalc';
import type { TabClash } from './tabEdit';
import { bringOver } from './tabList';
import { readTab, type Tab } from './tabs';
import { withOpenEnds } from './openEnds';
import type { Workbook } from './xlsx';
import { CONFIG_TAB } from '../../../src/config/appConfig';

export interface OtherWorkbook {
  /** The setting of the app that has its link. */
  key: string;
  /** The file of its last copy, and when that was made. */
  file: string;
  made: string;
  tabs: Tab[];
  /** The tabs that were removed here, by the names that Google still has them under. */
  gone: string[];
  /** The tabs that you put away yourself, or brought back, by name. */
  away: Record<string, boolean>;
}

export const workbookIn = (book: Book, key: string): OtherWorkbook | undefined => book.workbooks.find((w) => w.key === key);

/** The name of a file without what a browser puts behind it when there is one with that name already. */
export const plainName = (file: string) => file.replace(/( ?\(\d+\))?\.xlsx$/i, '');

/**
 * What each of them is called: the first part of its file's name, such as "Investments" for "Investments - 2026.xlsx", or
 * more of it when something else has that name. By key.
 */
export function titlesOf(all: OtherWorkbook[], taken: string[] = []): Map<string, string> {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  return new Map(all.map(({ key, file }) => {
    const whole = plainName(file);
    const title = [whole.split(/\s+[-–—]\s+/)[0], whole, ...all.map((_, i) => `${whole} ${i + 2}`)].find((t) => t && !used.has(t.toLowerCase())) ?? whole;
    used.add(title.toLowerCase());
    return [key, title];
  }));
}

/** A book with only the tabs of this workbook. Undefined when the tool doesn't have it. */
export function inside(book: Book, key: string): Book | undefined {
  const its = workbookIn(book, key);
  return its && { ...emptyBook(), tabs: its.tabs, gone: its.gone, away: its.away, within: { key, settings: book.tabs.find((t) => t.name === CONFIG_TAB) } };
}

/** Changes something in one of them. The same book comes back when nothing does. */
export function changeInside(book: Book, key: string, how: (book: Book) => Book): Book {
  const was = inside(book, key);
  const now = was && how(was);
  if (!now || now === was) return book;
  const settings = now.within?.settings;
  return {
    ...book,
    workbooks: book.workbooks.map((w) => (w.key === key ? { ...w, tabs: now.tabs, gone: now.gone, away: now.away } : w)),
    // Rows that come and go there move what the app reads.
    ...(settings && settings !== was.within!.settings ? { tabs: book.tabs.map((t) => (t.name === CONFIG_TAB ? settings : t)) } : {}),
  };
}

/** What came of loading a copy. */
export interface WorkbookCheck {
  file: string;
  tabs: TabComparison;
  clashes: TabClash[];
  /** What is otherwise in Google, when the copy was only looked at. */
  apart?: TabApart[];
}

/** Looks at a copy of a workbook that is here already. Only what Google has by now is remembered. */
export function lookAtWorkbook(book: Book, key: string, wb: Workbook, file: { name: string; modified: number }): { book: Book; check: WorkbookCheck } {
  const mine = workbookIn(book, key)!;
  const { book: merged, check } = takeWorkbook(book, key, wb, file);
  const theirs = workbookIn(merged, key)!;
  const its = { ...mine, file: theirs.file, made: theirs.made, tabs: tabsStill(mine, theirs), gone: theirs.gone };
  return { book: { ...book, workbooks: book.workbooks.map((w) => (w === mine ? its : w)) }, check: { ...check, clashes: [], apart: tabsApart(mine, theirs) } };
}

/** Every tab of a workbook, as it is in Google. */
export const tabsIn = (wb: Workbook): Tab[] =>
  wb.names.flatMap((name) => {
    const grid = wb.sheet(name);
    return grid ? [{ ...withOpenEnds(readTab(name, grid, '')), ...(wb.hidden.has(name) ? { isHidden: true as const } : {}) }] : [];
  });

/** Loads a copy of a workbook. What was changed here and isn't in it yet stays, unless it was changed there as well. */
export function takeWorkbook(book: Book, key: string, wb: Workbook, file: { name: string; modified: number }): { book: Book; check: WorkbookCheck } {
  const had = workbookIn(book, key);
  const theirs = tabsIn(wb);
  const made = new Date(file.modified);
  const { tabs, gone, clashes } = bringOver({ tabs: theirs, behind: [] }, had ?? { tabs: [], gone: [] });
  const its: OtherWorkbook = { key, file: file.name, made: made.toISOString(), tabs, gone, away: had?.away ?? {} };
  return {
    book: { ...book, workbooks: had ? book.workbooks.map((w) => (w === had ? its : w)) : [...book.workbooks, its] },
    check: { file: file.name, tabs: compareTabs({ ...emptyBook(), tabs: theirs }, wb, sheetTime(made)), clashes },
  };
}
