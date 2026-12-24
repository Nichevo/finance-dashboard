import { useMemo } from 'react';
import type { Ledger } from '../data/ledger';
import type { Fmt } from '../format';
import { change } from '../format';
import { openCount } from '../model/status';
import { loadLimits } from './HoldingsView';
import { loadTicks } from '../ticks';
import { homeSummary, monthName } from '../model/home';
import { readPlan } from '../model/future';
import type { SafeAges, Tab } from '../model/insights';
import { homeAlerts, safeAges, worthALook } from '../model/insights';
import { readReference } from '../model/reference';
import { KEPT_PLAN, onTrack, readKept } from '../model/onTrack';
import { OnTrackCard } from './OnTrackCard';
import { BigMoves } from './BigMoves';

const SAFE_KEY = 'dashboard.safe.v1';

/** Remembers the job-loss safe ages on this device; returns the ones seen before the latest change. */
function trackSafe(now: SafeAges | null): SafeAges | null {
  if (!now) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(SAFE_KEY) ?? 'null') as { current: SafeAges; previous: SafeAges | null } | null;
    if (!saved) {
      localStorage.setItem(SAFE_KEY, JSON.stringify({ current: now, previous: null }));
      return null;
    }
    if (saved.current.none !== now.none || saved.current.part !== now.part) {
      localStorage.setItem(SAFE_KEY, JSON.stringify({ current: now, previous: saved.current }));
      return saved.current;
    }
    return saved.previous;
  } catch {
    return null;
  }
}

interface Props {
  ledger: Ledger;
  fmt: Fmt;
  loadedAt: string;
  onOpen: (tab: Tab) => void;
}

