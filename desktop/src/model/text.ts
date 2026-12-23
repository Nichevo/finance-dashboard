/** Small text helpers shared by the readers. */

/** Splits comma- or tab-separated text into rows. Handles quoted cells and both kinds of line ending. */
export function parseDelimited(text: string, sep: ',' | '\t' = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** One space between words and none at the ends: banks pad with extra spaces, and pasting can drop them. */
export const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Category names are compared the way the sheet does it: capitals don't matter. */
export const catKey = (s: string) => squash(s).toLowerCase();

/** "1,234.50", "$12", "-3" or "(3)" -> a number; blank or anything else -> null. */
export function toAmount(s: string): number | null {
  const t = s.replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1').replace(/^\u2212/, '-');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return null;
  return Number(t);
}

/** Whole cents, so that sums and comparisons don't drift. */
export const cents = (n: number) => Math.round((n + Number.EPSILON * Math.sign(n)) * 100);
