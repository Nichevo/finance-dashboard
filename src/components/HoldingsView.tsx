/** Investments → Holdings: each holding with its weight and gain or loss, and concentration flags. */
import { useEffect, useMemo, useState } from 'react';
import type { AppConfig } from '../config/appConfig';
import type { Fmt } from '../format';
import type { Holding } from '../model/invest';
import { exposures, flags, HOLDING_DEFS, KIND_LABEL, limitDefaults, lines, totals, type Exposure, type Kind } from '../model/holdings';
import { defaultsOf, sanitise, type Assumptions } from '../model/scenario';
import { AssumptionControls } from './AssumptionControls';
import { Tile, p1 } from './investUi';

const KEY = 'fd.holdings.limits';

/** This device's limits (sliders), starting from the settings tab. */
export function loadLimits(cfg: AppConfig): Assumptions {
  try {
    return sanitise(HOLDING_DEFS, { ...defaultsOf(HOLDING_DEFS), ...limitDefaults(cfg), ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Assumptions>) });
  } catch {
    return limitDefaults(cfg);
  }
}

export function HoldingsTiles({ holdings, fmt }: { holdings: Holding[]; fmt: Fmt }) {
  const t = totals(lines(holdings));
  return (
    <div className="tiles">
      <Tile label="Total investments" value={fmt.money(t.value)} sub={`${t.count} holdings`} />
      {t.costed > 0 && (
        <Tile
          label="Gain or loss"
          value={`${t.gain >= 0 ? '+' : '−'}${fmt.money(Math.abs(t.gain))}`}
          sub={`${p1(t.gainPct, true)} on ${t.costed} with a cost`}
          tone={t.gain >= 0 ? 'good' : 'bad'}
        />
      )}
    </div>
  );
}

type Sort = 'value' | 'gain' | 'platform';

export function LiveHoldings({ holdings, fmt }: { holdings: Holding[]; fmt: Fmt }) {
  const [sort, setSort] = useState<Sort>('value');
  const [all, setAll] = useState(false);
  const ls = useMemo(() => {
    const l = lines(holdings);
    const by: Record<Sort, (a: (typeof l)[0], b: (typeof l)[0]) => number> = {
      value: (a, b) => b.value - a.value,
      gain: (a, b) => (Number.isFinite(b.gainPct) ? b.gainPct : -Infinity) - (Number.isFinite(a.gainPct) ? a.gainPct : -Infinity),
      platform: (a, b) => a.platform.localeCompare(b.platform) || b.value - a.value,
    };
    return [...l].sort(by[sort]);
  }, [holdings, sort]);
  const shown = all ? ls : ls.slice(0, 12);
  const noCost = !ls.some((l) => Number.isFinite(l.gain));
  return (
    <section className="card" id="inv-live">
      <div className="card-head">
        <h2>Each holding</h2>
        <div className="segmented" role="group" aria-label="Sort holdings by">
          <button aria-pressed={sort === 'value'} onClick={() => setSort('value')}>Value</button>
          <button aria-pressed={sort === 'gain'} onClick={() => setSort('gain')}>Gain</button>
          <button aria-pressed={sort === 'platform'} onClick={() => setSort('platform')}>Platform</button>
        </div>
      </div>
      <ul className="hold-list">
        {shown.map((l, i) => (
          <li key={`${l.platform}|${l.name}|${i}`}>
            <span className="hold-name">
              {l.short}
              <small className="muted">
                {l.platform}
                {Number.isFinite(l.units ?? NaN) && ` · ${(l.units ?? 0).toLocaleString(undefined, { maximumFractionDigits: 4 })} units`}
                {Number.isFinite(l.price) && ` at ${fmt.money(l.price).replace(/\.00$/, '')}`}
                {extra(l.name, l.short) && ` · ${extra(l.name, l.short)}`}
              </small>
            </span>
            <span className="hold-num">
              {fmt.money(l.value)}
              <small className="muted">{p1(l.weight)}</small>
            </span>
            <span className={`hold-num ${Number.isFinite(l.gain) ? (l.gain >= 0 ? 'good' : 'bad') : 'muted'}`}>
              {Number.isFinite(l.gain) ? `${l.gain >= 0 ? '+' : '−'}${fmt.money(Math.abs(l.gain))}` : '–'}
              <small>{Number.isFinite(l.gainPct) ? p1(l.gainPct, true) : 'no cost'}</small>
            </span>
          </li>
        ))}
      </ul>
      {ls.length > 12 && <button className="more-link" onClick={() => setAll(!all)}>{all ? 'Show the top 12' : `Show all ${ls.length}`}</button>}
      <p className="muted small">
        Values come from the holdings workbook. Shares priced there by Google Finance are as fresh as the sheet (up to about 20 minutes behind the market).
        {noCost
          ? ' Add a "Cost (NZD)" column (what you paid in total) to see gains and losses, and a "Units" column for the price per unit.'
          : ' Gain or loss is value minus what you paid ("Cost (NZD)" column), before tax and fees, and leaves out dividends you took as cash.'}
      </p>
    </section>
  );
}