export function Home({ ledger, fmt, loadedAt, onOpen }: Props) {
  const h = useMemo(() => homeSummary(ledger), [ledger]);
  const issues = h.health.filter((i) => i.level !== 'ok');
  const toUpdate = useMemo(() => openCount(ledger, new Date(), loadTicks()), [ledger]);
  const { alerts, insights, track } = useMemo(() => {
    const ds = ledger.data.datasets ?? {};
    const plan = readPlan(ds.plan, ledger.data.config);
    const ref = readReference(ds.reference);
    const safe = plan ? safeAges(ledger, plan) : null;
    return {
      alerts: homeAlerts(ledger, new Date(), safe, trackSafe(safe), loadLimits(ledger.data.config)),
      insights: worthALook(ledger, plan, ref),
      track: plan ? onTrack(ledger, plan, readKept(ds[KEPT_PLAN])) : null,
    };
  }, [ledger]);
  const loaded = new Date(loadedAt);
  const sub = [
    h.asOf ? `Actuals to ${monthName(h.asOf)} ${h.asOf.year}` : 'No actual months found',
    `read ${loaded.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`,
  ].join(' · ');
  const vs = (c: number | null, upIsGood: boolean, text: string) => {
    if (c == null) return <span className="tile-sub neutral">{text}</span>;
    const cls = Math.abs(c) < 0.005 ? 'neutral' : (c > 0) === upIsGood ? 'good' : 'bad';
    return <span className={`tile-sub ${cls}`}>{fmt.pct(c, true)} {text}</span>;
  };

  return (
    <div className="screen">
      <h1>Home</h1>
      <p className="muted small">{sub}</p>

      {h.takeaway && (
        <section className="card takeaway">
          <span className="eyebrow">This month in one line</span>
          <p>{h.takeaway}</p>
        </section>
      )}

      <a className={`health-pill ${issues.some((i) => i.level === 'error') ? 'error' : issues.length ? 'warn' : 'ok'}`} href="#health">
        <i />
        <span>{issues.length ? `Sheet health: ${issues.length} thing${issues.length > 1 ? 's' : ''} to check` : 'Sheet health: all good'}</span>
        <span className="link">View</span>
      </a>

      {alerts.length > 0 && (
        <section className="card">
          <h2>Needs a look</h2>
          <ul className="alerts">
            {alerts.map((a, i) => (
              <li key={i} className={a.level}>
                <button onClick={() => onOpen(a.tab)}>
                  <i />
                  <span><strong>{a.title}</strong>{a.detail && <span className="muted small">{a.detail}</span>}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <BigMoves data={ledger.data} onOpen={() => onOpen('investments')} />

      {h.asOf && (
        <div className="tiles three">
          <div className="tile">
            <span className="tile-label">Spent last month</span>
            <span className="tile-value">{fmt.money(h.spentLastMonth.value)}</span>
            {vs(change(h.spentLastMonth.value, h.spentLastMonth.was), false, `vs ${monthName(h.asOf).slice(0, 3)} last year`)}
          </div>
          <div className="tile">
            <span className="tile-label">Spent this year</span>
            <span className="tile-value">{fmt.money(h.spentYearToDate.value)}</span>
            {vs(change(h.spentYearToDate.value, h.spentYearToDate.was), false, 'vs same months')}
          </div>
          {h.dayToDay && (
            <div className="tile">
              <span className="tile-label">Day-to-day, a month</span>
              <span className="tile-value">{fmt.money(h.dayToDay.average)}</span>
              {h.dayToDay.budget
                ? vs(change(h.dayToDay.average, h.dayToDay.budget), false, `vs the ${fmt.money(h.dayToDay.budget)} plan`)
                : h.dayToDay.nextYear != null
                  ? <span className="tile-sub neutral">forecast {fmt.money(h.dayToDay.nextYear)} next 12 months</span>
                  : <span className="tile-sub neutral">last 12 months</span>}
            </div>
          )}
          <div className="tile">
            <span className="tile-label">Invested this year</span>
            <span className="tile-value">{fmt.money(h.investedYearToDate.value)}</span>
            {vs(change(h.investedYearToDate.value, h.investedYearToDate.was), true, 'vs same months')}
          </div>
          {h.investments && (
            <div className="tile">
              <span className="tile-label">Investments</span>
              <span className="tile-value">{fmt.money(h.investments.total)}</span>
              <span className="tile-sub neutral">
                {h.investments.locked && h.investments.total
                  ? `${fmt.pct(h.investments.locked / h.investments.total)} locked away`
                  : 'all reachable'}
              </span>
            </div>
          )}
          {h.mortgage && (
            <div className="tile">
              <span className="tile-label">Mortgage left</span>
              <span className="tile-value">{fmt.money(h.mortgage.balance)}</span>
              <span className="tile-sub neutral">{fmt.money(h.mortgage.monthlyPrincipal)} principal last month</span>
            </div>
          )}
        </div>
      )}

      {track && <OnTrackCard t={track} fmt={fmt} onOpen={() => onOpen('future')} />}

      {h.asOf && h.changes.length > 0 && (
        <section className="card">
          <h2>What changed since {monthName({ year: 0, month: ((h.asOf.month + 10) % 12) + 1 })}</h2>
          <p className="muted small">{monthName(h.asOf)} against the month before.</p>
          <ul className="changes">
            {h.changes.map((c) => {
              const d = c.value - c.was;
              const cls = Math.abs(d) < 1 ? 'neutral' : (d > 0) === c.upIsGood ? 'good' : 'bad';
              return (
                <li key={c.id}>
                  <div>
                    <strong>{c.label}</strong>
                    <span className="muted small">{fmt.money(c.was)} → {fmt.money(c.value)}{c.note ? ` · ${c.note}` : ''}</span>
                  </div>
                  <span className={`delta ${cls}`}>{d >= 0 ? '+' : '−'}{fmt.money(Math.abs(d))}</span>
                </li>
              );
            })}
            {h.oneOffs && (
              <li>
                <div>
                  <strong>One-offs</strong>
                  <span className="muted small">{h.oneOffs.note || 'No note in the sheet'}</span>
                </div>
                <span className="delta neutral">{fmt.money(h.oneOffs.amount)}</span>
              </li>
            )}
          </ul>
        </section>
      )}

      {insights.length > 0 && (
        <section className="card">
          <h2>Worth a look this month</h2>
          <ul className="insights">
            {insights.map((x) => (
              <li key={x.title}>
                <button onClick={() => onOpen(x.tab)}>
                  <strong>{x.title}</strong>
                  <span>{x.text}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card" id="health">
        <h2>Sheet health</h2>
        <ul className="health">
          {h.health.map((i, k) => <li key={k} className={i.level}><i />{i.text}</li>)}
        </ul>
      </section>

      <div className="links">
        <button className="link-card" onClick={() => onOpen('spending')}>
          <strong>Where the money went</strong>
          <span>Money flow for the year</span>
        </button>
        <button className="link-card" onClick={() => onOpen('status')}>
          <strong>Status and checklist</strong>
          <span>{toUpdate ? `${toUpdate} thing${toUpdate > 1 ? 's' : ''} to update this month` : 'Sheet is up to date this month'}</span>
        </button>
      </div>
    </div>
  );
}
