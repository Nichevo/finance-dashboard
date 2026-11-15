/**
 * A small Sankey layout: nodes in fixed columns, heights proportional to
 * value, ribbons as filled cubic curves. No dependencies.
 */
export interface SankeyInput {
  id: string;
  value: number;
  col: number;
}

export interface SankeyNode<N> {
  node: N;
  x: number;
  y: number;
  h: number;
}

export interface SankeyLink<L> {
  link: L;
  path: string;
  width: number;
}

export interface SankeyLayout<N, L> {
  nodes: SankeyNode<N>[];
  links: SankeyLink<L>[];
  width: number;
  height: number;
}

export interface SankeyOptions {
  width: number;
  height: number;
  nodeWidth?: number;
  gap?: number;
  pad?: number;
  /** Minimum distance from one node's top to the next, so labels never overlap. */
  minSpacing?: number;
}

export function layoutSankey<N extends SankeyInput, L extends { from: string; to: string; value: number }>(
  nodes: N[],
  links: L[],
  { width, height, nodeWidth = 10, gap = 10, pad = 8, minSpacing = 0 }: SankeyOptions,
): SankeyLayout<N, L> {
  const cols = Math.max(1, ...nodes.map((n) => n.col + 1));
  const byCol: N[][] = Array.from({ length: cols }, () => []);
  nodes.forEach((n) => byCol[n.col].push(n));
  const step = cols > 1 ? (width - nodeWidth) / (cols - 1) : 0;

  let k = Infinity;
  for (const c of byCol) {
    const total = c.reduce((s, n) => s + Math.max(0, n.value), 0);
    if (total > 0) k = Math.min(k, (height - pad * 2 - gap * (c.length - 1)) / total);
  }
  if (!Number.isFinite(k) || k < 0) k = 0;

  let bottom = height;
  const placed = new Map<string, SankeyNode<N> & { out: number; inn: number }>();
  byCol.forEach((c, ci) => {
    let y = pad;
    for (const n of c) {
      const h = Math.max(1.5, n.value * k);
      placed.set(n.id, { node: n, x: ci * step, y, h, out: y, inn: y });
      y += Math.max(h + gap, minSpacing);
    }
    bottom = Math.max(bottom, y - gap + pad);
  });

  const order = (id: string) => placed.get(id)?.y ?? 0;
  const sorted = [...links]
    .filter((l) => placed.has(l.from) && placed.has(l.to) && l.value > 0)
    .sort((a, b) => order(a.from) - order(b.from) || order(a.to) - order(b.to));
  // Outgoing ribbons stack in target order; incoming ribbons stack in source order.
  const outOrder = [...sorted].sort((a, b) => order(a.from) - order(b.from) || order(a.to) - order(b.to));
  const outY = new Map<L, number>();
  for (const l of outOrder) {
    const s = placed.get(l.from)!;
    outY.set(l, s.out);
    s.out += l.value * k;
  }
  const outLinks = sorted.map((l) => {
    const s = placed.get(l.from)!;
    const t = placed.get(l.to)!;
    const w = l.value * k;
    const x0 = s.x + nodeWidth;
    const x1 = t.x;
    const xm = (x0 + x1) / 2;
    const y0 = outY.get(l)!;
    const y1 = t.inn;
    t.inn += w;
    const r = (n: number) => Math.round(n * 10) / 10;
    const path = `M${r(x0)} ${r(y0)}C${r(xm)} ${r(y0)} ${r(xm)} ${r(y1)} ${r(x1)} ${r(y1)}` +
      `L${r(x1)} ${r(y1 + w)}C${r(xm)} ${r(y1 + w)} ${r(xm)} ${r(y0 + w)} ${r(x0)} ${r(y0 + w)}Z`;
    return { link: l, path, width: w };
  });

  return {
    nodes: [...placed.values()].map(({ node, x, y, h }) => ({ node, x, y, h })),
    links: outLinks,
    width,
    height: Math.ceil(bottom),
  };
}
