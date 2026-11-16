import { useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES } from '../data/ledger';
import type { Fmt } from '../format';
import type { ModelCompare, SpendVsIncome, TargetLine, Targets } from '../model/budget';
import { modelCompare, spendVsIncome, targetDetail, targetDefs, targets } from '../model/budget';
import type { Txn } from '../model/merchants';
import { merchantTrends } from '../model/spending';
import { readPlan } from '../model/future';
import { Table, Tile } from './investUi';
import { LineChart } from './LineChart';

const JUMPS = [['bud-targets', 'Targets'], ['bud-model', 'Plan model'], ['bud-income', 'Investment income']] as const;

/** A thin bar for a table cell. */
function Mini({ value, max, colour = 'var(--accent)' }: { value: number; max: number; colour?: string }) {
  return (
    <span className="bar-track mini" aria-hidden="true">
      <span className="bar-fill" style={{ left: 0, width: `${Math.max(0, Math.min(100, (value / max) * 100))}%`, background: colour }} />
    </span>
  );
}

/** Spending against budget: this year's targets, the plan's spending model, and what the investments could pay. */
export function Budget({ ledger, txns, fmt }: { ledger: Ledger; txns: Txn[]; fmt: Fmt }) {
  const data = ledger.data;
  const cfg = data.config;
  const year = ledger.lastActual?.year ?? new Date().getFullYear();
  const t = useMemo(() => targets(ledger, year), [ledger, year]);
  const plan = useMemo(() => readPlan(data.datasets?.plan, cfg), [data.datasets?.plan, cfg]);
  const model = useMemo(() => modelCompare(ledger, plan), [ledger, plan]);
  const income = useMemo(() => spendVsIncome(data.datasets?.spend_track, data.datasets?.spend_grid, cfg, ledger.lastActual), [data.datasets, cfg, ledger.lastActual]);

  return (
    <>
      <nav className="jump" aria-label="Sections">
        {JUMPS.map(([id, label]) => (
          <button key={id} onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{label}</button>
        ))}
      </nav>
      {t && t.lines.length
        ? <TargetsCard t={t} ledger={ledger} txns={txns} fmt={fmt} />
        : <Missing id="bud-targets" title={`${year} against your targets`} text={`No goal row for ${year} was found. Put yearly goals under the "${cfg.settings.goals_marker}" row of the plan tab, one row per year.`} />}
      {model
        ? <ModelCard m={model} fmt={fmt} />
        : <Missing id="bud-model" title="Spending against the plan's model" text={'Add model= (the spending model\'s total column) to the plan_columns setting to compare it with what you spend.'} />}
      {income
        ? <IncomeCard s={income} fmt={fmt} />
        : <Missing id="bud-income" title="Spending against investment income" text={'Add a "spend_track" dataset row (one row per month with spending and what the investments could pay) to see this.'} />}
    </>
  );
}

function Missing({ id, title, text }: { id: string; title: string; text: string }) {
  return (
    <section className="card" id={id}>
      <h2>{title}</h2>
      <p className="muted">{text}</p>
    </section>
  );
}

const signed = (fmt: Fmt, n: number) => `${n > 0 ? '+' : ''}${fmt.short(n)}`;

interface Crumb { formula: string; label: string; goal: number | null }

