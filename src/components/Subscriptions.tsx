import { useMemo } from 'react';
import { listSetting } from '../config/appConfig';
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES } from '../data/ledger';
import type { Fmt } from '../format';
import type { Txn } from '../model/merchants';
import type { Subscription } from '../model/subscriptions';
import { findSubscriptions } from '../model/subscriptions';
import { Tile } from './investUi';

const monthOf = (i: number) => `${MONTH_NAMES[i % 12].slice(0, 3)} ${Math.floor(i / 12)}`;

/** Subscriptions and regular bills found in the bank data, with price rises and ones that stopped. */
export function Subscriptions({ ledger, txns, fmt }: { ledger: Ledger; txns: Txn[]; fmt: Fmt }) {
  const cfg = ledger.data.config;
  const s = useMemo(() => findSubscriptions(txns, { ignore: listSetting(cfg, 'subscription_ignore') }), [txns, cfg]);
  if (!s) {
    return <section className="card"><p className="muted">No bank transactions to look through yet.</p></section>;
  }
  const subs = s.items.filter((x) => !x.stopped && x.kind === 'subscription');
  const bills = s.items.filter((x) => !x.stopped && x.kind === 'bill');
  const label = (x: Subscription) => cfg.fields[x.column]?.label ?? x.column;
  const row = (x: Subscription) => {
    const per = x.cadence === 'yearly' ? 'a year' : 'a month';
    const risen = x.rise != null && x.rise >= (x.kind === 'bill' ? 0.09 : 0.03);
    return (
      <li key={x.merchant}>
        <div>
          <strong>{x.merchant}</strong>
          <span className="muted small">
            {label(x)} · {x.kind === 'bill' ? `usually ${fmt.money(x.yearly / 12)}` : fmt.money(x.amount)} {per}
            {x.stopped ? ` · last charged ${monthOf(x.last)}` : ''}
            {risen && x.was != null ? ` · was ${fmt.money(x.was)}` : ''}
          </span>
        </div>
        <span className={`delta ${risen ? 'bad' : x.rise != null && x.rise <= -0.03 ? 'good' : 'neutral'}`}>
          {x.stopped ? 'stopped?' : risen ? `+${fmt.pct(x.rise!)}` : `${fmt.money(x.yearly)}/yr`}
        </span>
      </li>
    );
  };
  return (
    <>
      <div className="tiles three">
        <Tile label="Regular costs, a year" value={fmt.money(s.yearlyTotal)} sub={`${subs.length + bills.length} found`} />
        <Tile label="Subscriptions, a year" value={fmt.money(subs.reduce((t, x) => t + x.yearly, 0))} sub={`${subs.length} at a fixed price`} />
        <Tile label="Price rises" value={String(s.rises.length)} sub="against a year ago" tone={s.rises.length ? 'bad' : 'good'} />
      </div>

      {s.rises.length > 0 && (
        <section className="card">
          <h2>Went up</h2>
          <ul className="changes">{s.rises.map(row)}</ul>
        </section>
      )}

      <section className="card">
        <h2>Subscriptions</h2>
        <p className="muted small">The same price in nearly every month (or once a year), up to {monthOf(s.latest)}.</p>
        {subs.length ? <ul className="changes">{subs.map(row)}</ul> : <p className="muted small">None found.</p>}
      </section>

      <section className="card">
        <h2>Regular bills</h2>
        <p className="muted small">Charged once in nearly every month, by an amount that moves around. Bills compare the last three months with the same months a year before.</p>
        {bills.length ? <ul className="changes">{bills.map(row)}</ul> : <p className="muted small">None found.</p>}
      </section>

      {s.stopped.length > 0 && (
        <section className="card">
          <h2>Stopped?</h2>
          <p className="muted small">Regular charges with nothing in the latest months. Cancelled, or paid another way?</p>
          <ul className="changes">{s.stopped.map(row)}</ul>
        </section>
      )}
      <p className="muted small pad">Found from the bank tabs by pattern, so regular shopping can show up here. Hide a merchant with the setting <code>subscription_ignore</code> (comma-separated names).</p>
    </>
  );
}
