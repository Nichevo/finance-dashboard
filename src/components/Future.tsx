import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import type { SheetData } from '../data/load';
import type { Fmt } from '../format';
import type { Plan } from '../model/future';
import { outcomeGrid, project, readPlan, whatIfDefs } from '../model/future';
import type { Assumptions } from '../model/scenario';
import { defaultsOf, sanitise } from '../model/scenario';
import { AssumptionControls } from './AssumptionControls';
import { JobLoss } from './JobLoss';
import { PlanCheckCard } from './PlanCheck';
import { SavedScenarios } from './SavedScenarios';
import { LineChart } from './LineChart';
import { inflationHistory, readReference } from '../model/reference';
import { Tile } from './investUi';
import { AffordCard, PensionCard, RangeCard } from './FutureExtras';

const KEY = 'dashboard.whatif.v1';

function loadSaved(): Partial<Assumptions> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Assumptions>;
  } catch {
    return {};
  }
}

export function Future({ data, ledger, fmt }: { data: SheetData; ledger: Ledger; fmt: Fmt }) {
  const cfg = data.config;
  const plan = useMemo(() => readPlan(data.datasets?.plan, cfg), [data.datasets?.plan, cfg]);
  if (!plan) {
    return (
      <div className="screen">
        <h1>Future</h1>
        <section className="card">
          <p className="muted">
            No yearly plan is set up yet. Add a "dataset" row with Key <code>plan</code> pointing at your yearly retirement plan tab,
            and a <code>plan_columns</code> setting naming its columns (see the setup notes).
          </p>
        </section>
      </div>
    );
  }
  return (
    <WhatIf plan={plan} data={data} fmt={fmt}>
      <PlanCheckCard plan={plan} ledger={ledger} fmt={fmt} />
      {fmt.hidden
        ? <section className="card"><h2>Job loss</h2><p className="muted small">Hidden while amounts are hidden.</p></section>
        : <JobLoss plan={plan} ledger={ledger} fmt={fmt} />}
    </WhatIf>
  );
}

