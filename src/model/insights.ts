/**
 * Home: things that need a look (alerts) and three short insights pulled from
 * the other screens. Pure functions of the ledger, the yearly plan and the
 * reference figures; the last job-loss safe ages seen on this device are
 * passed in so a change can be pointed out.
 */
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES } from '../data/ledger';
import { toNumber } from '../data/types';
import { modelCompare, spendVsIncome, targets } from './budget';
import type { Plan } from './future';
import { readHoldings, time } from './invest';
import { exposures, flags, limitDefaults } from './holdings';
import type { Assumptions } from './scenario';
import type { JobContext } from './jobloss';
import { grossAnnualPay, jobLossDefs, lockedNow, readInputs, safePoint } from './jobloss';
import { balanceAt } from './home';
import { drift } from './drift';
import { bankTransactions } from './merchants';
import { findSubscriptions } from './subscriptions';
import { listSetting } from '../config/appConfig';
import { planCheck } from './planCheck';
import type { Reference } from './reference';
import { defaultsOf } from './scenario';

export type Tab = 'spending' | 'future' | 'investments' | 'status';

export interface Alert {
  level: 'bad' | 'warn' | 'info';
  title: string;
  detail?: string;
  tab: Tab;
}

export interface Insight {
  title: string;
  text: string;
  tab: Tab;
}

export interface SafeAges {
  none: number | null;
  part: number | null;
}

export function short(n: number): string {
  const a = Math.abs(n), s = n < 0 ? '−' : '';
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace('.0', '')}m`;
  if (a >= 1e4) return `${s}$${Math.round(a / 1e3)}k`;
  return `${s}$${Math.round(a).toLocaleString('en-US')}`;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const pct1 = (x: number) => `${+(x * 100).toFixed(1)}%`;
const first = (...xs: number[]) => xs.find((x) => Number.isFinite(x)) as number;

/** Earliest ages the job could go with no more work, or part-time only, and the money still last (default settings). */
export function safeAges(ledger: Ledger, plan: Plan): SafeAges | null {
  const cfg = ledger.data.config;
  if (!ledger.data.datasets?.scenario_inputs) return null;
  const defs = jobLossDefs(plan, cfg);
  const a = defaultsOf(defs);
  const until = toNumber(cfg.settings.locked_until_age);
  const ctx: JobContext = {
    grossAnnual: grossAnnualPay(ledger),
    locked: lockedNow(ledger),
    lockedUntil: Number.isFinite(until) ? until : 65,
    inputs: readInputs(ledger.data.datasets.scenario_inputs),
  };
  const ages: number[] = [];
  for (let x = defs[0].min; x <= defs[0].max; x++) ages.push(x);
  return { none: safePoint(plan, a, cfg, ctx, 3, ages), part: safePoint(plan, a, cfg, ctx, 2, ages) };
}

export function homeAlerts(ledger: Ledger, today: Date, safe: SafeAges | null, seen: SafeAges | null, limits?: Assumptions): Alert[] {
  const out: Alert[] = [];
  const ds = ledger.data.datasets ?? {};
  const cfg = ledger.data.config;
  const year = ledger.lastActual?.year ?? today.getFullYear();

  const t = targets(ledger, year);
  if (t) {
    for (const l of t.lines.filter((x) => x.off && x.bad).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 2)) {
      out.push({
        level: 'bad',
        title: `${l.label} is heading ${short(Math.abs(l.diff))} ${l.more ? 'under' : 'over'} this year's target`,
        detail: `Outlook ${short(l.outlook)} against ${short(l.target)}.`,
        tab: 'spending',
      });
    }
  }

  const s = spendVsIncome(ds.spend_track, ds.spend_grid, cfg, ledger.lastActual);
  if (s?.target && s.thisYear && s.thisYear.average > s.target * 1.1) {
    out.push({
      level: 'warn',
      title: `${s.thisYear.year} spending averages ${short(s.thisYear.average)} a month, ${pct(s.thisYear.average / s.target - 1)} over the ${short(s.target)} target`,
      tab: 'spending',
    });
  }

  if (safe && seen) {
    for (const [k, what] of [['none', 'no more work'], ['part', 'part-time only']] as const) {
      const now = safe[k], was = seen[k];
      if (now === was) continue;
      const worse = now == null || (was != null && now > was);
      out.push({
        level: worse ? 'warn' : 'info',
        title: `Earliest safe job-loss age (${what}) ${now == null ? 'is now past the last age shown' : was == null ? `is now ${now}` : `moved from ${was} to ${now}`}`,
        detail: 'With the job-loss section at its usual settings.',
        tab: 'future',
      });
    }
  }

  const holdings = readHoldings(ds.holdings);
  const newest = Math.max(...holdings.map((h) => time(h.date)).filter(Number.isFinite));
  const staleDays = toNumber(cfg.settings.holdings_stale_days);
  if (Number.isFinite(newest)) {
    const days = (today.getTime() - newest) / 864e5;
    if (days > (Number.isFinite(staleDays) ? staleDays : 45)) {
      const d = new Date(newest);
      out.push({
        level: 'warn',
        title: 'Holdings values are out of date',
        detail: `The newest is from ${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${Math.round(days)} days ago.`,
        tab: 'investments',
      });
    }
  }

  const over = flags(exposures(holdings, limits ?? limitDefaults(cfg), cfg));
  if (over.length) {
    const w = over[0];
    out.push({
      level: 'warn',
      title: `${w.kind === 'company' ? w.name : `${w.name} (${w.kind})`} is ${pct(w.share)} of your investments, over your ${pct(w.limit)} limit`,
      detail: over.length > 1 ? `${over.length - 1} more over the limit. See Investments → Risk.` : 'See Investments → Risk.',
      tab: 'investments',
    });
  }

  const d = drift(holdings, cfg);
  if (d?.drifted.length) {
    const worst = [...d.drifted].sort((a, b) => Math.abs(b.off) - Math.abs(a.off))[0];
    const pts = (x: number) => `${Math.round(Math.abs(x) * 100)} points`;
    out.push({
      level: 'warn',
      title: `${worst.assetClass} is ${pts(worst.off)} ${worst.off > 0 ? 'over' : 'under'} your target mix`,
      detail: Number.isFinite(d.newMoney) && d.newMoney > 0
        ? `${pct(worst.share)} against ${pct(worst.target)}. Rebalance, or put the next ${short(d.newMoney)} of new money where it's short.`
        : `${pct(worst.share)} against ${pct(worst.target)}.`,
      tab: 'investments',
    });
  }

  const subs = findSubscriptions(bankTransactions(ledger), { ignore: listSetting(cfg, 'subscription_ignore') });
  const risen = subs?.rises.filter((x) => x.kind === 'subscription') ?? [];
  if (risen.length) {
    out.push({
      level: 'info',
      title: risen.length === 1
        ? `${risen[0].merchant} went up ${pct1(risen[0].rise!)} to ${short(risen[0].amount)} a ${risen[0].cadence === 'yearly' ? 'year' : 'month'}`
        : `${risen.length} subscriptions went up in price`,
      detail: risen.length > 1 ? risen.slice(0, 3).map((x) => `${x.merchant} +${pct1(x.rise!)}`).join(', ') : undefined,
      tab: 'spending',
    });
  }
  return out;
}

