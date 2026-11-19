/** Investments, part 2: index check, year by year, concentration, fund fit, currency and hedges. */
import { useMemo, useState } from 'react';
import { CompanyDetail } from './CompanyDetail';
import type { AppConfig } from '../config/appConfig';
import { toNumber } from '../data/types';
import type { Fmt } from '../format';
import type { GapRow, Holding, Series } from '../model/invest';
import { currencySplit, rebased, rollingGap } from '../model/invest';
import {
  calendarYears, distanceHistory, fundFit, hedgeCarry, hedgeScenarios, indexCheck, latestSnapshot, planTiles,
  rangeOf, readPlan, readPlanInputs, readTable, readTopCompanies, returnStats,
} from '../model/portfolio';
import { LineChart } from './LineChart';
import { Bar, COLOURS, Table, Tile, nice, p1, pts, tone } from './investUi';

type Grid = string[][];

export function IndexCheck({ grid, cfg }: { grid: Grid; cfg: AppConfig }) {
  const t = useMemo(() => readTable(grid), [grid]);
  const chk = indexCheck(t, cfg);
  if (!chk || !chk.rows.length) return null;
  const recent = [...chk.rows].reverse();
  const avg = (k: 'fundVsIndex' | 'indexVsMarket') => recent.reduce((s, r) => s + (Number.isFinite(r[k]) ? r[k] : 0), 0) / recent.length;
  return (
    <section className="card" id="inv-index">
      <h2>Is the fund keeping up with its index?</h2>
      <p className="muted small">
        Each quarter's 1-year return. On average the fund was {pts(avg('fundVsIndex'))} against its own index, and its index {pts(avg('indexVsMarket'))} against the market.
      </p>
      <Table
        head={['Quarter', chk.names[0], chk.names[1], chk.names[2], 'Fund vs index', 'Index vs market']}
        rows={recent.map((r) => ({
          key: r.date,
          cells: [nice(r.date), p1(r.fund), p1(r.index), p1(r.market), pts(r.fundVsIndex), pts(r.indexVsMarket)],
          tones: [undefined, undefined, undefined, undefined, tone(r.fundVsIndex), tone(r.indexVsMarket)],
        }))}
        first="minmax(100px,auto)"
      />
    </section>
  );
}

export function YearByYear({ series, cols, nameOf }: { series: Series; cols: string[]; nameOf: (k: string) => string }) {
  const years = calendarYears(series, cols);
  if (years.length < 2) return null;
  return (
    <>
      <h3>Year by year</h3>
      <Table
        head={['Year', ...cols.map(nameOf)]}
        rows={[...years].reverse().map((y) => ({
          key: String(y.year),
          cells: [`${y.year}${y.partial ? ' (part)' : ''}`, ...cols.map((c) => p1(y.values[c]))],
        }))}
        first="minmax(90px,auto)"
      />
    </>
  );
}

