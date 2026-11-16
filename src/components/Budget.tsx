import { useMemo } from 'react';
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES } from '../data/ledger';
import type { Fmt } from '../format';
import type { ModelCompare, SpendVsIncome, Targets } from '../model/budget';
import { modelCompare, spendVsIncome, targets } from '../model/budget';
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
export function Budget({ ledger, fmt }: { ledger: Ledger; fmt: Fmt }) {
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
        ? <TargetsCard t={t} fmt={fmt} />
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

function TargetsCard({ t, fmt }: { t: Targets; fmt: Fmt }) {
  const off = t.lines.filter((l) => l.off && l.bad).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  const through = t.months ? `${MONTH_NAMES[t.months - 1]}` : null;
  return (
    <section className="card" id="bud-targets">
      <h2>{t.year} against your targets</h2>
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
          cells: [l.label, fmt.money(l.target), fmt.money(l.actual), fmt.money(l.pace), fmt.money(l.outlook), signed(fmt, l.diff)],
          tones: [undefined, undefined, undefined, undefined, undefined, l.off ? (l.bad ? 'bad' : 'good') : undefined],
        }))}
      />
      <p className="muted small">
        Pace is the target spread evenly over the {t.months} month{t.months === 1 ? '' : 's'} that are in. The outlook is the year row: actual months plus the forecast.
        Lines more than 15% and $500 off are in bold; red means over on spending or under on income and saving.
      </p>
    </section>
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
