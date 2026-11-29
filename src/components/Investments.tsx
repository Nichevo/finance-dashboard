import { useMemo, useState } from 'react';
import { DriftCard } from './DriftCard';
import { drift } from '../model/drift';
import type { SheetData } from '../data/load';
import type { Fmt } from '../format';
import type { GapRow, Holding } from '../model/invest';
import {
  annualised, currencySplit, distance, gapSteps, gapsView, groupBy, joinSeries, last12, readGaps, readHoldings,
  readReturns, readSeries, readSubjects, rebased, rollingGap, subjectStats,
} from '../model/invest';
import { LineChart } from './LineChart';
import { COLOURS, Diverging, Tile, nice, p1, pts } from './investUi';
import { Companies } from './Companies';
import { Markets } from './Markets';
import { Platforms } from './Platforms';
import { Concentration, Currency, FundFitTable, GapHistory, HedgesPlan, IndexCheck, YearByYear } from './InvestmentsMore';
import { formulaKeys } from '../model/formula';
import type { Ledger } from '../data/ledger';
import { readReference } from '../model/reference';
import { investReturns } from '../model/returns';
import { MyReturns } from './MyReturns';
import { ConcentrationFlags, HoldingsTiles, LiveHoldings } from './HoldingsView';

type Datasets = Record<string, string[][] | undefined>;
type View = 'returns' | 'holdings' | 'risk' | 'companies' | 'currency' | 'platforms';
const VIEWS: { id: View; label: string }[] = [
  { id: 'returns', label: 'Returns' }, { id: 'holdings', label: 'Holdings' }, { id: 'risk', label: 'Risk' }, { id: 'companies', label: 'Companies' }, { id: 'currency', label: 'Currency' }, { id: 'platforms', label: 'Platforms' },
];
const VIEW_KEY = 'fd.invest.view';
const JUMPS: { id: string; view: View; label: string; show: (ds: Datasets, cfg: SheetData['config']) => boolean }[] = [
  { id: 'inv-yours', view: 'returns', label: 'Your returns', show: () => true },
  { id: 'inv-compare', view: 'returns', label: 'Compare', show: (ds) => !!ds.subjects },
  { id: 'inv-index', view: 'returns', label: 'Index check', show: (ds, cfg) => !!ds.fundupdates && !!cfg.settings.idx_check_columns },
  { id: 'inv-steps', view: 'returns', label: 'The gap', show: (_, cfg) => cfg.gapSteps.length > 0 },
  { id: 'inv-returns', view: 'returns', label: '12 months', show: (ds) => !!ds.returns12m },
  { id: 'inv-live', view: 'holdings', label: 'Each holding', show: (ds) => !!ds.holdings },
  { id: 'inv-holdings', view: 'holdings', label: 'By platform', show: (ds) => !!ds.holdings },
  { id: 'inv-mix', view: 'holdings', label: 'Target mix', show: (ds, cfg) => !!ds.holdings && !!cfg.settings.target_mix },
  { id: 'inv-flags', view: 'risk', label: 'Flags', show: (ds) => !!ds.holdings },
  { id: 'inv-concentration', view: 'risk', label: 'Concentration', show: (ds) => !!(ds.snapshots || ds.topcos) },
  { id: 'inv-markets', view: 'companies', label: 'Markets', show: (_, cfg) => !/^(none|off|no)$/i.test((cfg.settings.market_indexes ?? '').trim()) },
  { id: 'inv-companies', view: 'companies', label: 'Companies', show: (ds, cfg) => !!(ds.topcos || ds.watchlist || cfg.settings.company_platforms) },
  { id: 'inv-coming', view: 'companies', label: 'Coming up', show: (ds, cfg) => !!(ds.topcos || ds.watchlist || cfg.settings.company_platforms) },
  { id: 'inv-gaps', view: 'risk', label: 'World gaps', show: (ds) => !!ds.gaps },
  { id: 'inv-currency', view: 'currency', label: 'Currency', show: (ds, cfg) => !!(ds.holdings || cfg.settings.hedge_unhedged) },
  { id: 'inv-hedges', view: 'currency', label: 'Your hedges', show: (ds) => !!(ds.hedgeinputs || ds.hedgeplan) },
  { id: 'plat-yours', view: 'platforms', label: 'Yours', show: (ds) => !!ds.holdings },
  { id: 'plat-compare', view: 'platforms', label: 'Compare', show: () => true },
  { id: 'plat-chart', view: 'platforms', label: 'Trade-off', show: () => true },
  { id: 'plat-ladder', view: 'platforms', label: 'By balance', show: () => true },
  { id: 'plat-fees', view: 'platforms', label: 'Fees', show: () => true },
];

