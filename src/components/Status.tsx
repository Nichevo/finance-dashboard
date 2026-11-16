import { useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES } from '../data/ledger';
import type { Level, StatusItem } from '../model/status';
import { loadTicks, saveTicks } from '../ticks';
import { duePeriod, missingChecks, ROADMAP, taskDue, tickKey, updateChecks } from '../model/status';

const MARK: Record<Level, string> = { ok: 'Done', due: 'To do', missing: 'Missing', info: 'Note' };

/** What needs updating this period, what is missing, and what is planned. */
export function Status({ ledger, today = new Date() }: { ledger: Ledger; today?: Date }) {
  const cfg = ledger.data.config;
  const due = duePeriod(today);
  const checks = useMemo(() => updateChecks(ledger, today), [ledger, today]);
  const missing = useMemo(() => missingChecks(ledger, today), [ledger, today]);
  const tasks = cfg.tasks.filter((t) => taskDue(t, due));
  const later = cfg.tasks.filter((t) => !taskDue(t, due));
  const [ticks, setTicks] = useState(loadTicks);
  const toggle = (k: string) => {
    const next = { ...ticks, [k]: !ticks[k] };
    if (!next[k]) delete next[k];
    setTicks(next);
    saveTicks(next);
  };
  const open = checks.filter((c) => c.level !== 'ok').length + tasks.filter((t) => !ticks[tickKey(t, due)]).length;
  const period = `${MONTH_NAMES[due.month - 1]} ${due.year}`;

  return (
    <div className="screen">
      <h1>Status</h1>
      <p className="lead">
        {open ? <><strong>{open} thing{open > 1 ? 's' : ''}</strong> to update in the sheet for {period}.</> : <>The sheet is up to date for {period}.</>}
        {missing.some((m) => m.level === 'missing') && <> {missing.filter((m) => m.level === 'missing').length} missing or not linked.</>}
      </p>

      <section className="card">
        <h2>To update for {period}</h2>
        <Items items={checks} />
        {tasks.length > 0 && (
          <ul className="status-list">
            {tasks.map((t) => {
              const k = tickKey(t, due);
              return (
                <li key={k} className={ticks[k] ? 'ok' : 'due'}>
                  <label className="check">
                    <input type="checkbox" checked={!!ticks[k]} onChange={() => toggle(k)} />
                    <span>
                      {t.label}
                      <small>{t.every === 'monthly' ? 'Every month' : t.every === 'quarterly' ? 'Every quarter' : 'Once a year'}{t.notes ? ` · ${t.notes}` : ''}</small>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        <p className="muted small">
          {cfg.tasks.length
            ? 'Ticks are kept on this device for this month only.'
            : 'Add your own reminders as "task" rows in the settings tab: Key, Label, Group (monthly, quarterly or yearly), Value (the month, for yearly ones), Notes.'}
        </p>
        {later.length > 0 && (
          <details>
            <summary className="muted small">Not due this month ({later.length})</summary>
            <ul className="plain">{later.map((t) => <li key={t.key}>{t.label} <span className="muted small">({t.every}{t.every === 'yearly' ? `, ${t.months.map((m) => MONTH_NAMES[m - 1].slice(0, 3)).join(', ')}` : ''})</span></li>)}</ul>
          </details>
        )}
      </section>

      <section className="card">
        <h2>Missing or not linked</h2>
        {missing.length ? <Items items={missing} /> : <p className="muted">Nothing missing: every column loads and every bank category is linked.</p>}
      </section>

      <section className="card">
        <h2>What's planned</h2>
        <ul className="status-list">
          {ROADMAP.map((r) => (
            <li key={r.title} className={r.state === 'done' ? 'ok' : r.state === 'next' ? 'due' : 'info'}>
              <i />
              <span>{r.title} <em className="tag">{r.state === 'done' ? 'Done' : r.state === 'next' ? 'Next' : 'Later'}</em><small>{r.detail}</small></span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Items({ items }: { items: StatusItem[] }) {
  return (
    <ul className="status-list">
      {items.map((s, i) => (
        <li key={i} className={s.level}>
          <i aria-label={MARK[s.level]} />
          <span>{s.title}{s.detail && <small>{s.detail}</small>}</span>
        </li>
      ))}
    </ul>
  );
}
