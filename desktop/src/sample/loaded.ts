/** The made-up sheet as the tool has it after loading a copy, for tests. */
import { emptyBook, type Book } from '../model/book';
import { readGoogleCopy, type GoogleCopy } from '../model/googleCopy';
import { mergeGoogle } from '../model/googleSync';
import { openWorkbook } from '../model/xlsx';
import { googleCopy, type FakeSheetOptions } from './files';
import { fakeRows } from './world';

export const sheetCopy = (options: FakeSheetOptions = {}, rows = fakeRows()): GoogleCopy => readGoogleCopy(openWorkbook(googleCopy(rows, options).bytes));

export const loadedBook = (copy = sheetCopy()): Book => mergeGoogle(emptyBook(), copy, 'copy.xlsx', '2026-12-01T09:00:00Z').book;