export function Concentration({ snapshots, topcos, fmt }: { snapshots?: Grid; topcos?: Grid; fmt: Fmt }) {
  const snapT = useMemo(() => readTable(snapshots), [snapshots]);
  const snap = latestSnapshot(snapT);
  const cos = useMemo(() => readTopCompanies(readTable(topcos)), [topcos]);
  const [open, setOpen] = useState<string | null>(null);
  const picked = cos.find((c) => c.name === open) ?? null;
  if (!snap && !cos.length) return null;
  const maxShare = Math.max(...cos.map((c) => c.share), 1e-9);
  const cards = snap?.measures.filter((m) => !/distance/i.test(m.label)) ?? [];
  return (
    <section className="card" id="inv-concentration">
      <h2>Concentration</h2>
      {snap && (
        <>
          <p className="muted small">Snapshot of {nice(snap.date)}{snap.was ? `, change since ${nice(snap.was)}` : ''}.</p>
          <div className="tiles">
            {cards.map((m) => (
              <Tile
                key={m.label}
                label={m.label}
                value={m.now}
                sub={m.change == null ? undefined : m.percent ? pts(m.change) : `${m.change >= 0 ? '+' : '−'}${fmt.money(Math.abs(m.change))}`}
              />
            ))}
          </div>
          {snap.note && <p className="muted small">{snap.note}</p>}
        </>
      )}
      {cos.length > 0 && (
        <>
          <h3>Your biggest company exposures</h3>
          <ul className="bars-list">
            {cos.map((c) => (
              <li key={c.name}>
                <button className="name link-button" aria-expanded={open === c.name} onClick={() => {
                  setOpen(open === c.name ? null : c.name);
                  if (open !== c.name) setTimeout(() => document.getElementById('company-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
                }}>{c.name}<small>{c.detail}</small></button>
                <Bar value={c.share} max={maxShare} />
                <span className="num">{p1(c.share)}<small className="muted"> {Number.isFinite(c.total) ? fmt.money(c.total) : ''}</small></span>
              </li>
            ))}
          </ul>
          <p className="muted small">Top {cos.length} together: {p1(cos.reduce((s, c) => s + c.share, 0))} of all investments, through funds and direct shares. Tap a company for what it does, its revenue and profit over the years, and its annual reports.</p>
          {picked && <CompanyDetail company={picked} fmt={fmt} onClose={() => setOpen(null)} />}
        </>
      )}
      {snapT.rows.length > 1 && (
        <details>
          <summary>Every snapshot</summary>
          <Table
            head={snapT.head.filter((h) => !/note/i.test(h))}
            rows={snapT.rows.map((r, i) => ({ key: String(i), cells: r.filter((_, j) => !/note/i.test(snapT.head[j])) }))}
            text={[]}
            first="minmax(100px,auto)"
          />
        </details>
      )}
    </section>
  );
}

export function GapHistory({ snapshots }: { snapshots?: Grid }) {
  const h = useMemo(() => distanceHistory(readTable(snapshots)), [snapshots]);
  if (h.dates.length < 2 || !h.lines.length) return null;
  return (
    <>
      <h3>Distance from the market over time</h3>
      <LineChart
        dates={h.dates}
        lines={h.lines.map((l, i) => ({ key: l.label, label: l.label, values: l.values, colour: COLOURS[i % COLOURS.length], dashed: /without/i.test(l.label), bold: i === 0 }))}
        fmtY={(n) => n.toFixed(1)}
        height={200}
        label="Distance from the world market at each snapshot, in % points"
      />
    </>
  );
}

const VERDICT = { strong: 'Strong help', some: 'Some help', little: 'Little effect', away: 'Moves you away' } as const;

export function FundFitTable({ rows, grid, cfg, fmt }: { rows: GapRow[]; grid: Grid; cfg: AppConfig; fmt: Fmt }) {
  const t = useMemo(() => readTable(grid), [grid]);
  const fits = useMemo(() => fundFit(rows, t, cfg), [rows, t, cfg]);
  const platforms = [...new Set(fits.map((f) => f.platform).filter(Boolean))];
  const [platform, setPlatform] = useState('');
  if (!fits.length) return null;
  const shown = fits.filter((f) => !platform || f.platform === platform);
  const amount = toNumber(cfg.settings.fund_fit_amount);
  return (
    <>
      <div className="card-head" style={{ marginTop: 12 }}>
        <h3>Where to put new money</h3>
        {platforms.length > 1 && (
          <label className="select">
            <select value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Platform">
              <option value="">All platforms</option>
              {platforms.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
        )}
      </div>
      <p className="muted small">What {fmt.money(Number.isFinite(amount) ? amount : 5000)} in each fund would do to your distance from the world market (sectors plus regions).</p>
      <Table
        head={['Fund', 'Fee', 'Closes', 'Verdict', 'Fills']}
        text={[3, 4]}
        rows={shown.map((f) => ({
          key: f.fund,
          cells: [<>{f.fund}<small>{f.platform}</small></>, p1(f.fee), `${f.closed >= 0 ? '+' : '−'}${Math.abs(f.closed).toFixed(2)} pts`, VERDICT[f.verdict], f.fills.join(', ') || '–'],
          tones: [undefined, undefined, f.closed >= 0.3 ? 'good' : f.closed <= -0.3 ? 'bad' : undefined],
        }))}
      />
    </>
  );
}

export function Currency({ series, holdings, choices, cfg, fmt, nameOf }: {
  series: Series; holdings: Holding[]; choices?: Grid; cfg: AppConfig; fmt: Fmt; nameOf: (k: string) => string;
}) {
  const s = cfg.settings;
  const un = s.hedge_unhedged ?? '', he = s.hedge_hedged ?? '';
  const both = !!(series.cols[un] && series.cols[he]);
  const cur = currencySplit(holdings, cfg);
  const carry = hedgeCarry(series, cfg);
  const fx = s.fx_column ? rangeOf(series, s.fx_column, /^(yes|y|true|1)$/i.test(s.fx_invert ?? '')) : null;
  const choiceT = useMemo(() => readTable(choices), [choices]);
  if (!both && cur.overseas <= 0 && !choiceT.rows.length) return null;
  const reb = both ? rebased(series, [un, he]) : null;
  const roll = both ? rollingGap(series, un, he) : [];
  const stats = both ? [un, he].map((k) => ({ k, ...returnStats(series, k) })) : [];
  const sc = carry ? hedgeScenarios(carry.global, cfg) : null;
  const fxLabel = s.fx_label || 'Exchange rate';
  return (
    <section className="card" id="inv-currency">
      <h2>Hedged or unhedged?</h2>
      <div className="tiles">
        {cur.overseas > 0 && <Tile label="Overseas shares hedged" value={p1(cur.hedged / cur.overseas)} sub={`${fmt.money(cur.hedged)} of ${fmt.money(cur.overseas)}`} />}
        {cur.unhedged > 0 && <Tile label="If your currency rose 10%" value={`−${fmt.money(cur.hitIfNzdUp10)}`} sub="on the unhedged part" />}
        {fx && <Tile label={fxLabel} value={fx.now.toFixed(4)} sub={`${Math.round(fx.position * 100)}% of the way up its range (${fx.low.toFixed(3)}–${fx.high.toFixed(3)})`} />}
        {carry && <Tile label="Hedging gains or costs" value={`${carry.direct >= 0 ? '+' : '−'}${Math.abs(carry.direct * 100).toFixed(1)}% a year`} sub={`about ${carry.global >= 0 ? '+' : '−'}${Math.abs(carry.global * 100).toFixed(1)}% for a global fund`} tone={carry.direct >= 0 ? 'good' : 'bad'} />}
      </div>
      {reb && reb.dates.length > 1 && (
        <>
          <h3>The same shares, hedged and unhedged</h3>
          <LineChart
            dates={reb.dates}
            lines={[
              { key: un, label: nameOf(un), values: reb.lines[un], colour: COLOURS[0], bold: true },
              { key: he, label: nameOf(he), values: reb.lines[he], colour: COLOURS[1], dashed: true },
            ]}
            fmtY={(n) => n.toFixed(0)}
            zero={100}
            label="Growth of 100, hedged and unhedged"
          />
          {roll.length > 1 && (
            <>
              <h3>Unhedged minus hedged, last 12 months</h3>
              <LineChart dates={roll.map((r) => r.date)} lines={[{ key: 'gap', label: 'Unhedged ahead (+) or behind (−)', values: roll.map((r) => r.gap * 100), colour: 'var(--accent)', bold: true }]} fmtY={(n) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`} zero={0} height={180} label="Rolling 12-month difference in percentage points" />
            </>
          )}
          <h3>How bumpy the ride was</h3>
          <Table
            head={['', 'A year', 'Total', 'Bumpiness', 'Worst month', 'Biggest fall', 'Best 12m', 'Worst 12m']}
            rows={stats.map((r) => ({ key: r.k, cells: [nameOf(r.k), p1(r.yearly), p1(r.total), p1(r.bumpiness), p1(r.worstMonth), p1(r.biggestFall), p1(r.best12), p1(r.worst12)] }))}
          />
          <p className="muted small">Bumpiness is the usual size of yearly swings (monthly ups and downs scaled to a year).</p>
        </>
      )}
      {sc && (
        <>
          <h3>{fmt.money(sc.amount)} for {sc.years} years at {p1(sc.growth)} a year</h3>
          <Table
            head={['If your currency…', 'Hedged', 'Unhedged', 'Half and half']}
            rows={sc.rows.map((r) => {
              const best = Math.max(r.hedged, r.unhedged);
              return {
                key: String(r.move),
                cells: [r.move === 0 ? 'stays the same' : `${r.move > 0 ? 'rises' : 'falls'} ${Math.abs(r.move * 100)}%`, fmt.money(r.hedged), fmt.money(r.unhedged), fmt.money(r.half)],
                tones: [undefined, r.hedged === best ? 'good' : undefined, r.unhedged === best ? 'good' : undefined],
              };
            })}
          />
          <p className="muted small">Hedged earns the market plus the hedging gain or cost above; unhedged moves with your currency. Over long periods currency moves tend to even out.</p>
        </>
      )}
      {choiceT.rows.length > 0 && (
        <details>
          <summary>Where you can choose</summary>
          <Table head={choiceT.head} rows={choiceT.rows.map((r, i) => ({ key: String(i), cells: r }))} text={choiceT.head.map((_, i) => i).filter((i) => !/fee/i.test(choiceT.head[i]))} />
        </details>
      )}
    </section>
  );
}

export function HedgesPlan({ inputs, plan, cfg, fmt }: { inputs?: Grid; plan?: Grid; cfg: AppConfig; fmt: Fmt }) {
  const ins = useMemo(() => readPlanInputs(readTable(inputs)), [inputs]);
  const groups = useMemo(() => readPlan(readTable(plan)), [plan]);
  if (!ins.length && !groups.length) return null;
  const tiles = planTiles(ins, cfg);
  const show = (value: string, kind: '%' | '$' | '') => {
    const n = toNumber(value);
    if (!Number.isFinite(n) || value.includes('%') || value.includes('$')) return value;
    return kind === '%' ? p1(n) : kind === '$' ? fmt.money(n) : value;
  };
  return (
    <section className="card" id="inv-hedges">
      <h2>Your hedges</h2>
      {tiles.length > 0 && <div className="tiles">{tiles.map((t) => <Tile key={t.label} label={t.label} value={show(t.value, t.kind)} />)}</div>}
      {groups.map((g) => (
        <div key={g.risk} className="plan-group">
          <h3>{g.risk}</h3>
          {g.kinds.map((k) => (
            <div key={k.kind} className={`plan-kind ${/protect/i.test(k.kind) ? 'protect' : /expos/i.test(k.kind) ? 'exposed' : ''}`}>
              <h4>{k.kind}</h4>
              <ul>{k.texts.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </div>
          ))}
        </div>
      ))}
      {ins.length > 0 && (
        <details>
          <summary>Key inputs</summary>
          <Table head={['Input', 'Value', 'Source']} text={[2]} rows={ins.map((i) => ({ key: i.key, cells: [i.label, i.value, i.source] }))} />
        </details>
      )}
    </section>
  );
}
