/** Names that look like another one, for someone who typed it a little differently. */
import { norm } from '../../../src/data/load';

const plain = (text: string) => ` ${norm(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** The part of two lists that they have in common, from 0 to 1. */
function inCommon(a: string[], b: string[]): number {
  const left = [...b];
  const both = a.filter((x) => {
    const at = left.indexOf(x);
    return at >= 0 && left.splice(at, 1).length > 0;
  }).length;
  return (2 * both) / Math.max(1, a.length + b.length);
}

/** How much two names are alike, from 0 to 1: the pairs of letters that they have in common, and the letters for those that stand the other way round. */
export function likeness(a: string, b: string): number {
  const [x, y] = [plain(a), plain(b)];
  const pairs = (t: string) => Array.from({ length: t.length - 1 }, (_, i) => t.slice(i, i + 2));
  return (inCommon(pairs(x), pairs(y)) + inCommon([...x.trim()], [...y.trim()])) / 2;
}

/** Less alike than this is something else. */
const ALIKE = 0.52;
/** So much less alike than the best one isn't worth asking about. */
const BEHIND = 0.15;

/** The ones that are most like it, with the best one first. */
export function nearest(name: string, all: string[], n = 3): string[] {
  const near = [...new Set(all)].filter((a) => a.trim() && a !== name).map((a) => ({ a, is: likeness(name, a) })).filter((x) => x.is >= ALIKE).sort((x, y) => y.is - x.is);
  return near.filter((x) => x.is >= near[0].is - BEHIND).slice(0, n).map((x) => x.a);
}
