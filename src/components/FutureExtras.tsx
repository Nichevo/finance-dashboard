import { useMemo, useState } from 'react';
import type { AppConfig } from '../config/appConfig';
import type { Fmt } from '../format';
import type { Outcome, Plan } from '../model/future';
import { project } from '../model/future';
import { affordability } from '../model/afford';
import { outcomeRange } from '../model/range';
import { pensionView } from '../model/pension';
import type { Reference } from '../model/reference';
import type { Assumptions } from '../model/scenario';
import { LineChart } from './LineChart';
import { Tile } from './investUi';

const AFFORD_KEY = 'dashboard.afford.v1';

interface Inputs { oneOff: string; monthly: string; years: string }

function loadInputs(): Inputs {
  try {
    return { oneOff: '', monthly: '', years: '', ...(JSON.parse(localStorage.getItem(AFFORD_KEY) ?? '{}') as Partial<Inputs>) };
  } catch {
    return { oneOff: '', monthly: '', years: '' };
  }
}

const amount = (s: string) => {
  const n = Number(s.replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** "Can I afford it?": a one-off and/or a monthly cost run through the what-if settings above. */
export function AffordCard({ plan, values, cfg, fmt }: { plan: Plan; values: Assumptions; cfg: AppConfig; fmt: Fmt }) {
  const [inp, setInp] = useState<Inputs>(loadInputs);
  const set = (k: keyof Inputs, v: string) => {
    const next = { ...inp, [k]: v };
    setInp(next);
    try { localStorage.setItem(AFFORD_KEY, JSON.stringify(next)); } catch { /* not saved */ }
  };
  const p = { oneOff: amount(inp.oneOff), monthly: amount(inp.monthly), years: Math.round(amount(inp.years)) };
  const any = p.oneOff > 0 || p.monthly > 0;
  const r = useMemo(() => (any ? affordability(plan, values, cfg, p) : null), [any, plan, values, cfg, p.oneOff, p.monthly, p.years]); // eslint-disable-line react-hooks/exhaustive-deps
  const full = Math.max(values.fullAge, values.partAge);
  const what = [p.oneOff > 0 ? `${fmt.money(p.oneOff)} now` : '', p.monthly > 0 ? `${fmt.money(p.monthly)} a month${p.years > 0 ? ` for ${p.years} year${p.years > 1 ? 's' : ''}` : ''}` : ''].filter(Boolean).join(' and ');

  let verdict = '';
  if (r) {
    const e = r.earliest;
    const moved = e.before != null && e.after != null && e.after !== e.before;
    if (!r.stillWorks) verdict = `Not with these settings: the money would run out at ${r.after.runsOut} instead of ${r.before.runsOut == null ? 'lasting' : `at ${r.before.runsOut}`}.`;
    else if (moved) verdict = `Yes, but it moves the earliest age you could fully retire from ${e.before} to ${e.after}.`;
    else verdict = `Yes. Fully retiring at ${full} still works, and the earliest age you could stays at ${e.before ?? 'past the plan'}.`;
  }

  return (
    <section className="card">
      <h2>Can I afford it?</h2>
      <p className="muted small">A purchase or a new regular cost, run through the settings above. In today's dollars, paid from investments.</p>
      <div className="controls afford">
        <label className="control">
          <span className="control-label">One-off cost</span>
          <input inputMode="decimal" placeholder="0" value={inp.oneOff} onChange={(e) => set('oneOff', e.target.value)} />
        </label>
        <label className="control">
          <span className="control-label">Extra each month</span>
          <input inputMode="decimal" placeholder="0" value={inp.monthly} onChange={(e) => set('monthly', e.target.value)} />
        </label>
        <label className="control">
          <span className="control-label">For how many years (blank = for good)</span>
          <input inputMode="numeric" placeholder="for good" value={inp.years} onChange={(e) => set('years', e.target.value)} />
        </label>
      </div>
      {r && (
        <>
          <p className={r.stillWorks ? '' : 'bad'}><strong>{what}:</strong> {verdict}</p>
          <div className="tiles">
            <Tile label={`Less at ${r.after.endAge}`} value={fmt.short(r.costAtEnd)} sub={`${fmt.short(r.after.atEnd)} instead of ${fmt.short(r.before.atEnd)}`} tone={r.after.atEnd < 0 ? 'bad' : undefined} />
            <Tile label="Earliest full retirement" value={r.earliest.after == null ? 'none' : String(r.earliest.after)} sub={`was ${r.earliest.before ?? 'none'}`} tone={r.earliest.after !== r.earliest.before ? 'bad' : 'good'} />
            <Tile label="Money lasts" value={r.after.runsOut == null ? `past ${r.after.endAge}` : `to ${r.after.runsOut}`} tone={r.after.runsOut == null ? 'good' : 'bad'} />
          </div>
          {p.oneOff > 0 && (
            <p className="muted small">
              A one-off cost now is worth about {fmt.short(r.costAtEnd)} by {r.after.endAge}, because it misses out on growth.
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** The what-if run 500 times with returns that rise and fall from year to year. */
export function RangeCard({ plan, values, cfg, fmt }: { plan: Plan; values: Assumptions; cfg: AppConfig; fmt: Fmt }) {
  const r = useMemo(() => outcomeRange(plan, values, cfg), [plan, values, cfg]);
  const steady = useMemo(() => project(plan, values, cfg), [plan, values, cfg]);
  const share = Math.round(r.success * 100);
  const inTen = Math.round(r.success * 10);
  const tone = r.success >= 0.85 ? 'good' : r.success >= 0.7 ? undefined : 'bad';
  return (
    <section className="card">
      <h2>Range of outcomes</h2>
      <p className="lead small">
        With returns that go up and down around {fmt.pct(values.ret)} a year, the money lasts in <strong className={tone}>{share}%</strong> of {r.runs} runs (about {inTen} in 10).
        {r.typicalRunsOut != null && <> When it doesn't, it typically runs out around {r.typicalRunsOut}.</>}
      </p>
      <div className="tiles">
        <Tile label="Chance it lasts" value={`${share}%`} sub={`to ${steady.endAge}`} tone={tone} />
        <Tile label={`Bad case at ${steady.endAge}`} value={fmt.short(r.atEnd.low)} sub="1 run in 10 ends lower" tone={r.atEnd.low < 0 ? 'bad' : undefined} />
        <Tile label={`Typical at ${steady.endAge}`} value={fmt.short(r.atEnd.mid)} sub={`steady return: ${fmt.short(steady.atEnd)}`} />
        <Tile label={`Good case at ${steady.endAge}`} value={fmt.short(r.atEnd.high)} sub="1 run in 10 ends higher" />
      </div>
      <LineChart
        dates={r.bands.map((b) => String(b.age))}
        lines={[
          { key: 'mid', label: 'Typical', values: r.bands.map((b) => b.mid), colour: 'var(--accent)', bold: true },
          { key: 'low', label: 'Bad case (1 in 10)', values: r.bands.map((b) => b.low), colour: 'var(--bad)', dashed: true },
          { key: 'steady', label: 'Steady return', values: steady.path.map((p) => p.balance), colour: 'var(--want)', dashed: true },
        ]}
        fmtY={fmt.short}
        zero={0}
        xEvery={5}
        xFormat={(a) => `Age ${a}`}
        label="Typical and bad-case investments by age"
      />
      <p className="muted small">
        Each run draws a different return for every year, averaging the return above with a spread of {fmt.pct(r.volatility)} (setting <code>whatif_volatility</code>).
        A bad run of years early in retirement does the most harm, which a steady return can't show, and ups and downs cost growth, so the typical run ends below the steady one. In today's dollars.
      </p>
    </section>
  );
}

/** NZ Super: today's rates, what the plan assumes, and what other ages and amounts would do. */
export function PensionCard({ plan, values, cfg, refs, fmt }: { plan: Plan; values: Assumptions; cfg: AppConfig; refs: Reference; fmt: Fmt }) {
  const v = useMemo(() => pensionView(plan, values, cfg, refs), [plan, values, cfg, refs]);
  const base = v.cases[0].outcome;
  const ends = (o: Outcome) => (o.runsOut != null ? `runs out at ${o.runsOut}` : fmt.short(o.atEnd));
  return (
    <section className="card">
      <h2>NZ Super (pension)</h2>
      <p className="lead small">
        {v.planYearly > 0
          ? <>The plan counts on <strong>{fmt.money(v.planYearly)} a year</strong> ({fmt.money(v.planYearly / 26)} a fortnight) from age {v.age}{v.year ? `, in ${v.year}` : ''}: {fmt.short(v.total)} over {v.years} years to the end of the plan, in today's dollars.</>
          : <>The plan doesn't count on any pension.</>}
        {v.closest && v.planYearly > 0 && <> That's closest to today's rate for <strong>{v.closest.label.toLowerCase()}</strong> ({fmt.money(v.closest.yearly)} a year).</>}
      </p>
      <div className="tiles">
        <Tile label="Starts at" value={String(v.age)} sub={v.age === v.lawAge ? 'the age by law today' : `law today: ${v.lawAge}`} />
        <Tile label="Plan, a year" value={fmt.short(v.planYearly)} sub="after tax, today's dollars" />
        {v.rates.slice(0, 2).map((r) => <Tile key={r.key} label={r.label} value={fmt.short(r.yearly)} sub={`${fmt.money(r.fortnightly)} a fortnight`} />)}
      </div>
      {v.rates.length > 0 ? (
        <ul className="changes">
          {v.rates.map((r) => (
            <li key={r.key}>
              <div><strong>{r.label}</strong><span className="muted small">{fmt.money(r.fortnightly)} a fortnight, after tax{r.asAt ? ` · as at ${r.asAt}` : ''}</span></div>
              <span className="delta neutral">{fmt.money(r.yearly)}/yr</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Add today's rates to the Reference tab (keys <code>nzs_single_alone</code>, <code>nzs_single_sharing</code>, <code>nzs_couple</code>, <code>nzs_couple_each</code>, yearly after tax) to compare.</p>
      )}
      <h3 className="small">If the pension changes: amount left at {base.endAge}</h3>
      <ul className="changes">
        {v.cases.map((c) => {
          const d = c.outcome.atEnd - base.atEnd;
          return (
            <li key={c.key}>
              <div>
                <strong>{c.label}</strong>
                <span className="muted small">{fmt.short(c.yearly)} a year from {c.age} · {c.outcome.runsOut != null ? `money runs out at ${c.outcome.runsOut}` : `${ends(c.outcome)} at ${c.outcome.endAge}`}</span>
              </div>
              <span className={`delta ${c.key === 'plan' || Math.abs(d) < 1 ? 'neutral' : d > 0 ? 'good' : 'bad'}`}>
                {c.key === 'plan' ? fmt.short(c.outcome.atEnd) : `${d >= 0 ? '+' : '−'}${fmt.short(Math.abs(d))}`}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="muted small">
        Uses the what-if settings above. Rates are after tax at the M tax code and rise each 1 April with prices and wages, so in today's dollars they stay about level.
        {v.residency ? ` Residency: ${v.residency}.` : ''} The age has been 65 since 2001; raising it to 67 has been proposed but isn't law. Figures from your Reference tab{v.rates[0]?.asAt ? `, as at ${v.rates[0].asAt}` : ''}.
      </p>
    </section>
  );
}
