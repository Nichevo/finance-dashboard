import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { AppConfig } from '../config/appConfig';
import { priceHistory } from '../data/companyData';
import type { Fmt } from '../format';
import type { CompanyNote } from '../model/events';
import { rebaseOn } from '../model/glance';
import { membersFor } from '../model/indexMembers';
import type { Holding } from '../model/invest';
import { marketMoves } from '../model/markets';
import { basket } from '../model/comove';
import { proxySymbol } from '../model/marketView';
import type { PriceHistory } from '../model/price';
import type { Leader, Sector } from '../model/sectors';
import { REACT_THRESHOLDS, SECTORS, SECTOR_INFO, canonicalSector, leaders, reacts, sectorNote, weightsFor, yourSectors } from '../model/sectors';
import { LineChart } from './LineChart';
import { loadLimits } from './HoldingsView';
import { p1 } from './investUi';
import { Help } from './Fold';

type Hists = Record<string, PriceHistory | null>;

/** Price histories for symbols over a range, loaded once `on` (cached by the data layer). */
export function useHistories(symbols: string[], on: boolean, range: '1y' | '5y' = '1y'): Hists | null {
  const [out, setOut] = useState<Hists | null>(null);
  const key = symbols.join(',') + range;
  useEffect(() => {
    if (!on || !symbols.length) return;
    let live = true;
    Promise.all(symbols.map((s) => priceHistory(s, range).then((h) => [s, h] as const, () => [s, null] as const))).then((p) => live && setOut(Object.fromEntries(p)));
    return () => { live = false; };
  }, [key, on]); // eslint-disable-line react-hooks/exhaustive-deps
  return out;
}

