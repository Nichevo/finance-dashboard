/**
 * Per-device settings, kept in this browser's localStorage only.
 * Real financial data is NOT stored here: it is held in memory and re-read
 * from Google on each launch.
 */
import type { Scenario } from './model/scenario';

const KEY = 'dashboard.settings.v1';

export interface Settings {
  source: 'sample' | 'google';
  spreadsheetId: string;
  scenarios: Scenario[];
}

const DEFAULTS: Settings = { source: 'sample', spreadsheetId: '', scenarios: [] };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return DEFAULTS;
  }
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