/** Up to three short insights: spending against the plan, the bridge to locked savings, the pension and cost stress. */
export function worthALook(ledger: Ledger, plan: Plan | null, ref: Reference): Insight[] {
  if (!plan) return [];
  const cfg = ledger.data.config;
  const out: Insight[] = [];
  const model = modelCompare(ledger, plan);
  const modelFrom = ledger.years.length ? Math.max(...ledger.years.map((y) => y.year)) + 1 : 0;
  const check = planCheck(plan, cfg, ref, { spendGap: model?.recentGap ?? null, modelFrom });
  const c = (k: string) => check.cases.find((x) => x.key === k)?.outcome;
  const ends = (o: NonNullable<ReturnType<typeof c>>) => (o.runsOut != null ? `runs out at ${o.runsOut}` : `leaves ${short(o.atEnd)} at ${o.endAge}`);

  if (model?.recentGap != null) {
    const g = model.recentGap, noInh = c('noinherit');
    out.push({
      title: 'Spending against the plan',
      text: `Over ${model.recentYears.join(', ')} you spent ${short(Math.abs(g))} a year ${g > 0 ? 'more' : 'less'} than the plan's spending model.${noInh ? ` Without inheritances the plan ${ends(noInh)}.` : ''}`,
      tab: 'spending',
    });
  }

  const last = ledger.lastActual;
  const bal = last ? balanceAt(ledger, last) : null;
  if (check.bridgeYears > 0 && bal && bal.total > 0) {
    const reach = bal.total - bal.locked;
    const firstPart = plan.years.find((y) => y.age === plan.partAge);
    out.push({
      title: `The bridge to ${check.lockedAge}`,
      text: `From part-time at ${plan.partAge} there are ${check.bridgeYears} years before locked savings open at ${check.lockedAge}. Today ${pct(bal.locked / bal.total)} of your investments is locked; you can reach ${short(reach)}${firstPart ? `, against about ${short(firstPart.expenses)} a year of planned spending then` : ''}.`,
      tab: 'future',
    });
  }

  const pension = c('pension'), costs = c('costs'), base = c('asis');
  if (base && (pension || costs)) {
    const bits: string[] = [];
    const planning = first(ref.num('pension_age_plan'), toNumber(cfg.settings.pension_planning_age));
    if (pension) bits.push(`the pension from ${planning} instead of ${plan.pensionAge} ${pension.atEnd >= base.atEnd ? 'adds' : 'takes off'} ${short(Math.abs(pension.atEnd - base.atEnd))} by ${base.endAge}`);
    if (costs) bits.push(`costs rising ${pct1(first(ref.num('cost_stress'), 0.015))} a year faster would ${costs.runsOut != null ? `run it out at ${costs.runsOut}` : `leave ${short(costs.atEnd)} at ${costs.endAge}`}`);
    out.push({ title: 'Pension and cost stress', text: `On the plan's own terms, ${bits.join('; ')}.`, tab: 'future' });
  }
  return out.slice(0, 3);
}