function TargetsCard({ t, ledger, txns, fmt }: { t: Targets; ledger: Ledger; txns: Txn[]; fmt: Fmt }) {
  const [path, setPath] = useState<Crumb[]>([]);
  const off = t.lines.filter((l) => l.off && l.bad).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  const through = t.months ? `${MONTH_NAMES[t.months - 1]}` : null;
  const defs = targetDefs(ledger.data.config);
  const open = (l: TargetLine) => setPath([{ formula: defs.find((d) => d.key === l.key)?.formula ?? l.key, label: l.label, goal: l.target }]);
  const at = path[path.length - 1];
  return (
    <section className="card" id="bud-targets">
      <h2>{t.year} against your targets</h2>
      <nav className="crumbs" aria-label="Drill-down">
        <button className="link-btn" disabled={!at} onClick={() => setPath([])}>All targets</button>
        {path.map((c, i) => (
          <span key={i}> › <button className="link-btn" disabled={i === path.length - 1} onClick={() => setPath(path.slice(0, i + 1))}>{c.label}</button></span>
        ))}
      </nav>
      {at ? (
        <TargetDetailView
          key={path.length}
          crumb={at}
          year={t.year}
          monthsIn={t.months}
          ledger={ledger}
          txns={txns}
          fmt={fmt}
          onOpen={(c) => setPath([...path, c])}
        />
      ) : (
        <>
          <p className="lead">
            {off.length
              ? <>Furthest off for the year: {off.slice(0, 3).map((l, i) => <span key={l.key}>{i ? ', ' : ''}<strong className="bad">{l.label} {signed(fmt, l.diff)}</strong></span>)}.</>
              : <>Everything is on track for the year, within 15% or $500 of its target.</>}
          </p>
          <Table
            head={['', 'Target', through ? `To ${through.slice(0, 3)}` : 'So far', 'Pace', 'Year outlook', 'vs target']}
            rows={t.lines.map((l) => ({
              key: l.key,
              bold: l.off,
              cells: [<button key="b" className="link-btn" onClick={() => open(l)}>{l.label}</button>, fmt.money(l.target), fmt.money(l.actual), fmt.money(l.pace), fmt.money(l.outlook), signed(fmt, l.diff)],
              tones: [undefined, undefined, undefined, undefined, undefined, l.off ? (l.bad ? 'bad' : 'good') : undefined],
            }))}
          />
          <p className="muted small">
            Tap a line to see its columns, month by month, and down to merchants.
            {' '}Pace is the target spread evenly over the {t.months} month{t.months === 1 ? '' : 's'} that are in. The outlook is the year row: actual months plus the forecast.
            Lines more than 15% and $500 off are in bold; red means over on spending or under on income and saving.
          </p>
        </>
      )}
    </section>
  );
}

const MON = (m: number) => MONTH_NAMES[m - 1].slice(0, 3);

