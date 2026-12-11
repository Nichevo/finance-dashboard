/**
 * The Sectors tab's one table: every sector with its moves, trend against the S&P 500, look score
 * and your share against the world, in one row each, sortable by any column. Pure.
 */
import type { MarketMoves } from './markets';
import { marketMoves } from './markets';
import type { PriceHistory } from './price';
import type { SectorLook } from './lookScore';
import type { Leader, Sector } from './sectors';
import { SECTORS, SECTOR_INFO, ret } from './sectors';

export interface SectorRow {
  sector: Sector;
  fund: string;
  /** Today's or this week's move (fractions throughout). */
  now: number | null;
  m1: number | null;
  m3: number | null;
  y1: number | null;
  /** Points ahead of the S&P 500 over 3 months, and the trend word from the leaders table. */
  vs3: number | null;
  trend: Leader['trend'] | '';
  /** "Out of step" text when the sector split from the market unusually. */
  step: string;
  score: number | null;
  scored: number;
  best: string;
  /** Your share and the world index's share (fractions), null when unknown. */
  you: number | null;
  world: number | null;
}

export type SectorSort = 'now' | 'm1' | 'm3' | 'y1' | 'score' | 'mix' | 'name';
export const SECTOR_SORTS: { id: SectorSort; label: string }[] = [
  { id: 'now', label: 'Today' }, { id: 'm1', label: '1 month' }, { id: 'm3', label: '3 months' }, { id: 'y1', label: '1 year' }, { id: 'score', label: 'Look score' }, { id: 'mix', label: 'You vs world' },
];

export function sectorRows(input: {
  hs: Record<string, PriceHistory | null> | null;
  span: 'day' | 'week';
  leaders: Leader[];
  steps: Record<string, string>;
  looks: SectorLook[];
  you: Partial<Record<Sector, number>> | null;
  world: Partial<Record<Sector, number>>;
}): SectorRow[] {
  const wt = Object.values(input.world).reduce<number>((t, x) => t + (x ?? 0), 0) || 1;
  return SECTORS.map((s) => {
    const fund = SECTOR_INFO[s].fund;
    const h = input.hs?.[fund] ?? null;
    const mv: MarketMoves | null = h ? marketMoves(h) : null;
    const lead = input.leaders.find((l) => l.label === s);
    const look = input.looks.find((l) => l.sector === s);
    return {
      sector: s, fund,
      now: mv ? mv[input.span] : null, m1: mv?.month ?? null, m3: h ? ret(h, 91) : null, y1: mv?.year ?? null,
      vs3: lead?.m3 ?? null, trend: lead?.trend ?? '', step: input.steps[fund] ?? '',
      score: look ? look.average : null, scored: look?.count ?? 0, best: look?.best.name ?? '',
      you: input.you ? input.you[s] ?? 0 : null, world: (input.world[s] ?? 0) / wt,
    };
  });
}

/** Rows in order: biggest first for figures (you vs world by the gap), missing ones last; A to Z for names. */
export function sortRows(rows: SectorRow[], by: SectorSort): SectorRow[] {
  if (by === 'name') return [...rows].sort((a, b) => a.sector.localeCompare(b.sector));
  const v = (r: SectorRow): number | null => (by === 'mix' ? (r.you == null || r.world == null ? null : r.you - r.world) : r[by]);
  return [...rows].sort((a, b) => {
    const x = v(a), y = v(b);
    if (x == null && y == null) return a.sector.localeCompare(b.sector);
    if (x == null) return 1;
    if (y == null) return -1;
    return y - x;
  });
}
