/**
 * Money flow for one period: where the money came from and where it went.
 *
 * Pure function of (config, getter). The getter returns a field's total for
 * the period (a year row, or a sum of month rows). In and out always balance:
 * any negative piece (a refund, selling investments, spending more than you
 * earned) moves to the other side instead of being dropped.
 */
import type { AppConfig } from '../config/appConfig';
import { evalFormula } from './formula';
import type { Txn } from './merchants';

export type FlowGroup = 'need' | 'want' | 'mixed' | 'income' | 'hub' | 'saving' | 'spending' | 'neutral';

export interface FlowNode {
  id: string;
  label: string;
  value: number;
  /** 0 sources, 1 money in, 2 uses, 3 categories, 4 column breakdown. */
  col: number;
  group: FlowGroup;
  /** Category key, for categories and their breakdown. */
  category?: string;
}

export interface FlowLink {
  from: string;
  to: string;
  value: number;
}

export interface FlowTotals {
  income: number;
  moneyIn: number;
  spending: number;
  investing: number;
  principal: number;
  leftover: number;
  /** Investing plus mortgage principal, as the sheet counts it. */
  investedTotal: number;
  expenses: number;
}

export interface Flow {
  nodes: FlowNode[];
  links: FlowLink[];
  totals: FlowTotals;
}

/** Field keys the flow relies on; set them up as "field" rows in AppConfig. */
export const FLOW_KEYS = {
  income: 'income_total',
  investTotal: 'invest_total',
  investNet: 'invest_net',
  expenses: 'expenses_total',
} as const;

function groupOf(code: string, fallback: FlowGroup): FlowGroup {
  if (code === 'need' || code.startsWith('n')) return 'need';
  if (code === 'want' || code.startsWith('w')) return 'want';
  if (code === 'mixed') return 'mixed';
  return fallback;
}

export interface FlowOptions {
  /** Add a fifth column that splits each category into its sheet columns, or into merchants. */
  details?: boolean | 'merchants';
  /** For merchants: the bank transactions and which of them fall in the period. */
  txns?: Txn[];
  inPeriod?: (t: Txn) => boolean;
  /** Merchants shown per category before the rest are grouped (default 6). */
  top?: number;
}

export function categoryValues(cfg: AppConfig, get: (key: string) => number): { key: string; label: string; value: number; group: FlowGroup }[] {
  const ev = (f: string) => evalFormula(f, get);
  const expenses = get(FLOW_KEYS.expenses);
  const raw = cfg.categories.map((c) => ({ c, v: ev(c.formula) }));
  const namedSum = raw.filter((x) => !x.c.capped).reduce((s, x) => s + x.v, 0);
  let room = Math.max(0, expenses - namedSum);
  const cats = raw.map(({ c, v }) => {
    let value = v;
    if (c.capped && value > 0) {
      value = Math.min(value, room);
      room -= value;
    }
    return { key: c.key, label: c.label, value, group: groupOf(c.group, 'mixed') };
  });
  const other = expenses - cats.reduce((s, c) => s + c.value, 0);
  if (Math.abs(other) >= 0.5) cats.push({ key: '_other', label: 'Other spending', value: other, group: 'mixed' });
  return cats;
}