export function ConcentrationFlags({ holdings, cfg, fmt }: { holdings: Holding[]; cfg: AppConfig; fmt: Fmt }) {
  const [x, setX] = useState<Assumptions>(() => loadLimits(cfg));
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(x));
    } catch {
      /* private mode: nothing saved */
    }
  }, [x]);
  const ex = useMemo(() => exposures(holdings, x, cfg), [holdings, x, cfg]);
  const over = flags(ex);
  const [kind, setKind] = useState<Kind>('company');
  const list = ex[kind].slice(0, 8);
  const max = Math.max(...list.map((e) => e.share), x[kind === 'company' ? 'limit_company' : 'limit_group'], 0.01);
  return (
    <section className="card" id="inv-flags">
      <h2>Too much in one place?</h2>
      <p className={over.length ? 'lead small' : 'muted small'}>
        {over.length ? <>{over.length === 1 ? 'One thing is' : `${over.length} things are`} over your limit.</> : <>Nothing is over your limits.</>}
      </p>
      {over.length > 0 && (
        <ul className="status-list">
          {over.map((e) => (
            <li key={`${e.kind}|${e.name}`} className="due">
              <i />
              <span>
                {flagTitle(e)}
                <small>{fmt.money(e.value)} of your investments{e.kind === 'company' && e.from.length > 1 ? `, across ${e.from.length} holdings` : ''}.</small>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="segmented" role="group" aria-label="Show the biggest">
        {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
          <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{KIND_LABEL[k]}</button>
        ))}
      </div>
      {list.length ? (
        <ul className="drift">
          {list.map((e) => (
            <li key={e.name} className={e.over ? 'off' : ''}>
              <div className="drift-head">
                <strong>{e.name}</strong>
                <span className="muted small"><span className={e.over ? 'bad' : ''}>{p1(e.share)}</span> · {fmt.money(e.value)}</span>
              </div>
              <div className="drift-bar" aria-hidden="true">
                <i style={{ width: `${(e.share / max) * 100}%` }} />
                <b style={{ left: `${(e.limit / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">{EMPTY[kind]}</p>
      )}
      <AssumptionControls defs={HOLDING_DEFS} values={x} onChange={(k, v) => setX((o) => sanitise(HOLDING_DEFS, { ...o, [k]: v }))} />
      <p className="muted small">
        Shares of all your investments. Companies count only shares you hold directly (lines with the same ticker added together); what funds hold is under Concentration.
        Sectors count holdings with a sector column. Currencies leave out your own currency and mixed funds. The line on each bar is your limit.
      </p>
    </section>
  );
}

/** What the name says beyond the short name and ticker, unless it's only the share count: "staff share scheme". */
function extra(name: string, short: string): string {
  if (name === short) return '';
  const rest = name.slice(short.length).replace(/^\s*\([^)]*\)/, '').replace(/^[\s–-]+/, '').trim();
  return /^[\d.,]+\s+(shares?|units?|ADRs?)$/i.test(rest) ? '' : rest;
}

const EMPTY: Record<Kind, string> = {
  company: 'No shares held directly. Write the ticker in brackets in the holding name, e.g. "Example Co (EXC)".',
  platform: 'No platforms found.',
  sector: 'No holdings have a sector. Add a column with "sector" in its header.',
  currency: 'No foreign currency exposure found in the currency column.',
};

export function flagTitle(e: Exposure): string {
  const what = e.kind === 'company' ? e.name : `${e.name} (${e.kind})`;
  return `${what} is ${p1(e.share)} of your investments (limit ${p1(e.limit)})`;
}
