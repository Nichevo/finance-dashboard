/**
 * Per-device settings, kept in this browser's localStorage only.
 * Real financial data is NOT stored here: it is held in memory and re-read
 * from Google on each launch.
 */
import { parseSpreadsheetId } from './google/sheets';
import type { Scenario } from './model/scenario';

const KEY = 'dashboard.settings.v1';

export interface Settings {
  /** 'tool' is the locked copy from the Finance Tool on a PC. */
  source: 'sample' | 'google' | 'tool';
  spreadsheetId: string;
  scenarios: Scenario[];
  /** Privacy mode: dollar amounts hidden on screen (for showing someone, or in public). */
  hidden?: boolean;
}

/**
 * The sheet every device opens unless it has been given another one. It comes
 * from the host's VITE_DEFAULT_SHEET (a Cloudflare Pages variable, never committed),
 * so a new device only needs the Google sign-in. Reading the sheet still needs a
 * Google account that has access to it.
 */
export function hostSheetId(): string {
  return parseSpreadsheetId(import.meta.env.VITE_DEFAULT_SHEET ?? '') ?? '';
}

const DEFAULTS: Settings = { source: 'sample', spreadsheetId: '', scenarios: [] };

export function loadSettings(): Settings {
  let s = DEFAULTS;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) s = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    /* fall through to the defaults */
  }
  return withHostSheet(s, hostSheetId());
}

/** Fills in the host's sheet when this device hasn't been given one. */
export function withHostSheet(s: Settings, hostId: string): Settings {
  if (s.spreadsheetId || !hostId) return s;
  return { ...s, source: s.source === 'tool' ? 'tool' : 'google', spreadsheetId: hostId };
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable (private mode): settings last for this session only */
  }
}

export function clearSettings(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
