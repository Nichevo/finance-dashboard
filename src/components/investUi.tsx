/** Small pieces shared by the Investments sections. */
import type { ReactNode } from 'react';

export const COLOURS = ['var(--accent)', 'var(--want)', 'var(--need)', 'var(--mixed)', 'var(--bad)', 'var(--hub)'];

export const p1 = (x: number | null | undefined, signed = false) =>
  x == null || !Number.isFinite(x) ? '–' : `${signed && x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`;

export const pts = (x: number | null | undefined) =>
  x == null || !Number.isFinite(x) ? '–' : `${x > 0 ? '+' : x < 0 ? '−' : '±'}${Math.abs(x * 100).toFixed(1)} pts`;

export const nice = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return y && m ? new Date(Date.UTC(y, m - 1, day || 1)).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : d;
};

export function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <span className="tile-value">{value}</span>
      {sub && <span className={`tile-sub ${tone ?? 'neutral'}`}>{sub}</span>}
    </div>
  );
}

export function Diverging({ value, max }: { value: number; max: number }) {
  const w = Math.min(50, (Math.abs(value) / max) * 50);
  return (
    <span className="bar-track" aria-hidden="true">
      <span className="bar-mid" style={{ left: '50%' }} />
      <span className="bar-fill" style={{ left: value >= 0 ? '50%' : `${50 - w}%`, width: `${w}%`, background: value >= 0 ? 'var(--good)' : 'var(--bad)' }} />
    </span>
  );
}

export function Bar({ value, max }: { value: number; max: number }) {
  return (
    <span className="bar-track" aria-hidden="true">
      <span className="bar-fill" style={{ left: 0, width: `${Math.max(0, Math.min(100, (value / max) * 100))}%`, background: 'var(--accent)' }} />
    </span>
  );
}

/** A grid table: first column wide, the rest numbers unless told otherwise. */
export function Table({ head, rows, text = [], first = 'minmax(140px,1fr)' }: {
  head: ReactNode[];
  rows: { key: string; cells: ReactNode[]; bold?: boolean; tones?: (string | undefined)[] }[];
  /** Column numbers (from 0) that hold text rather than numbers. */
  text?: number[];
  first?: string;
}) {
  const cls = (i: number) => (i === 0 || text.includes(i) ? 'mname' : 'num');
  return (
    <div className="hscroll">
      <div className="ytable" style={{ gridTemplateColumns: [first, ...head.slice(1).map((_, i) => (text.includes(i + 1) ? 'minmax(140px,1.5fr)' : 'auto'))].join(' ') }} role="table">
        <div className="mrow mhead" role="row">
          {head.map((h, i) => <span key={i} role="columnheader" className={cls(i)}>{h}</span>)}
        </div>
        {rows.map((r) => (
          <div key={r.key} className={`mrow${r.bold ? ' bold' : ''}`} role="row">
            {r.cells.map((c, i) => <span key={i} role="cell" className={`${cls(i)} ${r.tones?.[i] ?? ''}`}>{c}</span>)}
          </div>
        ))}
      </div>
    </div>
  );
}

export const tone = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? undefined : x >= 0 ? 'good' : 'bad');