export function Investments({ data, ledger, fmt }: { data: SheetData; ledger: Ledger; fmt: Fmt }) {
  const cfg = data.config;
  const ds = data.datasets ?? {};
  const ref = useMemo(() => readReference(ds.reference), [ds.reference]);
  const mine = useMemo(() => investReturns(ledger, ref), [ledger, ref]);
  const planReturn = Number.isFinite(ref.num('plan_return')) ? ref.num('plan_return') : 0.06;
  const series = useMemo(() => joinSeries(readSeries(ds.series), readSeries(ds.funds)), [ds.series, ds.funds]);
  const subjects = useMemo(() => readSubjects(ds.subjects, series), [ds.subjects, series]);
  const benches = cfg.benchmarks.filter((b) => b.group !== 'yardstick' && series.cols[b.key]);
  const nameOf = (k: string) => cfg.benchmarks.find((b) => b.key === k)?.label ?? subjects.find((s) => s.id === k)?.label ?? k;
  const holdings = useMemo(() => readHoldings(ds.holdings), [ds.holdings]);
  const steps = useMemo(() => gapSteps(cfg, series), [cfg, series]);
  const [view, setView] = useState<View>(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      return VIEWS.some((x) => x.id === v) ? (v as View) : 'returns';
    } catch {
      return 'returns';
    }
  });
  const pick = (v: View) => {
    setView(v);
    window.scrollTo(0, 0);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* private mode */
    }
  };

  if (!cfg.datasets.length && !mine) {
    return (
      <div className="screen">
        <h1>Investments</h1>
        <section className="card">
          <p className="muted">No investment data is set up yet. Add "dataset" rows to the settings tab (see the setup notes), pointing at your holdings workbook.</p>
        </section>
      </div>
    );
  }
  const start = series.dates[0];
  const total = holdings.reduce((s, h) => s + h.value, 0);
  const cur = currencySplit(holdings, cfg);
  const mix = drift(holdings, cfg);
  const missing = data.missing.filter((m) => cfg.datasets.some((d) => d.key === m.key));

  return (
    <div className="screen">
      <h1>Investments</h1>
      {missing.length > 0 && <p className="warn small">Couldn't read: {missing.map((m) => `${m.key} (${m.reason})`).join('; ')}.</p>}
      <div className="segmented view-switch" role="tablist" aria-label="Investments">
        {VIEWS.map((v) => (
          <button key={v.id} role="tab" aria-selected={view === v.id} aria-pressed={view === v.id} onClick={() => pick(v.id)}>{v.label}</button>
        ))}
      </div>

      {view === 'returns' && (
        <>
          {steps && start && (
            <p className="lead">
              {nameOf(steps.to.key)} grew <strong>{p1(steps.to.value)}</strong> a year since {nice(start)}, against {p1(steps.from.value)} for {nameOf(steps.from.key).toLowerCase()}.
              {' '}The biggest part of the gap: {(() => {
                const big = [...steps.steps].sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0];
                return <>{big.label.toLowerCase()} ({pts(big.value)} a year)</>;
              })()}.
            </p>
          )}
          <div className="tiles">
            {holdings.length > 0 && <Tile label="Total investments" value={fmt.money(total)} sub={`${holdings.length} holdings`} />}
            {steps && <Tile label={nameOf(steps.to.key)} value={`${p1(steps.to.value)} a year`} sub={`since ${nice(start)}`} />}
            {benches[0] && <Tile label={nameOf(benches[0].key)} value={`${p1(annualised(series, benches[0].key))} a year`} sub={`last 12 months ${p1(last12(series, benches[0].key))}`} />}
          </div>
          <Jumps ds={ds} cfg={cfg} mine={!!mine} view={view} />
          {mine && <MyReturns r={mine} planReturn={planReturn} fmt={fmt} />}
          {subjects.length > 0 && <Compare series={series} subjects={subjects} benches={benches.map((b) => b.key)} nameOf={nameOf} />}
          {ds.fundupdates && <IndexCheck grid={ds.fundupdates} cfg={cfg} />}
          {steps && <Steps steps={steps} nameOf={nameOf} series={series} cfg={cfg} />}
          {ds.returns12m && <Returns grid={ds.returns12m} fmt={fmt} />}
        </>
      )}

      {view === 'holdings' && (
        <>
          {holdings.length > 0 ? <HoldingsTiles holdings={holdings} fmt={fmt} /> : <p className="muted">No holdings dataset is set up yet.</p>}
          <Jumps ds={ds} cfg={cfg} mine={!!mine} view={view} />
          {holdings.length > 0 && <LiveHoldings holdings={holdings} fmt={fmt} />}
          {holdings.length > 0 && <HoldingsCard holdings={holdings} total={total} cur={cur} fmt={fmt} />}
          {mix && <div id="inv-mix"><DriftCard d={mix} fmt={fmt} /></div>}
        </>
      )}

      {view === 'risk' && (
        <>
          <Jumps ds={ds} cfg={cfg} mine={!!mine} view={view} />
          {holdings.length > 0 && <ConcentrationFlags holdings={holdings} cfg={cfg} fmt={fmt} />}
          <Concentration snapshots={ds.snapshots} topcos={ds.topcos} fmt={fmt} />
          {ds.gaps && <WorldGaps grid={ds.gaps} data={data} fmt={fmt} />}
        </>
      )}

      {view === 'companies' && (
        <>
          <Jumps ds={ds} cfg={cfg} mine={!!mine} view={view} />
          <Markets cfg={cfg} holdings={holdings} fmt={fmt} notes={ds.companynotes} />
          <Companies topcos={ds.topcos} watchlist={ds.watchlist} notes={ds.companynotes} figures={ds.companyfigures} holdings={holdings} cfg={cfg} fmt={fmt} />
        </>
      )}

      {view === 'currency' && (
        <>
          {cur.overseas > 0 && (
            <div className="tiles">
              <Tile label="Overseas shares hedged" value={p1(cur.hedged / cur.overseas)} sub={`${fmt.money(cur.hedged)} of ${fmt.money(cur.overseas)}`} />
            </div>
          )}
          <Jumps ds={ds} cfg={cfg} mine={!!mine} view={view} />
          <Currency series={series} holdings={holdings} choices={ds.hedgechoices} cfg={cfg} fmt={fmt} nameOf={nameOf} />
          <HedgesPlan inputs={ds.hedgeinputs} plan={ds.hedgeplan} cfg={cfg} fmt={fmt} />
        </>
      )}
      {view === 'platforms' && (
        <>
          <Jumps ds={ds} cfg={cfg} mine={!!mine} view={view} />
          <Platforms grid={ds.platformfees} holdings={holdings} cfg={cfg} fmt={fmt} />
        </>
      )}
      <p className="muted small">All figures come from your holdings workbook and are before tax. Growth lines show how today's mix would have done, not money-weighted returns.</p>
    </div>
  );
}