function WhatIf({ plan, data, fmt, children }: { plan: Plan; data: SheetData; fmt: Fmt; children?: ReactNode }) {
  const cfg = data.config;
  const defs = useMemo(() => whatIfDefs(plan, cfg), [plan, cfg]);
  const base = useMemo(() => defaultsOf(defs), [defs]);
  const [values, setValues] = useState<Assumptions>(() => sanitise(defs, { ...base, ...loadSaved() }));
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(values));
    } catch {
      /* private mode: nothing saved */
    }
  }, [values]);
  const set = (k: string, v: number) => setValues((old) => sanitise(defs, { ...old, [k]: v }));
  const pick = (over: Partial<Assumptions>) => setValues((old) => sanitise(defs, { ...old, ...over }));

  const now = project(plan, values, cfg);
  const asPlanned = project(plan, base, cfg);
  const full = Math.max(values.fullAge, values.partAge);
  const atFull = now.path.find((p) => p.age === full);
  const rate = atFull && atFull.balance > 0 ? (atFull.spending - atFull.income) / atFull.balance : null;
  const changed = defs.some((d) => values[d.key] !== base[d.key]);
  const ages = now.path.map((p) => String(p.age));

  const partAges = [50, 52, 55, 58, 60, 62, 65].filter((a) => a >= defs[2].min && a <= defs[2].max);
  const fullAges = [55, 58, 60, 62, 65].filter((a) => a >= defs[3].min && a <= defs[3].max);
  const returns = [0.06, 0.07, 0.08, 0.09, 0.1];
  const inflations = [0.02, 0.03, 0.037, 0.05];
  const agesGrid = outcomeGrid(plan, values, cfg, 'partAge', partAges, 'fullAge', fullAges);
  const rateGrid = outcomeGrid(plan, values, cfg, 'ret', returns, 'inflation', inflations);
  const pct = (x: number) => `${+(x * 100).toFixed(1)}%`;
  const refs = useMemo(() => readReference(data.datasets?.reference), [data.datasets?.reference]);
  const cpi = inflationHistory(refs);
  // Compound average over the years shown.
  const cpiAvg = cpi.length ? cpi.reduce((g, c) => g * (1 + c.value), 1) ** (1 / cpi.length) - 1 : 0;

  return (
    <div className="screen">
      <h1>Future</h1>
      <p className="lead">
        {now.runsOut != null
          ? <>With these settings the money runs out at <strong className="bad">{now.runsOut}</strong>.</>
          : <>With these settings you'd still have <strong>{fmt.money(now.atEnd)}</strong> at {now.endAge}, in today's dollars.</>}
        {' '}Part-time from {values.partAge}, fully retired at {full}, {pct(values.ret)} return and {pct(values.inflation)} inflation.
      </p>

      <div className="tiles">
        <Tile label={`At ${now.endAge}`} value={fmt.short(now.atEnd)} sub={changed ? `plan's settings: ${fmt.short(asPlanned.atEnd)}` : "your plan's settings"} tone={now.atEnd >= 0 ? undefined : 'bad'} />
        <Tile label="Money lasts" value={now.runsOut == null ? `past ${now.endAge}` : `to ${now.runsOut}`} tone={now.runsOut == null ? 'good' : 'bad'} sub={now.runsOut == null ? 'never runs out' : 'runs out'} />
        {atFull && <Tile label={`Invested at ${full}`} value={fmt.short(atFull.balance)} sub="when you fully retire" />}
        {rate != null && <Tile label="Withdrawal rate then" value={pct(rate)} sub={rate > 0.04 ? 'above the 4% rule of thumb' : 'within the 4% rule of thumb'} tone={rate > 0.04 ? 'bad' : 'good'} />}
      </div>

      <section className="card">
        <div className="card-head">
          <h2>What if…</h2>
          {changed && <button className="ghost small" onClick={() => setValues(base)}>Back to the plan's settings</button>}
        </div>
        <AssumptionControls defs={defs} values={values} onChange={set} />
        <SavedScenarios
          kind="whatif" defs={defs} values={values} onUse={(v) => setValues(sanitise(defs, v))} ages={ages} fmtY={fmt.short}
          summarise={(v) => {
            const o = project(plan, v, cfg);
            const f = Math.max(v.fullAge, v.partAge);
            const atF = o.path.find((p) => p.age === f);
            return {
              metrics: [
                { label: `At ${o.endAge}`, value: fmt.short(o.atEnd), bad: o.atEnd < 0 },
                { label: 'Money lasts', value: o.runsOut == null ? `past ${o.endAge}` : `to ${o.runsOut}`, bad: o.runsOut != null },
                ...(atF ? [{ label: `Invested at ${f}`, value: fmt.short(atF.balance) }] : []),
              ],
              path: o.path.map((p) => p.balance),
            };
          }}
        />
      </section>

      <section className="card">
        <h2>Investments over the years</h2>
        <LineChart
          dates={ages}
          lines={[
            { key: 'now', label: 'These settings', values: now.path.map((p) => p.balance), colour: 'var(--accent)', bold: true },
            ...(changed ? [{ key: 'plan', label: "Plan's settings", values: asPlanned.path.map((p) => p.balance), colour: 'var(--want)', dashed: true }] : []),
          ]}
          fmtY={fmt.short}
          zero={0}
          xEvery={5}
          xFormat={(a) => `Age ${a}`}
          label="Investments by age in today's dollars"
        />
        <p className="muted small">In today's dollars. Return after tax is the return less {pct(Number(cfg.settings.fif_drag) || 0.014)} for FIF tax, then inflation is taken off. Inheritances and other fixed amounts shrink with inflation.</p>
      </section>

      <RangeCard plan={plan} values={values} cfg={cfg} fmt={fmt} />

      <AffordCard plan={plan} values={values} cfg={cfg} fmt={fmt} />

      <PensionCard plan={plan} values={values} cfg={cfg} refs={refs} fmt={fmt} />

      <section className="card">
        <h2>Retirement ages</h2>
        <p className="muted small">Amount at {now.endAge} for each pair of ages. Tap one to use it.</p>
        <Grid
          rowLabel="Part-time from" colLabel="Fully retire at"
          rows={partAges.map(String)} cols={fullAges.map(String)}
          cells={agesGrid} fmt={fmt}
          selected={(r, c) => r === values.partAge && c === values.fullAge}
          onPick={(r, c) => pick({ partAge: r, fullAge: c })}
        />
      </section>

      <section className="card">
        <h2>Return and inflation</h2>
        <div className={cpi.length >= 2 ? 'side-by-side' : undefined}>
          <Grid
            rowLabel="Return" colLabel="Inflation"
            rows={returns.map(pct)} cols={inflations.map(pct)}
            cells={rateGrid} fmt={fmt}
            selected={(r, c) => Math.abs(r - values.ret) < 1e-9 && Math.abs(c - values.inflation) < 1e-9}
            onPick={(r, c) => pick({ ret: r, inflation: c })}
          />
          {cpi.length >= 2 && (
            <div>
              <h3 className="small">Inflation, {cpi[0].year}–{cpi[cpi.length - 1].year}</h3>
              <LineChart
                dates={cpi.map((c) => String(c.year))}
                lines={[
                  { key: 'cpi', label: 'Inflation', values: cpi.map((c) => c.value), colour: 'var(--accent)', bold: true },
                  { key: 'avg', label: 'Average', values: cpi.map(() => cpiAvg), colour: 'var(--muted)', dashed: true },
                  { key: 'now', label: 'What-if', values: cpi.map(() => values.inflation), colour: 'var(--want)', dashed: true },
                ]}
                fmtY={pct}
                height={200}
                xEvery={5}
                label="Yearly inflation"
              />
              <p className="muted small">From the cpi_YYYY rows in your Reference tab. Over these years inflation averaged {pct(cpiAvg)} a year.</p>
            </div>
          )}
        </div>
      </section>
      {children}
    </div>
  );
}

function Grid({ rowLabel, colLabel, rows, cols, cells, fmt, selected, onPick }: {
  rowLabel: string; colLabel: string; rows: string[]; cols: string[];
  cells: ReturnType<typeof outcomeGrid>; fmt: Fmt;
  selected: (r: number, c: number) => boolean; onPick: (r: number, c: number) => void;
}) {
  return (
    <div className="hscroll">
      <table className="grid-table">
        <thead>
          <tr><th className="muted small">{rowLabel} ↓ · {colLabel} →</th>{cols.map((c) => <th key={c}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {cells.map((row, i) => (
            <tr key={rows[i]}>
              <th>{rows[i]}</th>
              {row.map((cell) => (
                <td key={cell.col}>
                  {cell.skip ? <span className="muted">–</span> : (
                    <button
                      className={`cell ${cell.runsOut != null ? 'out' : 'ok'}${selected(cell.row, cell.col) ? ' on' : ''}`}
                      onClick={() => onPick(cell.row, cell.col)}
                      title={cell.runsOut != null ? `Runs out at ${cell.runsOut}` : undefined}
                    >
                      {cell.runsOut != null ? `out at ${cell.runsOut}` : fmt.short(cell.atEnd)}
                    </button>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
