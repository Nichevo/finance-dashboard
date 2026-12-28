import { useEffect, useRef, useState } from 'react';
import { niceTicks } from '../charts/ticks';

/** A bar for each month, and a line across it for what was expected. Drawn at its real width so text stays readable. */
export function MonthBars({ months, values, lines, names, fmt, xFormat, label, height = 170, colourOf, defaultAt, withAxis = true }: {
  /** Such as "2026-12". */
  months: string[];
  values: number[];
  /** What was expected in each month. NaN leaves it out. */
  lines?: number[];
  /** What the legend calls the bars and the lines. */
  names: [string, string?];
  fmt: (n: number) => string;
  xFormat: (month: string) => string;
  label: string;
  height?: number;
  colourOf?: (i: number) => string;
  /** The month that the legend is about when nobody points at one. */
  defaultAt?: number;
  /** The amounts beside it. */
  withAxis?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(360);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setW(Math.max(240, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (!months.length) return null;
  const [padL, padR, padT, padB, H] = [withAxis ? 52 : 4, 4, 8, 22, height];
  const all = [0, ...values, ...(lines ?? [])].filter(Number.isFinite);
  const [least, most] = [Math.min(...all), Math.max(...all)];
  const span = most - least || 1;
  const [lo, hi] = [least < 0 ? least - span * 0.05 : 0, most > 0 ? most + span * 0.05 : 0];
  const y = (v: number) => padT + (H - padT - padB) * (1 - (v - lo) / (hi - lo || 1));
  const each = (W - padL - padR) / months.length;
  const wide = Math.min(44, each * 0.7);
  const middle = (i: number) => padL + each * (i + 0.5);
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const i = Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - padL) / each);
    setHover(i >= 0 && i < months.length ? i : null);
  };
  const at = Math.max(0, Math.min(months.length - 1, hover ?? defaultAt ?? months.length - 1));
  const fill = (i: number) => colourOf?.(i) ?? 'var(--accent)';
  return (
    <div ref={box} className="linechart">
      <svg width={W} height={H} role="img" aria-label={label} onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
        {withAxis && niceTicks(lo, hi, fmt).map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} style={{ stroke: 'var(--grid)' }} />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" className="axis">{fmt(t)}</text>
          </g>
        ))}
        {hover != null && <rect x={middle(at) - each / 2} y={padT} width={each} height={H - padT - padB} style={{ fill: 'var(--grid)', opacity: 0.5 }} />}
        {values.map((v, i) => Number.isFinite(v) && (
          // Something so small that it wouldn't show still gets a line.
          <rect key={months[i]} x={middle(i) - wide / 2} width={wide} y={Math.min(y(v), y(0) - (v >= 0 ? 1.5 : 0))} height={Math.max(1.5, Math.abs(y(v) - y(0)))} rx={2} style={{ fill: fill(i) }} />
        ))}
        {lines?.map((v, i) => Number.isFinite(v) && <line key={months[i]} x1={middle(i) - wide / 2 - 3} x2={middle(i) + wide / 2 + 3} y1={y(v)} y2={y(v)} style={{ stroke: 'var(--text)', strokeWidth: 2.5 }} />)}
        {months.map((m, i) => <text key={m} x={middle(i)} y={H - 6} textAnchor="middle" className="axis">{'JFMAMJJASOND'[Number(m.slice(5, 7)) - 1]}</text>)}
      </svg>
      <div className="legend">
        <span className="muted small">{xFormat(months[at])}</span>
        <span><i style={{ background: fill(at) }} />{names[0]}: <strong>{Number.isFinite(values[at]) ? fmt(values[at]) : '–'}</strong></span>
        {lines && names[1] && <span><i style={{ background: 'var(--text)' }} />{names[1]}: <strong>{Number.isFinite(lines[at]) ? fmt(lines[at]) : '–'}</strong></span>}
      </div>
    </div>
  );
}