const cls = (x: number | null | undefined) => (x == null ? 'muted' : x > 0 ? 'good' : x < 0 ? 'bad' : '');
const pp = (x: number | null | undefined) => (x == null ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}`);
const FUNDS = SECTORS.map((s) => SECTOR_INFO[s].fund);
const heat = (x: number | null | undefined, scale: number) => (x == null ? undefined : { background: `color-mix(in srgb, var(${x >= 0 ? '--good' : '--bad'}) ${Math.min(60, (Math.abs(x) / scale) * 60).toFixed(0)}%, transparent)` });

/** What each sector does when the market, rates, oil or the US dollar move (5 years of weekly prices). */
export function ReactsTable({ on, onPick }: { on: boolean; onPick: (s: Sector) => void }) {
  const hs = useHistories([...FUNDS, '^GSPC', '^TNX', 'CL=F', 'DX-Y.NYB'], on, '5y');
  const rows = useMemo(() => (hs ? SECTORS.map((s) => ({ s, r: reacts(hs[SECTOR_INFO[s].fund], { market: hs['^GSPC'], rates: hs['^TNX'], oil: hs['CL=F'], usd: hs['DX-Y.NYB'] }) })) : []), [hs]);
  if (!on) return null;
  if (!hs) return <p className="muted small">Loading five years of sector prices…</p>;
  const cell = (x: { move: number; weeks: number } | null) => <td className="num" style={heat(x?.move, 0.02)} title={x ? `${x.weeks} weeks` : 'Too few weeks'}>{x ? `${pp(x.move)}%` : '–'}</td>;
  return (
    <>
      <div className="table-scroll">
        <table className="moves reacts">
          <thead><tr><th>Sector</th><th className="num">Market (beta)</th><th className="num">Rates up</th><th className="num">Oil up</th><th className="num">US$ up</th></tr></thead>
          <tbody>
            {rows.map(({ s, r }) => (
              <tr key={s}>
                <th scope="row"><button className="linkish" onClick={() => onPick(s)}>{s}</button></th>
                <td className="num" style={r?.beta != null ? { background: `color-mix(in srgb, var(--accent) ${Math.min(45, Math.abs(r.beta - 1) * 60).toFixed(0)}%, transparent)` } : undefined} title={r?.beta != null ? (r.beta > 1.1 ? 'Swings more than the market' : r.beta < 0.9 ? 'Calmer than the market' : 'Moves about with the market') : ''}>{r?.beta != null ? r.beta.toFixed(2) : '–'}</td>
                {cell(r?.rates ?? null)}{cell(r?.oil ?? null)}{cell(r?.usd ?? null)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Help>
        Average weekly move of each S&amp;P 500 sector fund over the last 5 years in weeks when the US 10-year rate rose {REACT_THRESHOLDS.rates} points or more, oil rose {REACT_THRESHOLDS.oil * 100}% or more, or the US dollar index rose {REACT_THRESHOLDS.usd * 100}% or more.
        Beta above 1 swings more than the market. Measured, not a rule: these relationships change over time.
      </Help>
    </>
  );
}

/** Each sector against the S&P 500 over 3 and 12 months. */
export function LeadersTable({ hs, onPick }: { hs: Hists | null; onPick: (s: Sector) => void }) {
  const rows: Leader[] = useMemo(() => (hs ? leaders(SECTORS.map((s) => ({ label: s, symbol: SECTOR_INFO[s].fund, h: hs[SECTOR_INFO[s].fund] })), hs['^GSPC']) : []), [hs]);
  if (!hs) return <p className="muted small">Loading sectors…</p>;
  const max = Math.max(0.02, ...rows.map((r) => Math.abs(r.m3 ?? 0)));
  return (
    <>
      <div className="sector-bars">
        {rows.map((r) => (
          <div key={r.symbol} className="sector-bar leader-bar">
            <button className="linkish" onClick={() => onPick(r.label as Sector)}>{r.label}</button>
            <span className="sector-track" aria-hidden="true">{r.m3 != null && <i className={r.m3 >= 0 ? 'up' : 'down'} style={{ width: `${(Math.abs(r.m3) / max) * 50}%` }} />}</span>
            <b><span className={cls(r.m3)}>{pp(r.m3)}</span> · <span className={cls(r.m12)}>{pp(r.m12)}</span></b>
            {r.trend && r.trend !== 'leading' && r.trend !== 'lagging' && <small className="step-tag">{r.trend}</small>}
          </div>
        ))}
      </div>
      <Help>Points ahead of (+) or behind (−) the S&amp;P 500 over 3 months (bar) and 12 months. "Turning up" leads lately after a weak year; "fading" is the reverse.</Help>
    </>
  );
}

/** Your money by sector against the NZX 50 and MSCI World. */
export function YourSectorsTable({ holdings, cfg, fmt, onPick }: { holdings: Holding[]; cfg: AppConfig; fmt: Fmt; onPick: (s: Sector) => void }) {
  const [vs, setVs] = useState<'URTH' | '^NZ50'>('URTH');
  const y = useMemo(() => yourSectors(holdings, (h) => proxySymbol({ ...h, region: '' }), cfg.settings), [holdings, cfg.settings]);
  const w = weightsFor(vs, cfg.settings);
  const wt = Object.values(w).reduce((t, x) => t + (x ?? 0), 0) || 1;
  if (!(y.placed > 0)) return <p className="muted small">No holdings with a Sector column or a share fund to spread.</p>;
  const rows = SECTORS.map((s) => ({ s, you: y.share[s] ?? 0, mkt: (w[s] ?? 0) / wt })).filter((r) => r.you > 0.001 || r.mkt > 0.001).sort((a, b) => b.you - a.you);
  const max = Math.max(...rows.map((r) => Math.max(r.you, r.mkt)), 0.05);
  return (
    <>
      <div className="segmented sort-switch" role="group" aria-label="Compare with">
        <button aria-pressed={vs === 'URTH'} onClick={() => setVs('URTH')}>vs MSCI World</button>
        <button aria-pressed={vs === '^NZ50'} onClick={() => setVs('^NZ50')}>vs NZX 50</button>
      </div>
      <div className="weights">
        {rows.map((r) => {
          const d = r.you - r.mkt;
          return (
            <div key={r.s} className="weight-row">
              <button className="linkish" onClick={() => onPick(r.s)}>{r.s}</button>
              <span className="weight-track" aria-hidden="true"><i style={{ width: `${(r.you / max) * 100}%` }} /><b style={{ width: `${(r.mkt / max) * 100}%` }} /></span>
              <span className="num">{p1(r.you)} · {p1(r.mkt)} <b className={Math.abs(d) >= 0.05 ? 'warn-text' : 'muted'}>{pp(d)}</b></span>
            </div>
          );
        })}
      </div>
      <Help>
        Bar = you, line = the {vs === 'URTH' ? 'MSCI World' : 'NZX 50'}; amber when more than 5 points apart. You: {fmt.money(y.placed)} placed: holdings with a Sector column, and share funds spread by the index they follow.
        {y.left > 0 ? ` ${fmt.money(y.left)} in cash, bonds or unknown funds is left out.` : ''} Index weights are approximate (late 2025); replace them with the setting <code>sector_weights:{vs}</code>.
      </Help>
    </>
  );
}

/** One sector: what drives it, how it's done against the market, your money in it, and its companies. */
export function SectorPanel({ sector, hs, holdings, notes, cfg, fmt, onClose, children }: {
  sector: Sector; hs: Hists | null; holdings: Holding[]; notes: CompanyNote[]; cfg: AppConfig; fmt: Fmt; onClose: () => void; children?: ReactNode;
}) {
  const info = SECTOR_INFO[sector];
  const nzMembers = useMemo(() => membersFor('^NZ50', cfg.settings).filter((m) => canonicalSector(m.sector) === sector), [cfg.settings, sector]);
  const nz = useHistories([...nzMembers.map((m) => m.ticker), '^NZ50'], true);
  const nzLine = useMemo(() => (nz ? basket(nzMembers.map((m) => nz[m.ticker])) : null), [nz, nzMembers]);
  const fund = hs?.[info.fund] ?? null, sp = hs?.['^GSPC'] ?? null, nzx = nz?.['^NZ50'] ?? null;
  const chart = useMemo(() => {
    if (!fund) return null;
    const series = [{ key: 'us', label: `US ${sector.toLowerCase()}`, h: fund, colour: 'var(--accent)', bold: true }, { key: 'sp', label: 'S&P 500', h: sp, colour: 'var(--muted)', dashed: true },
      { key: 'nz', label: `NZ ${sector.toLowerCase()}`, h: nzLine, colour: 'var(--want)', bold: true }, { key: 'nzx', label: 'NZX 50', h: nzx, colour: 'var(--need)', dashed: true }].filter((x) => x.h);
    const v = rebaseOn(fund.dates, series.map((x) => ({ dates: x.h!.dates, values: x.h!.closes })));
    return { dates: fund.dates, lines: series.map((x, i) => ({ key: x.key, label: x.label, values: v[i], colour: x.colour, bold: x.bold, dashed: x.dashed })) };
  }, [fund, sp, nzLine, nzx, sector]);
  const total = holdings.filter((h) => Number.isFinite(h.value)).reduce((t, h) => t + h.value, 0);
  const y = useMemo(() => yourSectors(holdings, (h) => proxySymbol({ ...h, region: '' }), cfg.settings), [holdings, cfg.settings]);
  const mine = y.value[sector] ?? 0;
  const limit = loadLimits(cfg).limit_group;
  const direct = holdings.filter((h) => canonicalSector(h.sector) === sector);
  const note = sectorNote(notes, sector);
  const memberRows = nzMembers.map((m) => ({ ...m, year: nz?.[m.ticker] ? marketMoves(nz[m.ticker]!)?.year ?? null : null })).sort((a, b) => (b.year ?? -9) - (a.year ?? -9));
  return (
    <div className="extra-card sector-panel">
      <div className="row-between"><h4>{sector}</h4><button className="chip" onClick={onClose}>Close</button></div>
      <p className="small sector-about">{info.about}</p>
      {note && <p className="small"><b>{note.title || 'Outlook'}</b>{note.detail ? `: ${note.detail}` : ''} <span className="muted">({note.date || note.period}{note.by ? `, ${note.by}` : ''})</span></p>}
      {chart && (
        <LineChart dates={chart.dates} lines={chart.lines} fmtY={(n) => n.toFixed(0)} zero={100} height={180} label={`${sector} against the market over a year, start = 100`}
          xEvery={Math.max(1, Math.ceil(chart.dates.length / 5))} xTick={(d) => d.slice(5, 7) + '/' + d.slice(2, 4)} />
      )}
      <div className="glance-stats">
        <div className="stat"><span>Your money in it</span><b>{fmt.money(mine)} <small className="muted">{total > 0 ? p1(mine / total) : ''} · limit {p1(limit)}</small></b></div>
        <div className="stat"><span>Index weight</span><b>NZX 50 {p1((weightsFor('^NZ50', cfg.settings)[sector] ?? 0) / 100)} <small className="muted">World {p1((weightsFor('URTH', cfg.settings)[sector] ?? 0) / 100)}</small></b></div>
      </div>
      {children}
      {direct.length > 0 && (
        <table className="moves"><thead><tr><th>You hold directly</th><th className="num">Value</th></tr></thead>
          <tbody>{direct.map((h, i) => <tr key={h.name + i}><th scope="row">{h.name.replace(/\s*[–-]\s.*$/, '')}<small className="muted"> {h.platform}</small></th><td className="num">{fmt.money(h.value)}</td></tr>)}</tbody></table>
      )}
      {memberRows.length > 0 && (
        <table className="moves"><thead><tr><th>In the NZX 50</th><th className="num">Year</th></tr></thead>
          <tbody>{memberRows.map((m) => <tr key={m.ticker}><th scope="row">{m.name}</th><td className={`num ${cls(m.year)}`}>{m.year != null ? p1(m.year, true) : '…'}</td></tr>)}</tbody></table>
      )}
      <Help>Your money counts holdings with this Sector plus this sector's share of the index funds you hold. The NZ line is the NZX 50 members in this sector, equally weighted. Sector outlooks come from Company notes rows with Kind <code>Sector</code>.</Help>
    </div>
  );
}
