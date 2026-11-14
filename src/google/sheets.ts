/** Reads every tab of a spreadsheet with the Sheets API (read-only). */
import type { Workbook } from '../data/types';
import { toTable } from '../data/types';

const API = 'https://sheets.googleapis.com/v4/spreadsheets';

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
    const msg = res.status === 403 || res.status === 404
      ? 'The sheet could not be opened. Check the sheet ID and that you signed in with the account that owns it.'
      : `Google Sheets request failed (${res.status}).`;
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export async function fetchWorkbook(spreadsheetId: string, accessToken: string): Promise<Workbook> {
  const id = encodeURIComponent(spreadsheetId);
  const meta = await get<{ sheets: { properties: { title: string } }[] }>(
    `${API}/${id}?fields=sheets.properties.title`,
    accessToken,
  );
  const titles = meta.sheets.map((s) => s.properties.title);
  if (titles.length === 0) return {};
  const params = new URLSearchParams({ valueRenderOption: 'FORMATTED_VALUE' });
  for (const t of titles) params.append('ranges', `'${t.replace(/'/g, "''")}'`);
  const data = await get<{ valueRanges: { values?: string[][] }[] }>(
    `${API}/${id}/values:batchGet?${params}`,
    accessToken,
  );
  const wb: Workbook = {};
  titles.forEach((t, i) => {
    wb[t] = toTable(t, data.valueRanges[i]?.values ?? []);
  });
  return wb;
}
