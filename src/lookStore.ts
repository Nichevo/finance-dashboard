/**
 * Look scores and their weights, kept in this browser so the Sectors and Companies tabs can show
 * them without loading every company again. Records are only public figures (prices, P/E, checks,
 * analyst targets) worked out from tickers; no amounts or holdings.
 */
import { useEffect, useState } from 'react';
import type { LookRecord } from './model/lookScore';
import { LOOK_DEFS } from './model/lookScore';
import type { Assumptions } from './model/scenario';
import { defaultsOf, sanitise } from './model/scenario';

const KEY = 'fd.look.v1';
const WKEY = 'fd.look.weights.v1';
const EVENT = 'fd-look';

const read = <T,>(k: string, fallback: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? fallback; } catch { return fallback; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* kept for this visit only */ } };
let mem: Record<string, LookRecord> | null = null;

export function loadLooks(): Record<string, LookRecord> {
  if (!mem) mem = read<Record<string, LookRecord>>(KEY, {});
  return mem;
}

export function saveLook(r: LookRecord): void {
  const all = loadLooks();
  if (JSON.stringify(all[r.symbol]) === JSON.stringify(r)) return;
  mem = { ...all, [r.symbol]: r };
  write(KEY, mem);
  try { window.dispatchEvent(new Event(EVENT)); } catch { /* tests */ }
}

/** Every saved record, updated when any part of the app saves one. */
export function useLookRecords(): Record<string, LookRecord> {
  const [all, setAll] = useState(loadLooks);
  useEffect(() => {
    const on = () => setAll(loadLooks());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return all;
}

/** How much each part counts, per device; changing it anywhere updates everywhere. */
export function useLookWeights(): [Assumptions, (key: string, v: number) => void, () => void] {
  const load = () => sanitise(LOOK_DEFS, read<Partial<Assumptions>>(WKEY, {}));
  const [w, setW] = useState(load);
  useEffect(() => {
    const on = () => setW(load());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  const set = (key: string, v: number) => { write(WKEY, { ...load(), [key]: v }); window.dispatchEvent(new Event(EVENT)); };
  const reset = () => { write(WKEY, defaultsOf(LOOK_DEFS)); window.dispatchEvent(new Event(EVENT)); };
  return [w, set, reset];
}
