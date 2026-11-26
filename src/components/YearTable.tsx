import { useEffect, useRef } from 'react';

/** A table with periods (years or half years) as columns, oldest on the left, and an optional change row under each figure. */

export interface YearRow {
  label: string;
  values: (number | null | undefined)[];
  fmt: (n: number) => string;
  /** Change row underneath: 'pct' = % change, 'pts' = difference in percentage points (for ratios), none = no row. */
  change?: 'pct' | 'pts';
  /** Which way the change row is coloured green (default up; 'none' leaves it grey). */
  good?: 'up' | 'down' | 'none';
  /** Values drawn in red, e.g. losses. */
  bad?: (n: number) => boolean;
}

const ok = (n: number | null | undefined): n is number => n != null && Number.isFinite(n);

/** % change from a to b; when a is negative or zero a % change means little, so none is given. */
export function pctChange(a: number | null | undefined, b: number | null | undefined): number | null {
  return ok(a) && ok(b) && a > 0 ? b / a - 1 : null;
}

export function YearTable({ cols, rows, lag = 1, forecastFrom, label }: {
  cols: string[];
  rows: YearRow[];
  /** How many columns back the change compares with (2 for half years: the same half a year before). */
  lag?: number;
  /** Index of the first forecast column, if any. */
  forecastFrom?: number;
  label: string;
}) {
  // Start scrolled to the newest columns, on the right.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (box.current) box.current.scrollLeft = box.current.scrollWidth; }, [cols.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const fc = (i: number) => (forecastFrom != null && i >= forecastFrom ? 'fc' : undefined);
  const shown = rows.filter((r) => r.values.some(ok));
  if (!cols.length || !shown.length) return null;
  return (
    <div className="hscroll" ref={box}>
      <table className="ytable2" aria-label={label}>
        <thead>
          <tr><th />{cols.map((c, i) => <th key={c} className={fc(i)}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <RowPair key={r.label} r={r} lag={lag} fc={fc} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RowPair({ r, lag, fc }: { r: YearRow; lag: number; fc: (i: number) => string | undefined }) {
  const ch = (i: number) => {
    if (!r.change || i < lag) return null;
    const a = r.values[i - lag], b = r.values[i];
    if (r.change === 'pts') return ok(a) && ok(b) ? b - a : null;
    return pctChange(a, b);
  };
  return (
    <>
      <tr className="fig">
        <th scope="row">{r.label}</th>
        {r.values.map((v, i) => <td key={i} className={[fc(i), ok(v) && r.bad?.(v) ? 'bad' : ''].filter(Boolean).join(' ') || undefined}>{ok(v) ? r.fmt(v) : '–'}</td>)}
      </tr>
      {r.change && (
        <tr className="chg">
          <th scope="row">{r.change === 'pts' ? 'change, pts' : '% change'}</th>
          {r.values.map((_, i) => {
            const c = ch(i);
            const text = c == null ? '' : r.change === 'pts' ? `${c >= 0 ? '+' : '−'}${Math.abs(c * 100).toFixed(1)}` : `${c >= 0 ? '+' : '−'}${Math.abs(c * 100).toFixed(c !== 0 && Math.abs(c) < 0.1 ? 1 : 0)}%`;
            const tone = c == null || c === 0 || r.good === 'none' ? '' : (c > 0) === (r.good !== 'down') ? 'good' : 'bad';
            return <td key={i} className={[fc(i), tone].filter(Boolean).join(' ') || undefined}>{text}</td>;
          })}
        </tr>
      )}
    </>
  );
}
