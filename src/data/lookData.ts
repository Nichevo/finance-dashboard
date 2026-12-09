/**
 * Works out a company's look score parts from public data: ten years of prices, yearly figures
 * (SEC or Yahoo), analyst targets and its market's year. Only the ticker and name leave the device.
 */
import { useEffect, useState } from 'react';
import { analysts, anyFinancials, priceHistory } from './companyData';
import { companyChecks } from '../model/company';
import { peBand } from '../model/glance';
import type { LookItem, LookRecord } from '../model/lookScore';
import { fresh, lookParts, lookRef, lookUniverse, monthChange, yearChange } from '../model/lookScore';
import { membersFor } from '../model/indexMembers';
import { priceSymbol } from '../model/price';
import { SECTORS, SECTOR_INFO } from '../model/sectors';
import { loadLooks, saveLook, useLookRecords } from '../lookStore';

export const FUNDS = Object.fromEntries(SECTORS.map((s) => [s, SECTOR_INFO[s].fund]));
const today = () => new Date().toISOString().slice(0, 10);

export async function lookFor(item: LookItem): Promise<LookRecord> {
  const ref = lookRef(item.symbol, item.sector, FUNDS);
  const [long, short, fin, a, refH] = await Promise.all([
    priceHistory(item.symbol, '10y').catch(() => null),
    priceHistory(item.symbol, '1y').catch(() => null),
    anyFinancials(item.name, item.symbol).then((x) => x.fin).catch(() => null),
    analysts(item.symbol).catch(() => null),
    priceHistory(ref.symbol, '1y').catch(() => null),
  ]);
  const h = long ?? short;
  const parts = lookParts({ band: peBand(long, fin), checks: fin ? companyChecks(fin) : [], h, ref: { label: ref.label, h: refH }, analysts: a });
  return { symbol: item.symbol, name: item.name, sector: item.sector, parts, month: monthChange(h), year: yearChange(h), asOf: today() };
}

/**
 * Saved records for `items`, working out (a few at a time) any that are missing or over three days
 * old once `on`. Returns the records and how many are still to come.
 */
export function useLookScores(items: LookItem[], on: boolean): { records: Record<string, LookRecord>; waiting: number } {
  const all = useLookRecords();
  const [waiting, setWaiting] = useState(0);
  const key = items.map((i) => i.symbol).join(',');
  useEffect(() => {
    if (!on) return;
    let live = true;
    const d = today();
    const todo = items.filter((i) => !fresh(loadLooks()[i.symbol], d));
    setWaiting(todo.length);
    let next = 0;
    const worker = async () => {
      while (live && next < todo.length) {
        const item = todo[next++];
        try { const r = await lookFor(item); if (live) saveLook(r); } catch { /* skipped; tried again next visit */ }
        if (live) setWaiting((n) => Math.max(0, n - 1));
      }
    };
    void Promise.all([worker(), worker(), worker()]);
    return () => { live = false; };
  }, [key, on]); // eslint-disable-line react-hooks/exhaustive-deps
  return { records: all, waiting };
}

/** The companies to score: the ones you follow (tagged You hold / Watching), the NZX 50 and the largest S&P 500 companies. */
export function lookItems(list: { name: string; ticker: string; country?: string; sector?: string; group: string }[], settings: Record<string, string>): LookItem[] {
  return lookUniverse(
    list.filter((c) => c.ticker).map((c) => ({ name: c.name, symbol: priceSymbol(c.ticker, c.country), sector: c.sector, tag: c.group === 'watch' ? 'Watching' : 'You hold' })),
    [{ tag: 'NZX 50', members: membersFor('^NZ50', settings) }, { tag: 'S&P 500', members: membersFor('^GSPC', settings) }],
  );
}
