import type { Fmt } from '../format';
import type { Returns } from '../model/returns';
import { LineChart } from './LineChart';
import { MONTH_NAMES } from '../data/ledger';
import { Table, Tile, p1, tone } from './investUi';

const month = (d: string) => {
  const [y, m] = d.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]?.slice(0, 3) ?? ''} ${y}`;
};

/** Your own returns, from the plan tab's monthly growth and balances. */
export function MyReturns({ r, planReturn, fmt }: { r: Returns; planReturn: number; fmt: Fmt }) {
  const dates = r.months.map((m) => `${m.year}-${String(m.month).padStart(2, '0')}`);
  const peakSoFar = r.growth.reduce<number[]>((a, g) => [...a, Math.max(g, a[a.length - 1] ?? g)], []);
  const drawdown = r.growth.map((g, i) => g / peakSoFar[i] - 1);
  const adjusted = r.payrollRate > 0;
  const w = r.worst;
  return (
    <section className="card" id="inv-yours">
      <h2>Your returns over time</h2>
      <p className="lead">
        Since {month(dates[0])} your investments returned <strong>{p1(r.annualAdjusted)}</strong> a year
        {adjusted && <> once estimated payroll contributions are taken out ({p1(r.annualRaw)} counting them as growth)</>}
        {Number.isFinite(r.averageInflation) && <>, against average inflation of {p1(r.averageInflation)}</>}.
      </p>
      <div className="tiles">
        <Tile label={adjusted ? 'Return a year, adjusted' : 'Return a year'} value={p1(r.annualAdjusted)} sub={`since ${month(dates[0])}`} />
        <Tile label="Ups and downs" value={p1(r.volatility)} sub="volatility a year" />
        {w && (
          <Tile
            label="Worst fall"
            value={p1(w.depth)}
            sub={`${month(w.peak)} to ${month(w.trough)}, ${w.recovered ? `back by ${month(w.recovered)}` : 'not yet recovered'}`}
            tone="bad"
          />
        )}
        {r.worstYear && <Tile label="Worst year" value={p1(r.worstYear.adjusted)} sub={String(r.worstYear.year)} tone={r.worstYear.adjusted < 0 ? 'bad' : undefined} />}
      </div>

      <h3>Return by year</h3>
      <Table
        head={['Year', adjusted ? 'Adjusted' : 'Return', ...(adjusted ? ['Raw'] : []), 'Inflation', 'After inflation', `vs plan's ${p1(planReturn)}`]}
        rows={r.years.map((y) => ({
          key: String(y.year),
          cells: [
            <span key="y">{y.year}{y.months < 12 && <span className="muted small"> {y.months} months</span>}</span>,
            p1(y.adjusted),
            ...(adjusted ? [p1(y.raw)] : []),
            p1(y.inflation),
            p1(y.real),
            y.months === 12 ? p1(y.adjusted - planReturn, true) : '–',
          ],
          tones: [undefined, tone(y.adjusted), ...(adjusted ? [undefined] : []), undefined, tone(y.real), y.months === 12 ? tone(y.adjusted - planReturn) : undefined],
        }))}
      />

      <h3>Growth of $1</h3>
      <LineChart
        dates={dates}
        lines={[{ key: 'g', label: 'Growth of $1', values: r.growth, colour: 'var(--accent)', bold: true }]}
        fmtY={(n) => `$${n.toFixed(2)}`}
        zero={1}
        xFormat={month}
        label="Growth of one dollar invested"
      />
      <LineChart
        dates={dates}
        lines={[{ key: 'd', label: 'Below the last peak', values: drawdown, colour: 'var(--bad)' }]}
        fmtY={(n) => p1(n)}
        zero={0}
        height={140}
        xFormat={month}
        label="How far below the last peak"
      />

      {r.platforms.length > 0 && (
        <>
          <h3>By platform, last 3 years</h3>
          <Table
            head={['Platform', 'Balance', 'Return a year']}
            rows={r.platforms.map((p) => ({
              key: p.key,
              cells: [
                <span key="n">{p.label}{(p.rough || p.months < 30) && <span className="muted small"> {p.months} months{p.rough ? ', some left out' : ''}</span>}</span>,
                fmt.short(p.balance),
                p1(p.annual),
              ],
              tones: [undefined, undefined, tone(p.annual)],
            }))}
          />
        </>
      )}
      <p className="muted small">
        Monthly return = growth ÷ (last month's balance + half the money added), chained into years.
        {adjusted && <> Adjusted takes off payroll contributions estimated at {p1(r.payrollRate)} of gross pay, which the sheet counts as growth.</>}
        {' '}Platform returns leave out months where money moved without being counted as added. Inflation comes from your Reference tab.
      </p>
    </section>
  );
}
