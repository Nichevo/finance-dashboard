import { useMemo } from 'react';
import type { Ledger } from '../data/ledger';
import type { Fmt } from '../format';
import { modelCompare } from '../model/budget';
import type { Plan } from '../model/future';
import { planCheck } from '../model/planCheck';
import { readReference } from '../model/reference';
import { Table } from './investUi';

const LINES = ['var(--accent)', 'var(--want)', 'var(--need)', 'var(--mixed)', 'var(--hub)', 'var(--muted)', 'var(--bad)'];
import { LineChart } from './LineChart';

/** The yearly plan on its own terms, then one assumption changed at a time. */
export function PlanCheckCard({ plan, ledger, fmt }: { plan: Plan; ledger: Ledger; fmt: Fmt }) {
  const cfg = ledger.data.config;
  const ref = useMemo(() => readReference(ledger.data.datasets?.reference), [ledger.data.datasets?.reference]);
  const check = useMemo(() => {
    const gap = modelCompare(ledger, plan)?.recentGap ?? null;
    const modelFrom = ledger.years.length ? Math.max(...ledger.years.map((y) => y.year)) + 1 : 0;
    return planCheck(plan, cfg, ref, { spendGap: gap, modelFrom });
  }, [plan, cfg, ref, ledger]);
  const pct = (x: number) => `${+(x * 100).toFixed(1)}%`;
  const base = check.cases[0].outcome;
  const failing = check.cases.filter((c) => c.outcome.runsOut != null);
  const ages = base.path.map((p) => String(p.age));
  return (
    <section className="card" id="fut-check">
      <h2>Plan check</h2>
      <p className="lead">
        On its own terms the plan {base.runsOut != null ? <>runs out at <strong className="bad">{base.runsOut}</strong></> : <>leaves <strong>{fmt.short(base.atEnd)}</strong> at {base.endAge}</>}.
        {' '}{failing.length
          ? <>Changing one thing at a time, the money runs out under {failing.map((c, i) => <span key={c.key}>{i ? (i === failing.length - 1 ? ' and ' : ', ') : ''}<strong>{c.label.toLowerCase()}</strong> ({c.outcome.runsOut})</span>)}.</>
          : <>It lasts under every single change below.</>}
      </p>
      <Table
        head={['Change', 'What changes', 'Money lasts', `At ${base.endAge}`]}
        text={[1]}
        rows={check.cases.map((c) => ({
          key: c.key,
          bold: c.key === 'asis',
          cells: [c.label, <span key="d" className="muted small">{c.detail}</span>, c.outcome.runsOut != null ? `to ${c.outcome.runsOut}` : `past ${c.outcome.endAge}`, fmt.short(c.outcome.atEnd)],
          tones: [undefined, undefined, c.outcome.runsOut != null ? 'bad' : 'good', c.outcome.atEnd < 0 ? 'bad' : undefined],
        }))}
      />
      <LineChart
        dates={ages}
        lines={check.cases.map((c, i) => ({ key: c.key, label: c.label, values: c.outcome.path.map((p) => p.balance), colour: LINES[i % LINES.length], bold: i === 0, dashed: i > 0 }))}
        fmtY={fmt.short}
        zero={0}
        xEvery={5}
        xFormat={(a) => `Age ${a}`}
        label="Investments by age under each change"
      />
      <ul className="notes small">
        <li>Worked out the way the plan does it: a {pct(check.planReturn)} return with nothing taken off for tax drag or inflation, so amounts are in future dollars.</li>
        {Number.isFinite(check.spendGrowth) && <li>The plan's own spending model grows about {pct(check.spendGrowth)} a year. The what-if above handles inflation separately, in today's dollars.</li>}
        {check.bridgeYears > 0 && <li>From part-time at {plan.partAge} to {check.lockedAge}, {check.bridgeYears} year{check.bridgeYears === 1 ? '' : 's'} have to come from savings you can reach; the job-loss section below keeps locked savings apart.</li>}
      </ul>
    </section>
  );
}
