import type { Fmt } from '../format';
import { MONTH_NAMES } from '../data/ledger';
import type { OnTrack } from '../model/onTrack';
import { LineChart } from './LineChart';

const SHORT = ['Start', ...MONTH_NAMES.map((m) => m.slice(0, 3))];

/** What still counts as being on the plan. */
const CLOSE = 0.01;

/** "25 December 2026" */
const dayName = (day: string) => `${Number(day.slice(8))} ${MONTH_NAMES[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

/** Where the investments are against where the yearly plan expected them by now. */
export function OnTrackCard({ t, fmt, onOpen }: { t: OnTrack; fmt: Fmt; onOpen: () => void }) {
  const ahead = t.gap >= 0;
  const share = t.expected ? Math.abs(t.gap) / t.expected : 0;
  const close = share < CLOSE;
  const month = MONTH_NAMES[t.month - 1];
  const lastActual = t.points.filter((p) => p.actual != null).length - 1;
  const notes: string[] = [];
  const since = t.from ? 'since then' : 'this year';
  if (t.kept) notes.push(`This is the plan that you set on ${dayName(t.kept)}${t.from ? `, when the investments were ${fmt.short(t.points[t.from].plan ?? NaN)}` : ''}.`);
  if (t.startGap != null) notes.push(Math.abs(t.startGap) < Math.abs(t.expected) * CLOSE ? 'The year started right on plan.' : `The year started ${fmt.short(Math.abs(t.startGap))} ${t.startGap >= 0 ? 'ahead of' : 'behind'} the plan.`);
  if (t.month > t.from) {
    notes.push(`Added ${since}: ${fmt.short(t.added.actual)}, against ${fmt.short(t.added.plan)} the plan expects by now.`);
    if (t.growth) notes.push(`Growth ${since}: ${fmt.short(t.growth.actual)}, against ${fmt.short(t.growth.plan)}.`);
  }
  return (
    <section className="card">
      <div className="card-head">
        <h2>On track?</h2>
        <button className="ghost small" onClick={onOpen}>Future</button>
      </div>
      <p className="lead">
        {close
          ? <>Investments are <strong className="good">right on plan</strong> at the end of {month}: {fmt.short(t.actual)}.</>
          : <>Investments are <strong className={ahead ? 'good' : 'bad'}>{fmt.short(Math.abs(t.gap))} {ahead ? 'ahead of' : 'behind'}</strong> the plan at the end of {month} ({fmt.pct(share)}): {fmt.short(t.actual)} against {fmt.short(t.expected)}.</>}
      </p>
      <LineChart
        dates={t.points.map((p) => String(p.month))}
        lines={[
          { key: 'actual', label: 'Actual', values: t.points.map((p, i) => (i <= lastActual && p.actual != null ? p.actual : NaN)), colour: 'var(--accent)', bold: true },
          { key: 'plan', label: 'Plan', values: t.points.map((p) => p.plan ?? NaN), colour: 'var(--want)', dashed: true },
        ]}
        fmtY={fmt.short}
        height={180}
        defaultAt={lastActual}
        xEvery={3}
        xFormat={(m) => (m === '0' ? `Start of ${t.year}` : `End of ${MONTH_NAMES[Number(m) - 1]}`)}
        xTick={(m) => SHORT[Number(m)]}
        label={`Investments against the plan in ${t.year}`}
      />
      <p className="muted small">{notes.join(' ')} The plan's line goes evenly to what it has for the end of {t.year}.</p>
    </section>
  );
}
