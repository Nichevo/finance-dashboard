/** Reads the figures from the Finance Tool's locked copy instead of from the Google sheet. */
import type { SheetData } from './load';
import { unlock, WrongKey, type OpenKey } from './locked';
import { readToolCopy, sheetDataOf } from './toolCopy';

/** Something has to be done in More first. The message says what. */
export class NotSetUp extends Error {}

export interface ToolAccess {
  connected: boolean;
  key: OpenKey | null;
  /** The locked file, or null when it isn't in the app's folder. */
  download: () => Promise<Uint8Array<ArrayBuffer> | null>;
}

export async function loadFromTool({ connected, key, download }: ToolAccess): Promise<SheetData> {
  if (!connected) throw new NotSetUp('Connect Dropbox to get the copy from your Finance Tool.');
  if (!key) throw new NotSetUp('This device needs the key of your Finance Tool.');
  const bytes = await download();
  if (!bytes) throw new NotSetUp('Your Finance Tool hasn’t put a copy in the app’s Dropbox folder yet.');
  try {
    return sheetDataOf(readToolCopy(await unlock(bytes, key)));
  } catch (e) {
    throw e instanceof WrongKey ? new NotSetUp('Your Finance Tool uses another key now. Put the new one in on this device.') : e;
  }
}
