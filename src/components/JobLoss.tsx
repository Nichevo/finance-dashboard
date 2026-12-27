import { useEffect, useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import type { Fmt } from '../format';
import { taxDrag, type Plan } from '../model/future';
import type { JobContext, Then } from '../model/jobloss';
import {
  grossAnnualPay, jobLoss, jobLossDefs, jobLossGrid, lockedNow, readInputs, redundancy, safePoint, THEN, TIERS, tierCut,
} from '../model/jobloss';
import type { Assumptions } from '../model/scenario';
import { defaultsOf, sanitise } from '../model/scenario';
import { toNumber } from '../data/types';
import { AssumptionControls } from './AssumptionControls';
import { SavedScenarios } from './SavedScenarios';
import { LineChart } from './LineChart';
import { Tile } from './investUi';

const KEY = 'dashboard.jobloss.v2';

export function JobLoss({ plan, ledger, fmt }: { plan: Plan; ledger: Ledger; fmt: Fmt }) {
  const cfg = ledger.data.config;
  const defs = useMemo(() => jobLossDefs(plan, cfg), [plan, cfg]);
  const base = useMemo(() => defaultsOf(defs), [defs]);
  const [values, setValues] = useState<Assumptions>(() => {
    try {
      return sanitise(defs, { ...base, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Assumptions>) });
    } catch {
      return base;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(values));
    } catch {
      /* nothing saved */
    }
  }, [values]);
  const ctx: JobContext = useMemo(() => {
    const until = toNumber(cfg.settings.locked_until_age);
    return {
      grossAnnual: grossAnnualPay(ledger),
      locked: lockedNow(ledger),
      lockedUntil: Number.isFinite(until) ? until : 65,
      inputs: readInputs(ledger.data.datasets?.scenario_inputs),
    };
  }, [ledger, cfg]);

  const now = plan.years[plan.start].age;
  const ages: number[] = [];
  for (let a = defs[0].min; a <= defs[0].max; a++) ages.push(a);
  const grid = useMemo(() => jobLossGrid(plan, values, cfg, ctx, ages), [plan, values, cfg, ctx, ages.join()]);
  const safeNone = safePoint(plan, values, cfg, ctx, 3, ages);
  const safePart = safePoint(plan, values, cfg, ctx, 2, ages);
  const o = jobLoss(plan, values, cfg, ctx);
  const red = redundancy(ctx.inputs, ctx.grossAnnual);
  const redThen = redundancy(ctx.inputs, ctx.grossAnnual, values.lossAge - now);
  const yAt = plan.years.find((y) => y.age === values.lossAge);
  const tiersShown = defs.some((d) => d.key === 'tier');
  const set = (k: string, v: number) => setValues((old) => sanitise(defs, { ...old, [k]: v }));
  const then = THEN[values.then as Then].toLowerCase();

  return (
    <section className="card">
      <div className="card-head">
        <h2>If you lost your job</h2>
        {defs.some((d) => values[d.key] !== base[d.key]) && <button className="ghost small" onClick={() => setValues(base)}>Reset</button>}
      </div>
      <div className="tiles three">
        {ctx.grossAnnual > 0 && <Tile label="Redundancy if it happened now" value={fmt.money(red.net)} sub={`${red.weeks} weeks' pay, after tax`} />}
        <Tile label="Safe with no more work" value={safeNone == null ? 'not yet' : `from ${safeNone}`} sub="lasts to the end, never short before locked savings open" tone={safeNone == null ? 'bad' : 'good'} />
        <Tile label="Safe with part-time work" value={safePart == null ? 'not yet' : `from ${safePart}`} sub="part-time until the plan's retirement age" tone={safePart == null ? 'bad' : 'good'} />
      </div>
      <p className="lead">
        Lose the job at {values.lossAge}, then {then}
        {tiersShown ? `, spending ${TIERS[values.tier as 0 | 1 | 2].toLowerCase()}` : ''}:{' '}
        {o.runsOut != null
          ? <>the money runs out at <strong className="bad">{o.runsOut}</strong>.</>
          : o.shortBefore != null
            ? <>you'd run short at <strong className="bad">{o.shortBefore}</strong>, before your locked savings open at {ctx.lockedUntil}, and have {fmt.short(o.atEnd)} at {o.endAge}.</>
            : <>you'd still have <strong>{fmt.short(o.atEnd)}</strong> at {o.endAge}.</>}
        {ctx.grossAnnual > 0 && <> Redundancy then: about {fmt.money(redThen.net)} after tax.</>}
      </p>
      <AssumptionControls defs={defs} values={values} onChange={set} />
      <SavedScenarios
        kind="jobloss" defs={defs} values={values} onUse={(v) => setValues(sanitise(defs, v))}
        ages={o.path.map((p) => String(p.age))} fmtY={fmt.short} drag={taxDrag(cfg)}
        summarise={(v) => {
          const r = jobLoss(plan, v, cfg, ctx);
          return {
            metrics: [
              { label: `At ${r.endAge}`, value: fmt.short(r.atEnd), bad: r.atEnd < 0 },
              { label: 'Money lasts', value: r.runsOut == null ? `past ${r.endAge}` : `to ${r.runsOut}`, bad: r.runsOut != null },
              { label: 'Runs short before locked savings open', value: r.shortBefore == null ? 'no' : `at ${r.shortBefore}`, bad: r.shortBefore != null },
            ],
            path: r.path.map((p) => p.balance),
          };
        }}
      />

      <h3>Every age</h3>
      <p className="muted small">Amount at {o.endAge}{values.inflation > 0 ? ", in today's dollars" : ''}. Red runs out; amber runs short before locked savings open at {ctx.lockedUntil}. Tap one to use it.</p>
      <div className="hscroll">
        <table className="grid-table">
          <thead><tr><th className="muted small">Job lost at</th>{THEN.map((t) => <th key={t}>{t}</th>)}</tr></thead>
          <tbody>
            {grid.map((row) => (
              <tr key={row[0].age}>
                <th>{row[0].age}</th>
                {row.map((c) => (
                  <td key={c.then}>
                    <button
                      className={`cell ${c.runsOut != null ? 'out' : c.shortBefore != null ? 'short' : 'ok'}${c.age === values.lossAge && c.then === values.then ? ' on' : ''}`}
                      onClick={() => setValues((old) => sanitise(defs, { ...old, lossAge: c.age, then: c.then }))}
                    >
                      {c.runsOut != null ? `out at ${c.runsOut}` : c.shortBefore != null ? `short at ${c.shortBefore}` : fmt.short(c.atEnd)}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Path</h3>
      <LineChart
        dates={o.path.map((p) => String(p.age))}
        lines={[
          { key: 'all', label: 'All investments', values: o.path.map((p) => p.balance), colour: 'var(--accent)', bold: true },
          ...(ctx.locked > 0 ? [{ key: 'out', label: 'You can reach', values: o.path.map((p) => p.outside), colour: 'var(--want)', dashed: true }] : []),
        ]}
        fmtY={fmt.short}
        zero={0}
        xEvery={5}
        xFormat={(a) => `Age ${a}`}
        label="Investments by age after losing the job"
      />

      {tiersShown && yAt && (
        <>
          <h3>Spending three ways at {values.lossAge}</h3>
          <ul className="bars-list">
            {([0, 1, 2] as const).map((t) => {
              const v = yAt.expenses - tierCut(yAt, t, ctx.inputs);
              return (
                <li key={t}>
                  <span className="name">{TIERS[t]}</span>
                  <span className="bar-track"><span className="bar-fill" style={{ left: 0, width: `${(v / yAt.expenses) * 100}%`, background: 'var(--accent)' }} /></span>
                  <span className="num">{fmt.money(v)}</span>
                </li>
              );
            })}
          </ul>
          <p className="muted small">The cheaper option uses the plan's lower food and travel budgets; Lean cuts further using your scenario inputs. Other costs stay as planned.</p>
        </>
      )}
      <p className="muted small">After the job is lost, no more goes into locked savings; they open at {ctx.lockedUntil}. Uses the plan's own retirement ages and pension.</p>
    </section>
  );
}
