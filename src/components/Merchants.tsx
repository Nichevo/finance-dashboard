import { useMemo, useState } from 'react';
import type { AppConfig } from '../config/appConfig';
import type { Fmt } from '../format';
import { change } from '../format';
import type { MerchantRow, Txn, TxnWindow } from '../model/merchants';
import { merchantTable } from '../model/merchants';

type SortKey = 'total' | 'change' | 'name';

/** Merchants for some sheet columns, with search and sort, against the period before. */
export function Merchants({ txns, columns, win, cfg, fmt, nowLabel, wasLabel, earlierLabels = [], sheetTotal }: {
  txns: Txn[];
  columns: string[];
  win: TxnWindow;
  cfg: AppConfig;
  fmt: Fmt;
  nowLabel: string;
  wasLabel: string;
  /** Labels for older columns to show (wide screens); empty hides them. */
  earlierLabels?: string[];
  /** The sheet's total for the columns that have bank categories, when the period is all actual months. */
  sheetTotal?: number;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('total');
  const [all, setAll] = useState(false);
  const rows = useMemo(() => merchantTable(txns, new Set(columns), win), [txns, columns, win]);
  const mapped = useMemo(() => new Set(cfg.bankCategories.map((b) => b.column)), [cfg]);
  const hasMapped = columns.some((c) => mapped.has(c));

  if (!hasMapped) {
    return <p className="muted small">None of these columns are linked to bank categories yet (add "bankcat" rows in AppConfig).</p>;
  }
  const q = query.trim().toLowerCase();
  const shown = rows
    .filter((r) => !q || r.merchant.toLowerCase().includes(q) || r.description.toLowerCase().includes(q))
    .sort(sorter(sort));
  const list = all || q ? shown : shown.slice(0, 20);
  const bankSum = rows.reduce((s, r) => s + r.total, 0);
  const gap = sheetTotal != null ? sheetTotal - bankSum : null;
  const multi = columns.length > 1;
  const older = earlierLabels.slice(0, win.earlier.length);
  const blank = older.map((_, i) => <span key={`b${i}`} role="cell" />);

  return (
    <div className="merchants">
      <div className="controls-row">
        <label className="select grow">
          <span>Search merchants</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or description" />
        </label>
        <div className="select">
          <span>Sort by</span>
          <div className="segmented" role="group" aria-label="Sort merchants by">
            <button aria-pressed={sort === 'total'} onClick={() => setSort('total')}>Total</button>
            <button aria-pressed={sort === 'change'} onClick={() => setSort('change')}>Change</button>
            <button aria-pressed={sort === 'name'} onClick={() => setSort('name')}>Name</button>
          </div>
        </div>
      </div>
      <div className="mtable" role="table" style={older.length ? { gridTemplateColumns: `minmax(160px, 1fr) auto auto auto ${older.map(() => 'auto').join(' ')} 56px`, maxWidth: 760 + older.length * 90 } : undefined}>
        <div className="mrow mhead" role="row">
          <span role="columnheader">Merchant</span>
          <span role="columnheader" className="num wide-only">Payments</span>
          <span role="columnheader" className="num">{nowLabel}</span>
          <span role="columnheader" className="num">{wasLabel}</span>
          {older.map((l) => <span key={l} role="columnheader" className="num">{l}</span>)}
          <span role="columnheader" className="num" />
        </div>
        {list.map((r) => {
          const c = change(r.total, r.was || null);
          const cls = c == null || Math.abs(c) < 0.005 ? 'neutral' : c > 0 ? 'bad' : 'good';
          return (
            <div className="mrow" role="row" key={r.merchant}>
              <span role="cell" className="mname">
                {r.merchant}
                {(multi || r.total === 0) && (
                  <small>{multi ? cfg.fields[r.column]?.label ?? r.column : ''}{multi && r.total === 0 ? ' · ' : ''}{r.total === 0 ? 'stopped' : ''}</small>
                )}
              </span>
              <span role="cell" className="num wide-only">{r.count || ''}</span>
              <span role="cell" className="num">{fmt.money(r.total)}</span>
              <span role="cell" className="num muted">{r.was ? fmt.money(r.was) : '–'}</span>
              {older.map((_, i) => <span key={i} role="cell" className="num muted">{r.earlier[i] ? fmt.money(r.earlier[i]) : '–'}</span>)}
              <span role="cell" className={`num ${cls}`}>{c == null ? (r.was ? '' : 'new') : fmt.pct(c, true)}</span>
            </div>
          );
        })}
        <div className="mrow bold" role="row">
          <span role="cell">From the bank tables</span>
          <span role="cell" className="num wide-only" />
          <span role="cell" className="num">{fmt.money(bankSum)}</span>
          <span role="cell" className="num muted">{fmt.money(rows.reduce((s, r) => s + r.was, 0))}</span>
          {older.map((_, i) => <span key={i} role="cell" className="num muted">{fmt.money(rows.reduce((s, r) => s + r.earlier[i], 0))}</span>)}
          <span role="cell" />
        </div>
        {gap != null && Math.abs(gap) >= 1 && (
          <div className="mrow" role="row">
            <span role="cell" className="mname">Not found in bank tables<small>Sheet total {fmt.money(sheetTotal!)}, e.g. cash or other accounts</small></span>
            <span role="cell" className="num wide-only" />
            <span role="cell" className="num">{fmt.money(gap)}</span>
            <span role="cell" />
            {blank}
            <span role="cell" />
          </div>
        )}
      </div>
      {!q && shown.length > 20 && (
        <button className="ghost small" onClick={() => setAll(!all)}>{all ? 'Show top 20' : `Show all ${shown.length}`}</button>
      )}
      {q && shown.length === 0 && <p className="muted small">No merchant matches "{query}".</p>}
    </div>
  );
}

function sorter(sort: SortKey): (a: MerchantRow, b: MerchantRow) => number {
  if (sort === 'name') return (a, b) => a.merchant.localeCompare(b.merchant);
  if (sort === 'change') return (a, b) => b.total - b.was - (a.total - a.was);
  return (a, b) => b.total - a.total || b.was - a.was;
}
