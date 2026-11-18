import type { Fmt } from '../format';
import type { Drift } from '../model/drift';

/** The holdings' mix against the target mix, with what to buy or sell. */
export function DriftCard({ d, fmt }: { d: Drift; fmt: Fmt }) {
  const pts = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(Math.round(x * 1000) / 10)} pts`;
  const max = Math.max(...d.lines.map((l) => Math.max(l.share, l.target)), 0.01);
  return (
    <section className="card">
      <h2>Mix against your target</h2>
      <p className={d.drifted.length ? 'lead small' : 'muted small'}>
        {d.drifted.length
          ? <>{d.drifted.length === 1 ? `${d.drifted[0].assetClass} is` : `${d.drifted.length} asset classes are`} more than {Math.round(d.threshold * 100)} points off target.</>
          : <>Every asset class is within {Math.round(d.threshold * 100)} points of its target.</>}
      </p>
      <ul className="drift">
        {d.lines.map((l) => {
          const off = Math.abs(l.off) >= d.threshold;
          return (
            <li key={l.assetClass} className={off ? 'off' : ''}>
              <div className="drift-head">
                <strong>{l.assetClass}</strong>
                <span className="muted small">{fmt.pct(l.share)} now · {fmt.pct(l.target)} target · <span className={off ? 'bad' : ''}>{pts(l.off)}</span></span>
              </div>
              <div className="drift-bar" aria-hidden="true">
                <i style={{ width: `${(l.share / max) * 100}%` }} />
                <b style={{ left: `${(l.target / max) * 100}%` }} />
              </div>
              {Math.abs(l.trade) >= 1 && (
                <span className="muted small">{l.trade > 0 ? 'Buy' : 'Sell'} {fmt.money(Math.abs(l.trade))} to be on target{Number.isFinite(d.newMoney) && l.fromNewMoney >= 1 ? `, or put ${fmt.money(l.fromNewMoney)} of new money here` : ''}.</span>
              )}
            </li>
          );
        })}
      </ul>
      {Number.isFinite(d.newMoney) && d.newMoney >= 1 && (
        <p className="muted small">Without selling anything, {fmt.money(d.newMoney)} of new money spread as shown would bring every class back to target.</p>
      )}
      <p className="muted small">Target mix from the setting <code>target_mix</code>; alert level from <code>drift_alert</code>.</p>
    </section>
  );
}
