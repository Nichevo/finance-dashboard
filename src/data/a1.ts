/** Small helpers for A1 notation (column letters and simple ranges). */

/** "A" -> 0, "Z" -> 25, "AA" -> 26. */
export function colToIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** 0 -> "A", 26 -> "AA". */
export function indexToCol(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Quotes a tab name for use in a range: Plan -> 'Plan', It's -> 'It''s'. */
export function quoteTab(tab: string): string {
  return `'${tab.replace(/'/g, "''")}'`;
}

export interface ParsedRange {
  tab: string;
  /** 0-based inclusive bounds; undefined means open-ended. */
  c0?: number;
  c1?: number;
  r0?: number;
  r1?: number;
}

/**
 * Parses the range shapes this app asks for:
 * 'Tab'!A:K, 'Tab'!A1:K500, 'Tab'!3:3, 'Tab'!HG:HG and 'Tab' (whole tab).
 */
export function parseRange(range: string): ParsedRange {
  const m = range.match(/^(?:'((?:[^']|'')*)'|([^!]+))(?:!(.*))?$/);
  if (!m) throw new Error(`Bad range: ${range}`);
  const tab = (m[1] ?? m[2]).replace(/''/g, "'");
  const ref = m[3];
  if (!ref) return { tab };
  const [a, b = a] = ref.split(':');
  const part = (p: string) => {
    const mm = p.match(/^([A-Za-z]*)(\d*)$/);
    if (!mm) throw new Error(`Bad range: ${range}`);
    return { c: mm[1] ? colToIndex(mm[1]) : undefined, r: mm[2] ? Number(mm[2]) - 1 : undefined };
  };
  const pa = part(a);
  const pb = part(b);
  return { tab, c0: pa.c, c1: pb.c, r0: pa.r, r1: pb.r };
}
