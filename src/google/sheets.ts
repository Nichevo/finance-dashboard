/** Reads ranges from a spreadsheet with the Sheets API (read-only). */
import { parseRange, quoteTab } from '../data/a1';
import type { Dimension, Grid, SheetSource } from '../data/source';

const API = 'https://sheets.googleapis.com/v4/spreadsheets';
/** Ranges per request, to keep URLs well under Google's length limit. */
const CHUNK = 40;

/** Accepts either a bare spreadsheet ID or a full Google Sheets URL. */
export function parseSpreadsheetId(input: string): string | null {
  const s = input.trim();
  const fromUrl = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
  if (fromUrl) return fromUrl[1];
  return /^[a-zA-Z0-9_-]{20,}$/.test(s) ? s : null;
}

async function get<T>(url: string, accessToken: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
  if (!res.ok) {
    const msg = res.status === 401
      ? 'Google sign-in has expired. Sign in again.'
      : res.status === 403 || res.status === 404
        ? 'The sheet could not be opened. Check the sheet link and that you signed in with the account that owns it.'
        : `Google Sheets request failed (${res.status}).`;
    throw Object.assign(new Error(msg), { status: res.status });
  }
  return res.json() as Promise<T>;
}

/** Normalises a range so a missing tab name never breaks the whole request. */
function canonical(range: string): string {
  const p = parseRange(range);
  const rest = range.includes('!') ? range.slice(range.indexOf('!')) : '';
  return quoteTab(p.tab) + rest;
}

/**
 * A spreadsheet read through the Sheets API.
 *
 * Speed matters more than anything else here, because every request is a
 * round trip to Google that can take most of a second on a phone:
 *  - ranges are asked for straight away, without first listing the tabs; only
 *    if Google turns a request down (a tab named in AppConfig doesn't exist)
 *    is the tab list read, and the request sent again without that tab;
 *  - large requests are split into chunks that are sent at the same time.
 */
export function googleSource(spreadsheetId: string, accessToken: string): SheetSource {
  const id = encodeURIComponent(spreadsheetId);
  let tabList: Promise<string[]> | null = null;
  const tabs = () =>
    (tabList ??= get<{ sheets: { properties: { title: string } }[] }>(
      `${API}/${id}?fields=sheets.properties.title`,
      accessToken,
    ).then((m) => m.sheets.map((s) => s.properties.title)));

  const fetchChunk = async (ranges: string[], dimension: Dimension): Promise<Grid[]> => {
    const params = new URLSearchParams({
      valueRenderOption: 'FORMATTED_VALUE',
      majorDimension: dimension,
      fields: 'valueRanges.values',
    });
    for (const r of ranges) params.append('ranges', r);
    const data = await get<{ valueRanges?: { values?: Grid }[] }>(`${API}/${id}/values:batchGet?${params}`, accessToken);
    return ranges.map((_, j) =>
      (data.valueRanges?.[j]?.values ?? []).map((row) => row.map((c) => (c == null ? '' : String(c)))),
    );
  };

  /** Reads the ranges whose tabs exist; the others come back empty. */
  const readExisting = async (ranges: string[], dimension: Dimension, existing: Set<string> | null): Promise<Grid[]> => {
    const out: Grid[] = ranges.map(() => []);
    const wanted = ranges.map((r, i) => ({ r, i })).filter(({ r }) => !existing || existing.has(parseRange(r).tab));
    const parts: (typeof wanted)[] = [];
    for (let k = 0; k < wanted.length; k += CHUNK) parts.push(wanted.slice(k, k + CHUNK));
    await Promise.all(parts.map(async (part) => {
      const grids = await fetchChunk(part.map((p) => p.r), dimension);
      part.forEach(({ i }, j) => { out[i] = grids[j]; });
    }));
    return out;
  };

  return {
    tabs,
    async batchGet(ranges: string[], dimension: Dimension): Promise<Grid[]> {
      if (!ranges.length) return [];
      const canon = ranges.map(canonical);
      try {
        return await readExisting(canon, dimension, null);
      } catch (e) {
        // 400 is Google's answer when a range names a tab that doesn't exist.
        if ((e as { status?: number }).status !== 400) throw e;
        return readExisting(canon, dimension, new Set(await tabs()));
      }
    },
  };
}