function Jumps({ ds, cfg, mine, view }: { ds: Datasets; cfg: SheetData['config']; mine: boolean; view: View }) {
  const list = JUMPS.filter((j) => j.view === view && (j.id === 'inv-yours' ? mine : j.show(ds, cfg)));
  if (list.length < 2) return null;
  return (
    <nav className="jump" aria-label="Sections">
      {list.map((j) => (
        <button key={j.id} onClick={() => document.getElementById(j.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{j.label}</button>
      ))}
    </nav>
  );
}

function Compare({ series, subjects, benches, nameOf }: {
  series: ReturnType<typeof joinSeries>; subjects: ReturnType<typeof readSubjects>; benches: string[]; nameOf: (k: string) => string;
}) {
  const [pick, setPick] = useState(subjects[0].id);
  const [bench, setBench] = useState(benches[0] ?? '');
  const sub = subjects.find((s) => s.id === pick) ?? subjects[0];
  const reb = rebased(series, [sub.id, ...benches]);
  const lines = [sub.id, ...benches].map((k, i) => ({ key: k, label: nameOf(k), values: reb.lines[k] ?? [], colour: COLOURS[i % COLOURS.length], bold: i === 0, dashed: i > 0 }));
  const roll = bench ? rollingGap(series, sub.id, bench) : [];
  const stats = subjectStats(series, subjects, benches);
  const groups = [...new Set(subjects.map((s) => s.group))];
  return (
    <section className="card" id="inv-compare">
      <h2>How your funds compare with the market</h2>
      <div className="controls-row">
        <label className="select">
          <span>Fund or total</span>
          <select value={sub.id} onChange={(e) => setPick(e.target.value)}>
            {groups.map((g) => (
              <optgroup key={g} label={g || 'Other'}>
                {subjects.filter((s) => s.group === g).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
      </div>
      {sub.method && <p className="muted small">{sub.method}</p>}
      <h3>Growth of $100</h3>
      <LineChart dates={reb.dates} lines={lines} fmtY={(n) => n.toFixed(0)} zero={100} label={`Growth of 100 for ${sub.label} and the market`} />
      {benches.length > 0 && (
        <>
          <div className="card-head" style={{ marginTop: 12 }}>
            <h3>Last 12 months, against</h3>
            <label className="select">
              <select value={bench} onChange={(e) => setBench(e.target.value)} aria-label="Benchmark">
                {benches.map((b) => <option key={b} value={b}>{nameOf(b)}</option>)}
              </select>
            </label>
          </div>
          {roll.length > 1
            ? <LineChart dates={roll.map((r) => r.date)} lines={[{ key: 'gap', label: 'Ahead (+) or behind (−)', values: roll.map((r) => r.gap * 100), colour: 'var(--accent)', bold: true }]} fmtY={(n) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`} zero={0} height={180} label="Rolling 12-month gap in percentage points" />
            : <p className="muted small">Needs more than 12 months of history.</p>}
        </>
      )}
      <h3>Every option against the market</h3>
      <div className="hscroll">
        <div className="ytable" style={{ gridTemplateColumns: `minmax(160px,1fr) auto auto ${benches.map(() => 'auto').join(' ')}` }} role="table">
          <div className="mrow mhead" role="row">
            <span role="columnheader">Fund or total</span>
            <span role="columnheader" className="num">A year</span>
            <span role="columnheader" className="num">Last 12m</span>
            {benches.map((b) => <span key={b} role="columnheader" className="num">vs {nameOf(b)}</span>)}
          </div>
          {[...stats].sort((a, b) => (b.yearly ?? -9) - (a.yearly ?? -9)).map((s) => (
            <div key={s.id} className={`mrow${s.id === sub.id ? ' bold' : ''}`} role="row">
              <span role="cell" className="mname">{s.label}<small>{s.group}</small></span>
              <span role="cell" className="num">{p1(s.yearly)}</span>
              <span role="cell" className="num">{p1(s.last12)}</span>
              {benches.map((b) => {
                const g = s.gaps[b];
                return <span key={b} role="cell" className={`num ${g == null ? '' : g >= 0 ? 'good' : 'bad'}`}>{pts(g)}</span>;
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="muted small">"A year" is the yearly growth since the first month both have prices; the "vs" columns are the difference in % points a year.</p>
    </section>
  );
}

function Steps({ steps, nameOf, series, cfg }: {
  steps: NonNullable<ReturnType<typeof gapSteps>>; nameOf: (k: string) => string; series: ReturnType<typeof joinSeries>; cfg: SheetData['config'];
}) {
  const max = Math.max(...steps.steps.map((s) => Math.abs(s.value)), 1e-9);
  const cols = [...new Set([steps.from.key, ...cfg.gapSteps.flatMap((g) => formulaKeys(g.formula)), steps.to.key])].filter((k) => series.cols[k]);
  return (
    <section className="card" id="inv-steps">
      <h2>Where the gap comes from</h2>
      <p className="muted small">From {nameOf(steps.from.key).toLowerCase()} to {nameOf(steps.to.key).toLowerCase()}, in % points a year.</p>
      <ul className="bars-list">
        <li><span className="name"><strong>{nameOf(steps.from.key)}</strong></span><span /><span className="num"><strong>{p1(steps.from.value)}</strong></span></li>
        {steps.steps.map((s) => (
          <li key={s.label}>
            <span className="name">{s.label}</span>
            <Diverging value={s.value} max={max} />
            <span className={`num ${s.value >= 0 ? 'good' : 'bad'}`}>{pts(s.value)}</span>
          </li>
        ))}
        <li><span className="name"><strong>{nameOf(steps.to.key)}</strong></span><span /><span className="num"><strong>{p1(steps.to.value)}</strong></span></li>
      </ul>
      <YearByYear series={series} cols={cols} nameOf={nameOf} />
    </section>
  );
}


function Returns({ grid, fmt }: { grid: string[][]; fmt: Fmt }) {
  const { rows, note } = readReturns(grid);
  if (!rows.length) return null;
  const bench = rows.find((r) => Number.isFinite(r.bench))?.bench;
  const max = Math.max(...rows.map((r) => Math.abs(r.gap)), 1e-9);
  const effect = rows.reduce((s, r) => s + (Number.isFinite(r.effect) ? r.effect : 0), 0);
  return (
    <section className="card" id="inv-returns">
      <h2>Your holdings over the last 12 months</h2>
      <p className="muted small">
        Against {bench != null ? p1(bench) : 'the benchmark'} for global shares{note ? ` (${note.replace(/^global shares benchmark:\s*/i, '')})` : ''}.
        {Number.isFinite(effect) && <> All together, about <strong className={effect >= 0 ? 'good' : 'bad'}>{fmt.money(effect)}</strong> against global shares.</>}
      </p>
      <ul className="bars-list">
        {rows.map((r) => (
          <li key={r.holding + r.platform}>
            <span className="name">{r.holding}<small>{r.platform} · {p1(r.ret)}{Number.isFinite(r.effect) ? ` · ${fmt.money(r.effect)}` : ''}</small></span>
            <Diverging value={r.gap} max={max} />
            <span className={`num ${r.gap >= 0 ? 'good' : 'bad'}`}>{pts(r.gap)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HoldingsCard({ holdings, total, cur, fmt }: { holdings: Holding[]; total: number; cur: ReturnType<typeof currencySplit>; fmt: Fmt }) {
  const [by, setBy] = useState<'platform' | 'class'>('platform');
  const groups = groupBy(holdings, (h) => (by === 'platform' ? h.platform : h.assetClass));
  const max = Math.max(...groups.map((g) => g.value), 1);
  const dates = [...new Set(holdings.map((h) => h.date).filter(Boolean))];
  return (
    <section className="card" id="inv-holdings">
      <div className="card-head">
        <h2>What you hold</h2>
        <div className="segmented" role="group" aria-label="Group holdings by">
          <button aria-pressed={by === 'platform'} onClick={() => setBy('platform')}>Platform</button>
          <button aria-pressed={by === 'class'} onClick={() => setBy('class')}>Asset class</button>
        </div>
      </div>
      <ul className="bars-list">
        {groups.map((g) => (
          <li key={g.name}>
            <span className="name">{g.name}<small>{p1(g.value / total)}</small></span>
            <span className="bar-track"><span className="bar-fill" style={{ left: 0, width: `${(g.value / max) * 100}%`, background: 'var(--accent)' }} /></span>
            <span className="num">{fmt.money(g.value)}</span>
          </li>
        ))}
      </ul>
      {cur.overseas > 0 && (
        <p className="muted small">
          Overseas shares: {fmt.money(cur.unhedged)} unhedged and {fmt.money(cur.hedged)} hedged to your currency.
          If your currency rose 10%, the unhedged part would lose about {fmt.money(cur.hitIfNzdUp10)}.
        </p>
      )}
      {dates.length > 0 && <p className="muted small">Values as at {dates.slice(0, 4).join(', ')}{dates.length > 4 ? ' and others' : ''}.</p>}
    </section>
  );
}

function WorldGaps({ grid, data, fmt }: { grid: string[][]; data: SheetData; fmt: Fmt }) {
  const gaps = useMemo(() => readGaps(grid, data.config), [grid, data.config]);
  const [include, setInclude] = useState(true);
  if (!gaps.rows.length) return null;
  const rows = gapsView(gaps, include);
  const kinds = [...new Set(rows.map((r) => r.kind))];
  return (
    <section className="card" id="inv-gaps">
      <h2>Where you're light compared with the world market</h2>
      {gaps.adjustment && gaps.adjustment.categories.length > 0 && (
        <label className="check">
          <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} />
          Include {gaps.adjustment.label}
        </label>
      )}
      {kinds.map((k) => <GapList key={k} kind={k} rows={rows.filter((r) => r.kind === k)} dist={distance(rows, k)} />)}
      {gaps.note && <p className="muted small">{gaps.note}</p>}
      <GapHistory snapshots={data.datasets?.snapshots} />
      {data.datasets?.fundmixes && <FundFitTable rows={rows} grid={data.datasets.fundmixes} cfg={data.config} fmt={fmt} />}
    </section>
  );
}

function GapList({ kind, rows, dist }: { kind: string; rows: GapRow[]; dist: number }) {
  const sorted = [...rows].sort((a, b) => b.gap - a.gap);
  const max = Math.max(...rows.map((r) => Math.abs(r.gap)), 1e-9);
  return (
    <>
      <h3>{kind === 'Sector' ? 'Sectors' : kind === 'Region' ? 'Regions' : kind} <span className="muted small">distance from the market {dist.toFixed(1)} pts</span></h3>
      <ul className="bars-list">
        {sorted.map((r) => (
          <li key={r.category}>
            <span className="name">{r.category}<small>you {p1(r.yours)} · market {p1(r.market)}</small></span>
            <Diverging value={r.gap} max={max} />
            <span className="num">{pts(r.gap)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
