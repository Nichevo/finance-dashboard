/** Each company's usual P/E range, remembered in this browser when its page works it out (for Home alerts). */
import type { PeMemo } from './model/shareAlerts';

const KEY = 'dashboard.pe.v1';

export function loadPeMemos(): Record<string, PeMemo> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, PeMemo>;
  } catch {
    return {};
  }
}

export function savePeMemo(symbol: string, memo: PeMemo): void {
  try {
    const all = loadPeMemos();
    if (JSON.stringify(all[symbol]) === JSON.stringify(memo)) return;
    localStorage.setItem(KEY, JSON.stringify({ ...all, [symbol]: memo }));
  } catch {
    /* kept for this visit only */
  }
}
