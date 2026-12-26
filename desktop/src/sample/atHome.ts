/** The made-up list of things at home the way that the tests look at it, after the app has read its settings. */
import { emptyBook, type Book } from '../model/book';
import { readForApp } from '../model/forApp';
import { readGoogleCopy } from '../model/googleCopy';
import { mergeGoogle } from '../model/googleSync';
import { calcOf, sheetTime } from '../model/tabCalc';
import { enterCells, placeOf } from '../model/tabEdit';
import { cellIn } from '../model/tabs';
import { thingsIn } from '../model/things';
import { openWorkbook } from '../model/xlsx';
import { appSheet } from './app';
import { TODAY } from './loaded';
import { THINGS_AT_HOME } from './whatIfs';
import { fakeRows } from './world';

export async function thingsAtHome(now: Date) {
  const wb = openWorkbook(appSheet(fakeRows()).bytes);
  const book = mergeGoogle(emptyBook(), readGoogleCopy(wb, TODAY), 'copy.xlsx', TODAY).book;
  const part = (await readForApp(null, wb, { file: 'copy.xlsx', at: now.toISOString() } as never))!;
  const tabOf = (b: Book) => b.tabs.find((t) => t.name === THINGS_AT_HOME)!;
  const calc = (b: Book) => calcOf(b, sheetTime(now));
  return {
    book,
    part,
    tabOf,
    calc,
    listOf: (b: Book) => thingsIn(tabOf(b), calc(b), part, now)!,
    at: (b: Book, cell: string) => cellIn(tabOf(b), placeOf(cell).row, placeOf(cell).col),
    type: (b: Book, cells: Record<string, string | number | null>) => enterCells(b, THINGS_AT_HOME, Object.entries(cells).map(([cell, v]) => ({ ...placeOf(cell), to: v === null ? null : { v } }))),
  };
}