export function buildFlow(cfg: AppConfig, get: (key: string) => number, opts: FlowOptions = {}): Flow {
  const small = Number(cfg.settings.small_band) || 0;
  const ev = (f: string) => evalFormula(f, get);
  const income = get(FLOW_KEYS.income);
  const investTotal = get(FLOW_KEYS.investTotal);
  const investNet = get(FLOW_KEYS.investNet);
  const expenses = get(FLOW_KEYS.expenses);

  const ins: FlowNode[] = [];
  const uses: FlowNode[] = [];
  let adjust = 0;
  let srcSum = 0;
  for (const s of cfg.sources) {
    const v = ev(s.formula);
    srcSum += v;
    if (v > 0) ins.push({ id: `src:${s.key}`, label: s.label, value: v, col: 0, group: 'income' });
    else adjust -= v;
  }
  const otherIncome = income - srcSum;
  if (otherIncome >= 0.5) ins.push({ id: 'src:_other', label: cfg.sources.length ? 'Other income' : 'Income', value: otherIncome, col: 0, group: 'income' });
  else if (otherIncome < 0) adjust -= otherIncome;

  const principal = investTotal - investNet;
  const leftover = income - investTotal - expenses;
  if (investNet < 0) ins.push({ id: 'src:_sold', label: 'Sold investments', value: -investNet, col: 0, group: 'saving' });
  if (principal < 0) ins.push({ id: 'src:_borrowed', label: 'Borrowed against the house', value: -principal, col: 0, group: 'neutral' });

  const cats = categoryValues(cfg, get);
  const refunds = cats.filter((c) => c.value < 0).reduce((s, c) => s - c.value, 0);
  if (refunds > 0) ins.push({ id: 'src:_refunds', label: 'Refunds and sales', value: refunds, col: 0, group: 'neutral' });
  if (leftover < 0) ins.push({ id: 'src:_drawn', label: 'Drawn from savings', value: -leftover, col: 0, group: 'saving' });

  const positive = cats.filter((c) => c.value > 0);
  const spending = positive.reduce((s, c) => s + c.value, 0);
  if (spending > 0) uses.push({ id: 'use:spending', label: 'Spending', value: spending, col: 2, group: 'spending' });
  if (adjust > 0) uses.push({ id: 'use:adjust', label: 'Tax and income adjustments', value: adjust, col: 2, group: 'neutral' });
  if (investNet > 0) uses.push({ id: 'use:investing', label: 'Investing', value: investNet, col: 2, group: 'saving' });
  if (principal > 0) uses.push({ id: 'use:principal', label: 'Mortgage principal', value: principal, col: 2, group: 'saving' });
  if (leftover > 0) uses.push({ id: 'use:leftover', label: 'Left over', value: leftover, col: 2, group: 'saving' });

  const moneyIn = ins.reduce((s, n) => s + n.value, 0);
  const hub: FlowNode = { id: 'hub', label: 'Money in', value: moneyIn, col: 1, group: 'hub' };
  const catNodes: FlowNode[] = positive
    .sort((a, b) => b.value - a.value)
    .map((c) => ({ id: `cat:${c.key}`, label: c.label, value: c.value, col: 3, group: c.group, category: c.key }));

  const links: FlowLink[] = [
    ...ins.map((n) => ({ from: n.id, to: 'hub', value: n.value })),
    ...uses.map((n) => ({ from: 'hub', to: n.id, value: n.value })),
    ...catNodes.map((n) => ({ from: 'use:spending', to: n.id, value: n.value })),
  ];

  const detailNodes: FlowNode[] = [];
  if (opts.details === 'merchants') {
    const top = opts.top ?? 6;
    const inPeriod = opts.inPeriod ?? (() => false);
    for (const cat of catNodes) {
      const by = new Map<string, number>();
      for (const t of opts.txns ?? []) if (t.category === cat.category && inPeriod(t)) by.set(t.merchant, (by.get(t.merchant) ?? 0) + t.amount);
      const all = [...by.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
      const sum = all.reduce((s, [, v]) => s + v, 0);
      const scale = sum > cat.value ? cat.value / sum : 1;
      const shown = all.slice(0, top).map(([name, v]) => ({ id: `mer:${cat.category}:${name}`, label: name, value: v * scale }));
      const rest = cat.value - shown.reduce((s, m) => s + m.value, 0);
      if (rest >= Math.max(small, 0.5)) shown.push({ id: `mer:${cat.category}:_other`, label: shown.length ? `Other ${cat.label.toLowerCase()}` : `${cat.label} (no bank detail)`, value: rest });
      for (const m of shown) {
        if (m.value < small) continue;
        detailNodes.push({ ...m, col: 4, group: cat.group, category: cat.category });
        links.push({ from: cat.id, to: m.id, value: m.value });
      }
    }
  } else if (opts.details) {
    const fields = Object.values(cfg.fields);
    for (const cat of catNodes) {
      const parts = fields
        .filter((f) => f.parent === cat.category)
        .map((f) => ({ id: `col:${f.key}`, label: f.label, value: get(f.key), group: groupOf(f.group, cat.group) }))
        .filter((p) => p.value > 0);
      const sum = parts.reduce((s, p) => s + p.value, 0);
      const scale = sum > cat.value ? cat.value / sum : 1;
      const rest = cat.value - sum * scale;
      if (parts.length && rest > 0) parts.push({ id: `col:_other_${cat.category}`, label: `Other ${cat.label.toLowerCase()}`, value: rest, group: cat.group });
      for (const p of parts.sort((a, b) => b.value - a.value)) {
        const v = p.value * (p.id.startsWith('col:_other_') ? 1 : scale);
        if (v < small) continue;
        detailNodes.push({ id: p.id, label: p.label, value: v, col: 4, group: p.group, category: cat.category });
        links.push({ from: cat.id, to: p.id, value: v });
      }
    }
  }

  return {
    nodes: [...ins, hub, ...uses, ...catNodes, ...detailNodes],
    links,
    totals: {
      income,
      moneyIn,
      spending,
      investing: investNet,
      principal,
      leftover,
      investedTotal: investTotal,
      expenses,
    },
  };
}

/** Just the spending side of a flow: spending, its categories and their breakdown. */
export function spendingOnly(flow: Flow): Flow {
  const nodes = flow.nodes.filter((n) => n.id === 'use:spending' || n.col >= 3);
  const ids = new Set(nodes.map((n) => n.id));
  return { nodes, links: flow.links.filter((l) => ids.has(l.from) && ids.has(l.to)), totals: flow.totals };
}
