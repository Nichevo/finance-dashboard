import { useEffect, useRef, useState } from 'react';
import { niceTicks } from '../charts/ticks';

export interface Line {
  key: string;
  label: string;
  values: number[];
  colour: string;
  dashed?: boolean;
  bold?: boolean;
  /** Fills it down to these values, for parts that stand on top of each other. */
  from?: number[];
  /** What the legend says, when that isn't where the line is. */
  says?: number[];
}

/** A numbered event marker at one x index; `text` shows in the legend when that point is hovered or tapped. */
export interface ChartMarker {
  i: number;
  n: number;
  text: string;
  tone?: 'good' | 'bad';
}

/** A small dependency-free line chart, drawn at its real width so text stays readable. */
export function LineChart({ dates, lines, fmtY, height = 240, zero, label, xFormat, xEvery, xTick, defaultAt, futureFrom, markers, onMarker }: {
  dates: string[];
  lines: Line[];
  fmtY: (n: number) => string;
  height?: number;
  /** Draw a stronger line at this value (e.g. 0 or 100). */
  zero?: number;
  label: string;
  /** For non-date x values (e.g. ages): how to show one, and label every nth. */
  xFormat?: (d: string) => string;
  xEvery?: number;
  /** With xEvery: the axis label for an x value (default the value itself). */
  xTick?: (d: string) => string;
  /** Index the legend shows when not hovering (default the last). */
  defaultAt?: number;
  /** Index from which every line is a projection: drawn dashed after it, with a "Now" marker. */
  futureFrom?: number;
  /** Numbered event markers along the top. */
  markers?: ChartMarker[];
  /** Called with a marker's number when it is tapped. */
  onMarker?: (n: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(360);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setW(Math.max(260, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (!dates.length || !lines.length) return null;
  const padL = 52, padR = 12, padB = 24, H = height;
  // Markers too close to the one before go on a second row (then back to the first).
  const plotW = W - padL - padR;
  const rowOf: number[] = [];
  (markers ?? []).forEach((m, k, a) => {
    const near = k > 0 && (plotW * (m.i - a[k - 1].i)) / Math.max(1, dates.length - 1) < 18;
    rowOf.push(near ? 1 - rowOf[k - 1] : 0);
  });
  const padT = !markers?.length ? 10 : rowOf.includes(1) ? 44 : 26;
  const all = lines.flatMap((l) => [...l.values, ...(l.from ?? [])].filter(Number.isFinite));
  let lo = Math.min(...all, zero ?? Infinity), hi = Math.max(...all, zero ?? -Infinity);
  if (hi === lo) { hi += 1; lo -= 1; }
  const span = hi - lo;
  lo -= span * 0.05; hi += span * 0.05;
  const x = (i: number) => padL + ((W - padL - padR) * i) / Math.max(1, dates.length - 1);
  const y = (v: number) => padT + (H - padT - padB) * (1 - (v - lo) / (hi - lo));
  const ticks = niceTicks(lo, hi, fmtY);
  const years = (xEvery
    ? dates.map((d, i) => [xTick ? xTick(d) : d, i] as const).filter(([, i]) => i % xEvery === 0)
    : dates.map((d, i) => [d.slice(0, 4), i] as const).filter(([yr], i, a) => i === 0 || a[i - 1][0] !== yr))
    // Going back from the last one, drop a label that would sit on top of the one after it (e.g. a part year at the start).
    .reduceRight<(readonly [string, number])[]>((kept, l) => (kept.length && x(kept[0][1]) - x(l[1]) < 34 ? kept : [l, ...kept]), []);
  const path = (v: number[]) => v.map((n, i) => (Number.isFinite(n) ? `${i && Number.isFinite(v[i - 1]) ? 'L' : 'M'}${x(i).toFixed(1)},${y(n).toFixed(1)}` : '')).join('');
  const area = (l: Line) => {
    const there = l.values.flatMap((v, i) => (Number.isFinite(v) && Number.isFinite(l.from![i]) ? [i] : []));
    return `M${[...there.map((i) => [i, l.values[i]]), ...there.reverse().map((i) => [i, l.from![i]])].map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('L')}Z`;
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - padL) / (W - padL - padR)) * (dates.length - 1));
    setHover(Math.max(0, Math.min(dates.length - 1, i)));
  };
  const at = hover ?? Math.min(dates.length - 1, Math.max(0, defaultAt ?? dates.length - 1));
  return (
    <div ref={box} className="linechart">
      <svg width={W} height={H} role="img" aria-label={label} onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
        {lines.map((l) => l.from && <path key={l.key} d={area(l)} style={{ fill: l.colour, opacity: 0.22 }} />)}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} style={{ stroke: 'var(--grid)' }} />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" className="axis">{fmtY(t)}</text>
          </g>
        ))}
        {zero != null && <line x1={padL} x2={W - padR} y1={y(zero)} y2={y(zero)} style={{ stroke: 'var(--muted)', strokeDasharray: '2 3' }} />}
        {years.map(([yr, i]) => <text key={yr} x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : 'middle'} className="axis">{yr}</text>)}
        {futureFrom != null && futureFrom > 0 && <line x1={x(futureFrom)} x2={x(futureFrom)} y1={padT} y2={H - padB} style={{ stroke: 'var(--grid)', strokeDasharray: '2 3' }} />}
        {lines.map((l) => {
          const style = { fill: 'none', stroke: l.colour, strokeWidth: l.bold ? 2.5 : 1.6 };
          if (futureFrom == null) return <path key={l.key} d={path(l.values)} style={{ ...style, strokeDasharray: l.dashed ? '5 4' : undefined }} />;
          const past = l.values.map((v, i) => (i <= futureFrom ? v : NaN));
          const ahead = l.values.map((v, i) => (i >= futureFrom ? v : NaN));
          return (
            <g key={l.key}>
              <path d={path(past)} style={style} />
              <path d={path(ahead)} style={{ ...style, strokeDasharray: '5 4' }} />
            </g>
          );
        })}
        {markers?.map((m, k) => (
          <g key={m.n} className={`marker${m.tone ? ` ${m.tone}` : ''}`} onPointerDown={() => onMarker?.(m.n)} style={{ cursor: onMarker ? 'pointer' : undefined }}>
            <line x1={x(m.i)} x2={x(m.i)} y1={19 + rowOf[k] * 18} y2={H - padB} style={{ stroke: 'var(--grid)', strokeDasharray: '1 3' }} />
            <circle cx={x(m.i)} cy={10 + rowOf[k] * 18} r={8} />
            <text x={x(m.i)} y={13.5 + rowOf[k] * 18} textAnchor="middle">{m.n}</text>
            <title>{m.text}</title>
          </g>
        ))}
        {hover != null && <line x1={x(at)} x2={x(at)} y1={padT} y2={H - padB} style={{ stroke: 'var(--muted)' }} />}
      </svg>
      <div className="legend">
        <span className="muted small">{xFormat ? xFormat(dates[at]) : dates[at]}</span>
        {lines.map((l) => (
          <span key={l.key}><i style={{ background: l.colour }} />{l.label}: <strong>{Number.isFinite((l.says ?? l.values)[at]) ? fmtY((l.says ?? l.values)[at]) : '–'}</strong></span>
        ))}
      </div>
      {hover != null && markers?.filter((m) => Math.abs(m.i - at) <= Math.max(1, Math.round(dates.length / 80))).map((m) => (
        <p key={m.n} className="marker-note small"><b>{m.n}</b> {m.text}</p>
      ))}
    </div>
  );
}
