/**
 * The copy that the Finance Tool makes for this app: the same data as the app reads from the Google sheet, so that every
 * screen works with either. The tool uses this file too, which keeps both ends of it the same.
 */
import { parseConfig } from '../config/appConfig';
import type { CanEnter } from './entries';
import type { SheetData } from './load';

/** The app's part of the workbooks, without the settings that it reads again itself. */
export type SheetCopy = Pick<SheetData, 'columns' | 'found' | 'missing' | 'datasets'> & Required<Pick<SheetData, 'configGrid' | 'headers' | 'signature'>>;

/** The file that a workbook's cells were read from, and when it was downloaded. */
export interface CopyOf {
  file: string;
  at: string;
}

export interface ToolCopy {
  app: 'Finance Tool';
  version: 1;
  /** ISO time. */
  made: string;
  /** By workbook: '' is the finance sheet, and the others go by the setting that has their link. */
  from: Record<string, CopyOf>;
  sheet: SheetCopy;
  /** What can be typed on a phone. Missing in a copy from before that was possible. */
  can?: CanEnter;
}

/** What the locked file is called, in the app's own folder in Dropbox. */
export const LOCKED_NAME = 'Finance for the app.locked';

/** Reads what was in a copy. A newer one than this app knows is refused, because its figures could mean something else. */
export function readToolCopy(text: string): ToolCopy {
  const c = JSON.parse(text) as Partial<ToolCopy>;
  if (c.app !== 'Finance Tool' || !c.sheet || !c.made) throw new Error('This isn’t a copy from the Finance Tool.');
  if (c.version !== 1) throw new Error('This copy is from a newer Finance Tool than the app knows. Update the app.');
  return c as ToolCopy;
}

/** What the screens show, from such a copy. */
export const sheetDataOf = (c: ToolCopy): SheetData => ({ loadedAt: c.made, config: parseConfig(c.sheet.configGrid), ...c.sheet, ...(c.can ? { can: c.can } : {}) });
