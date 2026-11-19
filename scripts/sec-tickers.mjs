/**
 * Build step: saves the SEC's public list of company tickers as dist/sec-tickers.json,
 * so the app doesn't have to fetch it from the SEC at run time (the SEC refuses
 * www.sec.gov requests from Cloudflare's shared servers). Needs SEC_USER_AGENT
 * (a name and an email) in the build environment. It never fails the build: if the
 * list can't be fetched, the app falls back to /api/sec/tickers.
 */
import { writeFile } from 'node:fs/promises';

const ua = String(process.env.SEC_USER_AGENT || '').replace(/[‘’“”"']/g, '').replace(/\s+/g, ' ').replace(/[^\x20-\x7E]/g, '').trim();
if (!/\S+@\S+\.\S+/.test(ua)) {
  console.log('sec-tickers: SEC_USER_AGENT not set, skipping (the app will ask the SEC at run time).');
  process.exit(0);
}
try {
  const r = await fetch('https://www.sec.gov/files/company_tickers.json', { headers: { 'User-Agent': ua, Accept: 'application/json' } });
  if (!r.ok) throw new Error(`the SEC answered ${r.status}`);
  const json = await r.json();
  // Keep only what the app reads: CIK number, ticker and name.
  const slim = {};
  for (const [k, v] of Object.entries(json)) if (v && v.cik_str && v.ticker) slim[k] = { cik_str: v.cik_str, ticker: v.ticker, title: v.title };
  const n = Object.keys(slim).length;
  if (n < 1000) throw new Error(`only ${n} companies in the list`);
  await writeFile(new URL('../dist/sec-tickers.json', import.meta.url), JSON.stringify(slim));
  console.log(`sec-tickers: saved ${n} companies.`);
} catch (e) {
  console.log(`sec-tickers: couldn't fetch the list (${e instanceof Error ? e.message : e}); the app will ask the SEC at run time.`);
}
