import { useEffect, useMemo, useRef, useState } from 'react';
import { layoutSankey } from '../charts/sankey';
import type { Fmt } from '../format';
import type { Flow, FlowGroup, FlowNode } from '../model/flow';

export type ColourMode = 'needs' | 'category';

const GROUP_VAR: Record<FlowGroup, string> = {
  need: 'var(--need)',
  want: 'var(--want)',
  mixed: 'var(--mixed)',
  income: 'var(--accent)',
  hub: 'var(--hub)',
  saving: 'var(--good)',
  spending: 'var(--spend)',
  neutral: 'var(--muted)',
};
export const CATEGORY_COLOURS = ['#0F6E8C', '#C27C0E', '#2F855A', '#8B5CF6', '#B42318', '#0E7490', '#A16207', '#4D7C0F', '#BE185D', '#475569'];

interface Props {
  flow: Flow;
  fmt: Fmt;
  mode: ColourMode;
  /** Change against the comparison period, by node id. */
  changes?: Map<string, number | null>;
  selected?: string | null;
  onSelect?: (node: FlowNode) => void;
  label: string;
}

export function Sankey({ flow, fmt, mode, changes, selected, onSelect, label }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth - 32));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // A flow may start part way (e.g. spending only), so columns count from the first one used.
  const first = Math.min(...flow.nodes.map((n) => n.col));
  const cols = Math.max(...flow.nodes.map((n) => n.col)) - first + 1;
  // Fill the card on wide screens; scroll sideways on phones.
  const width = Math.max(cols * 150, 560, Math.min(avail, cols * 260));
  const tallest = Math.max(...Array.from({ length: cols }, (_, c) => flow.nodes.filter((n) => n.col === c + first).length));
  const height = Math.max(380, tallest * 34);

  const catColour = useMemo(() => {
    const m = new Map<string, string>();
    flow.nodes.filter((n) => n.col === 3).forEach((n, i) => m.set(n.category!, CATEGORY_COLOURS[i % CATEGORY_COLOURS.length]));
    return m;
  }, [flow]);
  const colour = (n: FlowNode) =>
    mode === 'category' && n.category ? catColour.get(n.category)! : GROUP_VAR[n.group];

  const layout = useMemo(() => {
    const shifted = flow.nodes.map((n) => ({ ...n, col: n.col - first }));
    const l = layoutSankey(shifted, flow.links, { width: width - 130, height, minSpacing: 30 });
    const orig = new Map(flow.nodes.map((n) => [n.id, n]));
    return { ...l, nodes: l.nodes.map((x) => ({ ...x, node: orig.get(x.node.id)! })) };
  }, [flow, width, height, first]);
  const byId = new Map(layout.nodes.map((n) => [n.node.id, n]));

  return (
    <div className="sankey-scroll" ref={box}>
      <svg width={width} height={layout.height} viewBox={`0 0 ${width} ${layout.height}`} role="img" aria-label={label}>
        {layout.links.map(({ link, path }) => {
          const t = byId.get(link.to)!.node;
          const s = byId.get(link.from)!.node;
          const c = colour(t.id === 'hub' ? s : t);
          const dim = selected && link.to !== selected && link.from !== selected;
          return <path key={`${link.from}>${link.to}`} d={path} fill={c} opacity={dim ? 0.12 : 0.32} />;
        })}
        {layout.nodes.map(({ node, x, y, h }) => {
          const chg = changes?.get(node.id) ?? null;
          const upBad = node.col >= 3 || node.id === 'use:spending';
          const chgClass = chg == null || Math.abs(chg) < 0.005 ? 'neutral' : (chg > 0) !== upBad ? 'good' : 'bad';
          const ly = y + Math.min(h / 2, 28) + 1;
          const clickable = !!onSelect && node.col >= 3;
          return (
            <g
              key={node.id}
              className={clickable ? 'node clickable' : 'node'}
              onClick={clickable ? () => onSelect!(node) : undefined}
              role={clickable ? 'button' : undefined}
              tabIndex={clickable ? 0 : undefined}
              onKeyDown={clickable ? (e) => (e.key === 'Enter' || e.key === ' ') && onSelect!(node) : undefined}
            >
              <rect x={x} y={y} width={10} height={h} rx={2} fill={colour(node)} />
              <text x={x + 15} y={ly} className="node-label">{node.label}</text>
              <text x={x + 15} y={ly + 14} className={`node-sub ${chgClass}`}>
                {fmt.short(node.value)}{chg != null ? `  ${fmt.pct(chg, true)}` : ''}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
