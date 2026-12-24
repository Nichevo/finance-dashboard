/** The made-up sheet as the tool has it after loading a copy, for tests. */
import { emptyBook, type Book } from '../model/book';
import { readGoogleCopy, type GoogleCopy } from '../model/googleCopy';
import { mergeGoogle } from '../model/googleSync';
import { openWorkbook } from '../model/xlsx';
import { googleCopy, type FakeSheetOptions } from './files';
import { fakeRows } from './world';

/** When the copy was loaded. */
export const TODAY = '2026-12-01T09:00:00Z';

export const sheetCopy = (options: FakeSheetOptions = {}, rows = fakeRows()): GoogleCopy => readGoogleCopy(openWorkbook(googleCopy(rows, options).bytes), TODAY);

export const loadedBook = (copy = sheetCopy()): Book => mergeGoogle(emptyBook(), copy, 'copy.xlsx', TODAY).book;
