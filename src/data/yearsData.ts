/**
 * Yearly returns for the Years tab: the whole monthly price history of a market through
 * this site's /api/price function (symbol only), turned into calendar-year returns on the device.
 * Past years never change, so each market's years are kept in localStorage and asked again once a day
 * (for this year's return so far).
 */
import { useEffect, useState } from 'react';
import { priceHistory } from './companyData';
import type { YearReturn } from '../model/yearlyReturns';
import { yearlyReturns } from '../model/yearlyReturns';

export interface YearlySeries { rows: YearReturn[]; currency: string }
const KEY = 'fd.years.v1';
/** Today on this device, as YYYY-MM-DD. */
export function localToday(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
type Store = Record<string, YearlySeries & { at: string }>;

function readStore(): Store {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Store; } catch { return {}; }
}
function save(symbol: string, s: YearlySeries, at: string) {
  try { const all = readStore(); all[symbol] = { ...s, at }; localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* this visit only */ }
}

const inFlight = new Map<string, Promise<YearlySeries | null>>();
/** One market's yearly returns: today's saved copy, else fetched (a saved older copy if the fetch fails). */
export function loadYearly(symbol: string): Promise<YearlySeries | null> {
  const today = localToday();
  const kept = readStore()[symbol];
  if (kept && kept.at === today) return Promise.resolve({ rows: kept.rows, currency: kept.currency });
  if (!inFlight.has(symbol)) {
    inFlight.set(symbol, priceHistory(symbol, 'max').then((h) => {
      if (!h) return kept ? { rows: kept.rows, currency: kept.currency } : null;
      const s = { rows: yearlyReturns(h, today), currency: h.currency };
      if (s.rows.length) save(symbol, s, today);
      return s;
    }).catch((e) => { if (kept) return { rows: kept.rows, currency: kept.currency }; throw e; })
      .finally(() => inFlight.delete(symbol)));
  }
  return inFlight.get(symbol)!;
}

export type YearlyState = { data: Record<string, YearlySeries | null>; errors: Record<string, string>; loading: number };

/** Loads every symbol listed (when `on`), keeping what came back so far. */
export function useYearly(symbols: string[], on: boolean): YearlyState {
  const [st, setSt] = useState<YearlyState>({ data: {}, errors: {}, loading: 0 });
  const key = [...new Set(symbols)].filter(Boolean).sort().join('|');
  useEffect(() => {
    if (!on || !key) return;
    let live = true;
    const list = key.split('|');
    const todo = list.filter((s) => !(s in st.data));
    if (!todo.length) return;
    setSt((o) => ({ ...o, loading: o.loading + todo.length }));
    for (const s of todo) {
      loadYearly(s).then(
        (d) => { if (live) setSt((o) => ({ ...o, data: { ...o.data, [s]: d }, loading: o.loading - 1 })); },
        (e: Error) => { if (live) setSt((o) => ({ ...o, data: { ...o.data, [s]: null }, errors: { ...o.errors, [s]: e.message }, loading: o.loading - 1 })); },
      );
    }
    return () => { live = false; };
  }, [key, on]); // eslint-disable-line react-hooks/exhaustive-deps
  return st;
}
