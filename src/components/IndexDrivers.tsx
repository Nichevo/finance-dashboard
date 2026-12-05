import { useEffect, useMemo, useState } from 'react';
import { priceHistory, valuation } from '../data/companyData';
import type { Member, MemberData, Period } from '../model/indexMembers';
import { PRICE_WEIGHTED, drivers, rankBy } from '../model/indexMembers';
import type { MarketMoves } from '../model/markets';
import { p1 } from './investUi';
import { Help } from './Fold';

type Loaded = { state: 'loading' } | { state: 'done'; d: MemberData } | { state: 'error' };

/** Each member's year of prices and market value, loaded once the index is opened. */
function useMembers(members: Member[], attempt: number): Record<string, Loaded> {
  const [got, setGot] = useState<Record<string, Loaded>>({});
  const key = members.map((m) => m.ticker).join(',');
  useEffect(() => {
    let live = true;
    setGot((was) => Object.fromEntries(members.map((m) => [m.ticker, was[m.ticker]?.state === 'done' ? was[m.ticker] : { state: 'loading' } as Loaded])));
    for (const m of members) {
      Promise.all([priceHistory(m.ticker, '1y'), valuation(m.ticker).catch(() => null)]).then(
        ([h, v]) => live && setGot((g) => ({ ...g, [m.ticker]: { state: 'done', d: { h, cap: v?.marketCap ? { value: v.marketCap, asOf: v.capAsOf, currency: v.currency } : null } } })),
        () => live && setGot((g) => ({ ...g, [m.ticker]: g[m.ticker]?.state === 'done' ? g[m.ticker] : { state: 'error' } })),
      );
    }
    return () => { live = false; };
  }, [key, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  return got;
}

const PERIODS: { id: Period; label: string }[] = [{ id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }, { id: 'year', label: 'Year' }];

/** Money amounts in a short form: "+$1.2tn", "−NZ$350m". */
function money(n: number | null, cur: string): string {
  if (n == null || !Number.isFinite(n)) return '–';
  const sym = ({ USD: '$', NZD: 'NZ$', AUD: 'A$', GBP: '£', EUR: '€', JPY: '¥', HKD: 'HK$' } as Record<string, string>)[cur] ?? (cur ? `${cur} ` : '');
  const a = Math.abs(n), s = n < 0 ? '−' : n > 0 ? '+' : '';
  const [v, u] = a >= 1e12 ? [a / 1e12, 'tn'] : a >= 1e9 ? [a / 1e9, 'bn'] : a >= 1e6 ? [a / 1e6, 'm'] : [a, ''];
  return `${s}${sym}${v.toFixed(v >= 100 || !u ? 0 : 1)}${u}`;
}
const tone = (x: number | null) => (x == null ? 'muted' : x > 0 ? 'good' : x < 0 ? 'bad' : '');
const pctPts = (x: number | null) => (x == null ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(2)} pts`);

/** A bar either side of zero, scaled to the biggest value in the table. */
function Bar({ v, max }: { v: number | null; max: number }) {
  if (v == null || !(max > 0)) return null;
  const w = Math.min(50, (Math.abs(v) / max) * 50);
  return (
    <span className="dbar" aria-hidden="true">
      <span className={v >= 0 ? 'up' : 'down'} style={v >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }} />
    </span>
  );
}

/** What moved one index: its sectors and largest members over a week, a month or a year. */
export function IndexDrivers({ label, symbol, members, moves, onClose }: { label: string; symbol: string; members: Member[]; moves: MarketMoves | null; onClose: () => void }) {
  const [period, setPeriod] = useState<Period>('week');
  const [view, setView] = useState<'sectors' | 'companies'>('sectors');
  const [by, setBy] = useState<'size' | 'pct'>('size');
  const [attempt, setAttempt] = useState(0);
  const [all, setAll] = useState(false);
  const got = useMembers(members, attempt);
  const data = useMemo(() => Object.fromEntries(Object.entries(got).flatMap(([k, l]) => (l.state === 'done' ? [[k, l.d]] : []))), [got]);
  const d = useMemo(() => drivers(members, data, period), [members, data, period]);
  const loading = members.filter((m) => (got[m.ticker]?.state ?? 'loading') === 'loading').length;
  const failed = members.filter((m) => got[m.ticker]?.state === 'error');
  const sized = d.currency !== '';
  const rows = view === 'sectors'
    ? rankBy(d.sectors, sized ? by : 'pct').map((s) => ({ key: s.sector, name: s.sector, sub: `${s.members} ${s.members === 1 ? 'company' : 'companies'}`, move: s.move, change: s.change, contribution: s.contribution, cur: d.currency }))
    : rankBy(d.members.filter((m) => m.move != null), by).map((m) => ({ key: m.ticker, name: m.name, sub: view === 'companies' ? m.sector : '', move: m.move, change: m.change, contribution: m.contribution, cur: m.currency }));
  const barOf = (r: { move: number | null; contribution: number | null; change: number | null }) => (by === 'pct' || !sized ? r.move : r.contribution);
  const max = Math.max(0, ...rows.map((r) => Math.abs(barOf(r) ?? 0)));
  const indexMove = moves?.[period] ?? null;

  return (
    <div className="drivers" id="index-drivers">
      <div className="drivers-head">
        <h3>What moved the {label}</h3>
        <button className="ghost small" onClick={onClose}>Close</button>
      </div>
      <div className="segmented" role="group" aria-label="Period">
        {PERIODS.map((p) => <button key={p.id} aria-pressed={period === p.id} onClick={() => setPeriod(p.id)}>{p.label}</button>)}
      </div>
      <div className="chips" role="group" aria-label="Show">
        <button className={`chip${view === 'sectors' ? ' on' : ''}`} aria-pressed={view === 'sectors'} onClick={() => setView('sectors')}>Sectors</button>
        <button className={`chip${view === 'companies' ? ' on' : ''}`} aria-pressed={view === 'companies'} onClick={() => setView('companies')}>Companies</button>
        <span className="muted small">Biggest by</span>
        <button className={`chip${by === 'size' ? ' on' : ''}`} aria-pressed={by === 'size'} onClick={() => setBy('size')}>Size</button>
        <button className={`chip${by === 'pct' ? ' on' : ''}`} aria-pressed={by === 'pct'} onClick={() => setBy('pct')}>%</button>
      </div>
      <p className="small">
        The index moved <strong className={tone(indexMove)}>{indexMove == null ? '–' : p1(indexMove, true)}</strong> over the {period}
        {d.combined != null && <>; its {d.members.filter((m) => m.change != null).length} largest members together moved <strong className={tone(d.combined)}>{p1(d.combined, true)}</strong></>}.
      </p>
      {loading > 0 && <p className="muted small">Loading {loading} of {members.length} companies…</p>}
      {failed.length > 0 && (
        <p className="warn small">
          No prices for {failed.map((m) => m.name).join(', ')} (Yahoo may be busy).{' '}
          <button className="ghost small" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </p>
      )}
      <div className="hscroll">
        <table className="moves drivers-table" aria-label={`What moved the ${label}`}>
          <thead>
            <tr>
              <th>{view === 'sectors' ? 'Sector' : 'Company'}</th>
              <th className="num">Move</th>
              {sized || view === 'companies' ? <th className="num">Value change</th> : null}
              {sized && <th className="num wide-cell">Added to move</th>}
              <th className="bar-col wide-cell" />
            </tr>
          </thead>
          <tbody>
            {(all ? rows : rows.slice(0, 10)).map((r) => (
              <tr key={r.key}>
                <th scope="row">{r.name}{r.sub ? <small className="muted sub"> {r.sub}</small> : null}</th>
                <td className={`num ${tone(r.move)}`}>{r.move == null ? '–' : p1(r.move, true)}</td>
                {sized || view === 'companies' ? <td className={`num ${tone(r.change)}`}>{money(r.change, r.cur)}</td> : null}
                {sized && <td className={`num wide-cell ${tone(r.contribution)}`}>{pctPts(r.contribution)}</td>}
                <td className="bar-col wide-cell"><Bar v={barOf(r)} max={max} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 10 && <button className="ghost small" onClick={() => setAll(!all)}>{all ? 'Show the top 10' : `Show all ${rows.length}`}</button>}
      <Help>
        Size is the change in each company's market value (shares × price) over the {period}; "Added to move" is how many percentage points it added to the largest members' combined move.
        {' '}Sectors add up their companies. Only the index's largest members are included, so the rest of the index can pull the total a little either way.
        {PRICE_WEIGHTED.has(symbol) ? ' This index counts each company by its share price rather than its size, so it can move differently from the sizes shown.' : ''}
        {!sized ? ' The companies are in more than one currency, so sizes are shown per company only.' : ''}
        {d.unsized ? ` ${d.unsized} ${d.unsized === 1 ? 'company has' : 'companies have'} no market value from Yahoo and ${d.unsized === 1 ? 'is' : 'are'} left out of the sizes.` : ''}
        {' '}Change the list with a setting <code>members:{symbol}</code>, e.g. <code>Example Co (EXC.NZ, Health care); …</code>.
      </Help>
    </div>
  );
}