/** One line or column: running total against the goal, its columns, months and merchants. */
function TargetDetailView({ crumb, year, monthsIn, ledger, txns, fmt, onOpen }: {
  crumb: Crumb;
  year: number;
  monthsIn: number;
  ledger: Ledger;
  txns: Txn[];
  fmt: Fmt;
  onOpen: (c: Crumb) => void;
}) {
  const d = useMemo(() => targetDetail(ledger, year, crumb.formula), [ledger, year, crumb.formula]);
  const outlook = d.months.reduce((s, m) => s + m.value, 0);
  const soFar = d.months.filter((m) => m.actual).reduce((s, m) => s + m.value, 0);
  const goal = crumb.goal;
  // Merchants for a single sheet column with bank categories linked.
  const column = /^[A-Za-z_][\w.:]*$/.test(crumb.formula) ? crumb.formula : '';
  const merchants = useMemo(() => {
    if (!column || !ledger.data.config.bankCategories.some((b) => b.column === column)) return [];
    const upTo = monthsIn || 12;
    return merchantTrends(txns.filter((x) => (x.year === year || x.year === year - 1) && x.month <= upTo), column);
  }, [column, ledger, txns, year, monthsIn]);

  let run = 0;
  const cum = d.months.map((m) => (run += m.value));
  const lastActualIdx = d.months.reduce((i, m, k) => (m.actual ? k : i), -1);
  const dates = d.months.map((m) => `${year}-${String(m.month).padStart(2, '0')}`);
  const lines = [
    { key: 'act', label: 'Actual', values: cum.map((v, i) => (i <= lastActualIdx ? v : NaN)), colour: 'var(--accent)', bold: true },
    ...(lastActualIdx < d.months.length - 1 ? [{ key: 'fc', label: 'Forecast', values: cum.map((v, i) => (i >= Math.max(0, lastActualIdx) ? v : NaN)), colour: 'var(--accent)', dashed: true }] : []),
    ...(goal != null ? [{ key: 'goal', label: 'Goal pace', values: d.months.map((m) => (goal * m.month) / 12), colour: 'var(--muted)', dashed: true }] : []),
    { key: 'ly', label: `${year - 1} pace`, values: d.months.map((m) => (d.lastYear * m.month) / 12), colour: 'var(--want)', dashed: true },
  ];
  const diff = goal != null ? outlook - goal : null;
  const yy = (y: number) => `'${String(y).slice(2)}`;

  return (
    <>
      <p className="lead">
        {crumb.label}: <strong>{fmt.money(outlook)}</strong> for {year}
        {goal != null ? <> against a goal of {fmt.money(goal)} (<span className={diff! > 0 ? 'bad' : 'good'}>{signed(fmt, diff!)}</span>)</> : <>; no goal of its own</>}
        {monthsIn > 0 && monthsIn < 12 && <>, with {fmt.money(soFar)} spent to {MON(monthsIn)}</>}. In {year - 1} it was {fmt.money(d.lastYear)}.
      </p>
      {d.months.length > 0 && (
        <LineChart dates={dates} lines={lines} fmtY={fmt.short} height={200} xEvery={2} xTick={(x) => MON(Number(x.slice(5)))} xFormat={(x) => `${MON(Number(x.slice(5)))} ${x.slice(0, 4)}`} label={`Running total for ${crumb.label} through ${year}`} />
      )}

      {d.parts.length > 0 && (
        <>
          <h3>Columns</h3>
          <Table
            head={['', 'Goal', monthsIn && monthsIn < 12 ? `To ${MON(monthsIn)}` : 'So far', 'Outlook', 'vs goal', String(year - 1)]}
            rows={[...d.parts].sort((a, b) => Math.abs(b.outlook) - Math.abs(a.outlook)).map((p, i) => {
              const off = p.goal != null ? p.outlook - p.goal : null;
              return {
                key: p.key || `rest-${i}`,
                cells: [
                  p.key ? <button key="b" className="link-btn" onClick={() => onOpen({ formula: p.key, label: p.label, goal: p.goal })}>{p.label}</button> : <span key="r" className="muted">{p.label}</span>,
                  p.goal != null ? fmt.money(p.goal) : '–',
                  fmt.money(p.actual),
                  fmt.money(p.outlook),
                  off != null ? signed(fmt, off) : '',
                  fmt.money(p.lastYear),
                ],
                tones: [undefined, undefined, undefined, undefined, off == null || Math.abs(off) < 1 ? undefined : off > 0 ? 'bad' : 'good'],
              };
            })}
          />
        </>
      )}

      {merchants.length > 0 && (
        <>
          <h3>Merchants, {monthsIn && monthsIn < 12 ? `Jan to ${MON(monthsIn)}` : 'whole year'}</h3>
          <Table
            head={['', String(year), String(year - 1)]}
            rows={merchants.map((m, i) => ({ key: `${m.label}-${i}`, cells: [m.label, m.byYear[year] ? fmt.money(m.byYear[year]) : '–', m.byYear[year - 1] ? fmt.money(m.byYear[year - 1]) : '–'] }))}
          />
        </>
      )}
      {column && !merchants.length && !d.parts.length && <p className="muted small">This column has no bank categories linked, so there are no merchants to show.</p>}

      <details className="months">
        <summary>Month by month</summary>
        <Table
          head={['Month', String(year), '']}
          rows={d.months.map((m) => ({ key: String(m.month), cells: [MON(m.month), fmt.money(m.value), <span key="k" className="muted small">{m.actual ? 'actual' : 'forecast'}</span>] }))}
        />
      </details>
      <p className="muted small">Running totals from the plan tab's month rows. Goal pace spreads the goal evenly over the year; {yy(year - 1)} pace does the same with last year's total.</p>
    </>
  );
}

function ModelCard({ m, fmt }: { m: ModelCompare; fmt: Fmt }) {
  const max = Math.max(...m.years.flatMap((y) => [y.actual, y.model]));
  const label = (k: string) => (k === 'part' ? 'so far + forecast' : k === 'forecast' ? 'forecast' : 'actual');
  return (
    <section className="card" id="bud-model">
      <h2>Spending against the plan's model</h2>
      {m.recentGap != null && (
        <p className="lead">
          Over {m.recentYears.join(', ')} you spent <strong className={m.recentGap > 0 ? 'bad' : 'good'}>{fmt.short(Math.abs(m.recentGap))} a year {m.recentGap > 0 ? 'more' : 'less'}</strong> than the plan's spending model.
        </p>
      )}
      <Table
        head={['Year', 'Spent', '', 'Model', 'Gap']}
        rows={m.years.map((y) => ({
          key: String(y.year),
          cells: [
            <span key="y">{y.year} <span className="muted small">{label(y.kind)}</span></span>,
            fmt.short(y.actual),
            <span key="b" className="minis"><Mini value={y.actual} max={max} colour="var(--bad)" /><Mini value={y.model} max={max} /></span>,
            fmt.short(y.model),
            signed(fmt, y.gap),
          ],
          tones: [undefined, undefined, undefined, undefined, y.gap > 0 ? 'bad' : 'good'],
        }))}
      />
      <p className="muted small"><span className="key bad-key" /> spent <span className="key model-key" /> model. Spent is the plan tab's year row (actual months plus the forecast); the model is the yearly plan's own spending categories added up.</p>
    </section>
  );
}

