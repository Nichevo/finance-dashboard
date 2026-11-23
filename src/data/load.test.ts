import { describe, expect, it, vi } from 'vitest';
import { googleSource } from '../google/sheets';
import { sampleHoldings } from '../sample/sampleHoldings';
import { sampleSheet } from '../sample/sampleSheet';
import { fingerprint, loadSheet, type SheetData } from './load';
import { gridSource, type Grid, type SheetSource } from './source';

/** Wraps a source and records, for each request, which round trip it belongs to. */
function counted(inner: SheetSource, log: number[]): SheetSource {
  let done: number[] = [];
  return {
    tabs: inner.tabs,
    async batchGet(ranges, dim) {
      const round = 1 + Math.max(0, ...done);
      await new Promise((r) => setTimeout(r, 1));
      const out = await inner.batchGet(ranges, dim);
      log.push(round);
      done = [...done, round];
      return out;
    },
  };
}

const strip = ({ loadedAt: _a, stats: _s, ...rest }: SheetData) => rest;

async function read(book: Record<string, Grid>, previous?: SheetData) {
  const log: number[] = [];
  const holdings = gridSource(sampleHoldings());
  const data = await loadSheet(counted(gridSource(book), log), undefined, () => counted(holdings, log), previous);
  return { data, rounds: Math.max(...log), requests: log.length };
}

describe('loadSheet', () => {
  it('reads step by step the first time, in three round trips', async () => {
    const { data, rounds } = await read(sampleSheet());
    expect(rounds).toBe(3);
    expect(data.stats?.quick).toBe(false);
    expect(data.headers).toBeTruthy();
  });

  it('re-reads an unchanged sheet in one round trip, with the same result', async () => {
    const book = sampleSheet();
    const first = (await read(book)).data;
    const again = await read(book, first);
    expect(again.rounds).toBe(1);
    expect(again.data.stats?.quick).toBe(true);
    expect(strip(again.data)).toEqual(strip(first));
    expect(again.data.signature).toBe(first.signature);
  });

  it('picks up changed values on a quick re-read', async () => {
    const book = sampleSheet();
    const first = (await read(book)).data;
    const r = book.Plan.length - 1;
    book.Plan[r] = book.Plan[r].map((c, i) => (i === 1 ? 'changed' : c));
    const again = await read(book, first);
    expect(again.data.stats?.quick).toBe(true);
    expect(again.data.signature).not.toBe(first.signature);
  });

  it('reads step by step again when a column is inserted', async () => {
    const book = sampleSheet();
    const first = (await read(book)).data;
    book.Bank = book.Bank.map((row) => ['', ...row]);
    const again = await read(book, first);
    expect(again.data.stats?.quick).toBe(false);
    expect(strip(again.data)).toEqual(strip((await read(book)).data));
    expect(again.data.found.card_desc).not.toBe(first.found.card_desc);
  });

  it('reads step by step again when AppConfig changes', async () => {
    const book = sampleSheet();
    const first = (await read(book)).data;
    book.AppConfig = [...book.AppConfig, ['field', 'extra_field', 'Extra', 'Bank', 'Description', '', '', '', '', '', '']];
    const again = await read(book, first);
    expect(again.data.stats?.quick).toBe(false);
    expect(again.data.columns.extra_field).toEqual(first.columns.card_desc);
  });
});

describe('fingerprint', () => {
  it('tells different text apart', () => {
    expect(fingerprint('abc')).toBe(fingerprint('abc'));
    expect(fingerprint('abc')).not.toBe(fingerprint('abd'));
  });
});

describe('googleSource', () => {
  const book: Record<string, Grid> = { Plan: [['Month', 'Income'], ['Jan', '1']] };
  function fakeFetch(calls: string[]) {
    return vi.fn(async (url: string) => {
      const u = new URL(url);
      calls.push(u.pathname.endsWith(':batchGet') ? 'values' : 'tabs');
      if (!u.pathname.endsWith(':batchGet')) {
        return { ok: true, status: 200, json: async () => ({ sheets: Object.keys(book).map((title) => ({ properties: { title } })) }) } as Response;
      }
      const ranges = u.searchParams.getAll('ranges');
      if (ranges.some((r) => !(r.slice(1, r.indexOf("'!")) in book))) return { ok: false, status: 400 } as Response;
      const grids = await gridSource(book).batchGet(ranges, u.searchParams.get('majorDimension') as 'ROWS');
      return { ok: true, status: 200, json: async () => ({ valueRanges: grids.map((values) => ({ values })) }) } as Response;
    });
  }

  it('asks for ranges straight away, without listing tabs first', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', fakeFetch(calls));
    const out = await googleSource('A'.repeat(30), 't').batchGet(['Plan!A:A'], 'COLUMNS');
    expect(out).toEqual([[['Month', 'Jan']]]);
    expect(calls).toEqual(['values']);
  });

  it('lists tabs and tries again when a tab is missing', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', fakeFetch(calls));
    const out = await googleSource('A'.repeat(30), 't').batchGet(['Gone!1:1', 'Plan!1:1'], 'ROWS');
    expect(out).toEqual([[], [['Month', 'Income']]]);
    expect(calls).toEqual(['values', 'tabs', 'values']);
  });

  it('passes other errors on', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401 }) as Response));
    await expect(googleSource('A'.repeat(30), 't').batchGet(['Plan!1:1'], 'ROWS')).rejects.toMatchObject({ status: 401 });
  });
});