function IncomeCard({ s, fmt }: { s: SpendVsIncome; fmt: Fmt }) {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const rate = pct(s.rate);
  const last = s.months.slice(-60);
  const dates = last.map((m) => `${m.year}-${String(m.month).padStart(2, '0')}`);
  const vsTarget = s.target && s.thisYear ? s.thisYear.average / s.target - 1 : null;
  const yMax = Math.max(...s.years.map((y) => y.average), s.target ?? 0);
  return (
    <section className="card" id="bud-income">
      <h2>Spending against investment income</h2>
      <div className="tiles">
        <Tile label="12-month average spending" value={fmt.money(s.latest.avg12)} sub={`a month, to ${MONTH_NAMES[s.latest.month - 1].slice(0, 3)} ${s.latest.year}`} />
        {Number.isFinite(s.latest.income) && (
          <Tile label={`${rate} of investments`} value={fmt.money(s.latest.income)} sub={`a month, covering ${pct(s.covered)}`} tone={s.covered >= 1 ? 'good' : undefined} />
        )}
        {s.thisYear && (
          <Tile
            label={`${s.thisYear.year} average so far`}
            value={fmt.money(s.thisYear.average)}
            sub={s.target ? `${vsTarget! > 0 ? `${pct(vsTarget!)} over` : `${pct(-vsTarget!)} under`} the ${fmt.money(s.target)} target` : 'a month'}
            tone={vsTarget == null ? undefined : vsTarget > 0 ? 'bad' : 'good'}
          />
        )}
        {s.lowest && <Tile label="Lowest full year" value={fmt.money(s.lowest.average)} sub={`a month, in ${s.lowest.year}`} />}
      </div>

      <h3>Monthly, last {Math.round(last.length / 12)} years</h3>
      <LineChart
        dates={dates}
        lines={[
          { key: 'avg', label: '12-month average spending', values: last.map((m) => m.avg12), colour: 'var(--bad)', bold: true },
          { key: 'inc', label: `${rate} of investments`, values: last.map((m) => m.income), colour: 'var(--accent)' },
          ...(s.target ? [{ key: 'tgt', label: 'Target', values: last.map(() => s.target!), colour: 'var(--muted)', dashed: true }] : []),
        ]}
        fmtY={fmt.short}
        xFormat={(d) => { const [y, m] = d.split('-'); return `${MONTH_NAMES[Number(m) - 1]} ${y}`; }}
        label="12-month average spending and investment income by month"
      />

      <h3>Average a month, by year</h3>
      <Table
        head={['Year', 'Average', '', 'vs target']}
        rows={s.years.map((y) => ({
          key: String(y.year),
          cells: [
            <span key="y">{y.year}{y.months < 12 && <span className="muted small"> {y.months} months</span>}</span>,
            fmt.money(y.average),
            <span key="b" className="minis"><Mini value={y.average} max={yMax} colour={s.target && y.average > s.target ? 'var(--bad)' : 'var(--accent)'} /></span>,
            s.target ? signed(fmt, y.average - s.target) : '–',
          ],
          tones: [undefined, undefined, undefined, s.target ? (y.average > s.target ? 'bad' : 'good') : undefined],
        }))}
      />

      {s.byAge.length > 0 && (
        <>
          <h3>Projected {rate} income by age</h3>
          <div className="tiles">
            {s.byAge.map((a) => (
              <Tile key={a.age} label={`At ${a.age}`} value={fmt.money(a.income)} sub={s.target ? `a month, ${pct(a.income / s.target)} of target` : 'a month'} tone={s.target && a.income >= s.target ? 'good' : undefined} />
            ))}
          </div>
        </>
      )}
      <p className="muted small">
        To pay {fmt.money(s.latest.avg12)} a month at {rate} you'd need about {fmt.short(s.needed)} invested
        {s.neededTarget != null && <>; at the {fmt.money(s.target!)} target, about {fmt.short(s.neededTarget)}</>}. Figures come from the spending track and grid in your sheet.
      </p>
    </section>
  );
}
