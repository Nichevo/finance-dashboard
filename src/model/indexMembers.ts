/**
 * What moved an index: its largest members, their sectors, and how much each added to or took
 * away from the move over a week, a month or a year. Pure, so it runs in tests.
 *
 * Only the biggest members are listed (an index's full list changes often and isn't free to
 * download), so the result explains most, not all, of a cap-weighted index's move. The sheet
 * can replace a list with a setting `members:SYMBOL`, e.g. `members:^NZ50`, holding
 * "Name (TICKER, Sector); Name (TICKER, Sector); …" with Yahoo Finance tickers.
 */
import type { PriceHistory } from './price';
import { closeOn, marketMoves } from './markets';

export interface Member {
  name: string;
  /** Yahoo Finance ticker, e.g. FPH.NZ. */
  ticker: string;
  sector: string;
}

/** Short sector codes used in the lists below → GICS sector names. */
const S: Record<string, string> = {
  IT: 'Information technology', CS: 'Communication services', CD: 'Consumer discretionary', ST: 'Consumer staples',
  HC: 'Health care', FN: 'Financials', IN: 'Industrials', EN: 'Energy', MT: 'Materials', UT: 'Utilities', RE: 'Real estate',
};

const list = (text: string): Member[] => text.trim().split(/\s*;\s*/).filter(Boolean).map((p) => {
  const [name, ticker, sector] = p.split('|').map((x) => x.trim());
  return { name, ticker, sector: S[sector] ?? sector };
});

const US_BIG = 'NVIDIA|NVDA|IT; Apple|AAPL|IT; Microsoft|MSFT|IT; Amazon|AMZN|CD; Alphabet|GOOGL|CS; Meta Platforms|META|CS; Broadcom|AVGO|IT; Tesla|TSLA|CD; Berkshire Hathaway|BRK-B|FN; JPMorgan Chase|JPM|FN; Eli Lilly|LLY|HC; Visa|V|FN; Walmart|WMT|ST; Oracle|ORCL|IT; Mastercard|MA|FN; Exxon Mobil|XOM|EN; Netflix|NFLX|CS; Costco|COST|ST; Johnson & Johnson|JNJ|HC; Palantir|PLTR|IT';

/** Built-in member lists for the default indexes, largest members first (as of late 2026). */
export const INDEX_MEMBERS: Record<string, Member[]> = {
  '^GSPC': list(`${US_BIG}; Home Depot|HD|CD; AbbVie|ABBV|HC; Bank of America|BAC|FN; Procter & Gamble|PG|ST; AMD|AMD|IT; UnitedHealth|UNH|HC; Coca-Cola|KO|ST; GE Aerospace|GE|IN; Cisco|CSCO|IT; Chevron|CVX|EN; Micron|MU|IT; Caterpillar|CAT|IN`),
  '^IXIC': list('NVIDIA|NVDA|IT; Apple|AAPL|IT; Microsoft|MSFT|IT; Amazon|AMZN|CD; Alphabet|GOOGL|CS; Meta Platforms|META|CS; Broadcom|AVGO|IT; Tesla|TSLA|CD; Netflix|NFLX|CS; Costco|COST|ST; Palantir|PLTR|IT; AMD|AMD|IT; ASML|ASML|IT; Cisco|CSCO|IT; T-Mobile US|TMUS|CS; Micron|MU|IT; Linde|LIN|MT; Applied Materials|AMAT|IT; Lam Research|LRCX|IT; Intuitive Surgical|ISRG|HC; PepsiCo|PEP|ST; Qualcomm|QCOM|IT; Intuit|INTU|IT; Adobe|ADBE|IT; Shopify|SHOP|IT; Intel|INTC|IT'),
  '^DJI': list('Apple|AAPL|IT; Amgen|AMGN|HC; Amazon|AMZN|CD; American Express|AXP|FN; Boeing|BA|IN; Caterpillar|CAT|IN; Salesforce|CRM|IT; Cisco|CSCO|IT; Chevron|CVX|EN; Disney|DIS|CS; Goldman Sachs|GS|FN; Home Depot|HD|CD; Honeywell|HON|IN; IBM|IBM|IT; Johnson & Johnson|JNJ|HC; JPMorgan Chase|JPM|FN; Coca-Cola|KO|ST; McDonald\'s|MCD|CD; 3M|MMM|IN; Merck|MRK|HC; Microsoft|MSFT|IT; Nike|NKE|CD; NVIDIA|NVDA|IT; Procter & Gamble|PG|ST; Sherwin-Williams|SHW|MT; Travelers|TRV|FN; UnitedHealth|UNH|HC; Visa|V|FN; Verizon|VZ|CS; Walmart|WMT|ST'),
  URTH: list(`${US_BIG}; ASML|ASML|IT; SAP|SAP|IT; AstraZeneca|AZN|HC; Novartis|NVS|HC; Toyota|TM|CD; Shell|SHEL|EN; HSBC|HSBC|FN; Sony|SONY|CD; Royal Bank of Canada|RY|FN; Shopify|SHOP|IT; Unilever|UL|ST; Mitsubishi UFJ|MUFG|FN; Novo Nordisk|NVO|HC; Siemens|SIEGY|IN`),
  '^NZ50': list('Fisher & Paykel Healthcare|FPH.NZ|HC; Infratil|IFT.NZ|UT; Auckland Airport|AIA.NZ|IN; Meridian Energy|MEL.NZ|UT; Contact Energy|CEN.NZ|UT; Mercury NZ|MCY.NZ|UT; Ebos Group|EBO.NZ|HC; Spark NZ|SPK.NZ|CS; a2 Milk|ATM.NZ|ST; Mainfreight|MFT.NZ|IN; Port of Tauranga|POT.NZ|IN; Chorus|CNU.NZ|CS; Fletcher Building|FBU.NZ|MT; Goodman Property Trust|GMT.NZ|RE; Summerset|SUM.NZ|HC; Ryman Healthcare|RYM.NZ|HC; Genesis Energy|GNE.NZ|UT; Freightways|FRW.NZ|IN; Precinct Properties|PCT.NZ|RE; Kiwi Property|KPG.NZ|RE; Air New Zealand|AIR.NZ|IN; Vector|VCT.NZ|UT; SkyCity|SKC.NZ|CD; Heartland|HGH.NZ|FN'),
  '^AXJO': list('Commonwealth Bank|CBA.AX|FN; BHP|BHP.AX|MT; CSL|CSL.AX|HC; National Australia Bank|NAB.AX|FN; Westpac|WBC.AX|FN; ANZ|ANZ.AX|FN; Macquarie|MQG.AX|FN; Wesfarmers|WES.AX|CD; Goodman Group|GMG.AX|RE; Rio Tinto|RIO.AX|MT; Fortescue|FMG.AX|MT; Woodside|WDS.AX|EN; Telstra|TLS.AX|CS; Woolworths|WOW.AX|ST; Transurban|TCL.AX|IN; Aristocrat|ALL.AX|CD; Xero|XRO.AX|IT; WiseTech|WTC.AX|IT; Northern Star|NST.AX|MT; QBE|QBE.AX|FN; ResMed|RMD.AX|HC; Coles|COL.AX|ST; Sigma Healthcare|SIG.AX|HC; Brambles|BXB.AX|IN'),
  '^FTSE': list('AstraZeneca|AZN.L|HC; Shell|SHEL.L|EN; HSBC|HSBA.L|FN; Unilever|ULVR.L|ST; Rolls-Royce|RR.L|IN; RELX|REL.L|IN; British American Tobacco|BATS.L|ST; Rio Tinto|RIO.L|MT; BP|BP.L|EN; GSK|GSK.L|HC; London Stock Exchange|LSEG.L|FN; Barclays|BARC.L|FN; Lloyds|LLOY.L|FN; BAE Systems|BA.L|IN; National Grid|NG.L|UT; NatWest|NWG.L|FN; Compass|CPG.L|CD; Diageo|DGE.L|ST; Glencore|GLEN.L|MT; 3i|III.L|FN; Haleon|HLN.L|ST; Experian|EXPN.L|IN; Anglo American|AAL.L|MT; Tesco|TSCO.L|ST'),
  '^GDAXI': list('SAP|SAP.DE|IT; Siemens|SIE.DE|IN; Allianz|ALV.DE|FN; Deutsche Telekom|DTE.DE|CS; Rheinmetall|RHM.DE|IN; Munich Re|MUV2.DE|FN; Airbus|AIR.DE|IN; Siemens Energy|ENR.DE|IN; Deutsche Bank|DBK.DE|FN; Infineon|IFX.DE|IT; Mercedes-Benz|MBG.DE|CD; BMW|BMW.DE|CD; Deutsche Börse|DB1.DE|FN; BASF|BAS.DE|MT; Siemens Healthineers|SHL.DE|HC; Commerzbank|CBK.DE|FN; E.ON|EOAN.DE|UT; Adidas|ADS.DE|CD; Bayer|BAYN.DE|HC; Volkswagen|VOW3.DE|CD; DHL Group|DHL.DE|IN; RWE|RWE.DE|UT; Merck KGaA|MRK.DE|HC; Heidelberg Materials|HEI.DE|MT'),
  '^STOXX50E': list('ASML|ASML.AS|IT; SAP|SAP.DE|IT; LVMH|MC.PA|CD; Siemens|SIE.DE|IN; TotalEnergies|TTE.PA|EN; Allianz|ALV.DE|FN; Santander|SAN.MC|FN; Schneider Electric|SU.PA|IN; L\'Oréal|OR.PA|ST; Deutsche Telekom|DTE.DE|CS; Airbus|AIR.PA|IN; Iberdrola|IBE.MC|UT; Hermès|RMS.PA|CD; Safran|SAF.PA|IN; UniCredit|UCG.MI|FN; BNP Paribas|BNP.PA|FN; Rheinmetall|RHM.DE|IN; Intesa Sanpaolo|ISP.MI|FN; BBVA|BBVA.MC|FN; Munich Re|MUV2.DE|FN; Inditex|ITX.MC|CD; EssilorLuxottica|EL.PA|HC; Sanofi|SAN.PA|HC; ING|INGA.AS|FN; Enel|ENEL.MI|UT; Prosus|PRX.AS|CD; AB InBev|ABI.BR|ST'),
  '^N225': list('Fast Retailing|9983.T|CD; Tokyo Electron|8035.T|IT; SoftBank Group|9984.T|CS; Advantest|6857.T|IT; Shin-Etsu Chemical|4063.T|MT; KDDI|9433.T|CS; Recruit|6098.T|IN; Daikin|6367.T|IN; TDK|6762.T|IT; Terumo|4543.T|HC; Fanuc|6954.T|IN; Toyota|7203.T|CD; Sony|6758.T|CD; Mitsubishi Corp|8058.T|IN; Hitachi|6501.T|IN; Keyence|6861.T|IT; Mitsubishi UFJ|8306.T|FN; Nintendo|7974.T|CS; Daiichi Sankyo|4568.T|HC; Chugai Pharmaceutical|4519.T|HC'),
  '^HSI': list('Tencent|0700.HK|CS; Alibaba|9988.HK|CD; HSBC|0005.HK|FN; China Construction Bank|0939.HK|FN; Xiaomi|1810.HK|IT; Meituan|3690.HK|CD; AIA|1299.HK|FN; China Mobile|0941.HK|CS; ICBC|1398.HK|FN; HKEX|0388.HK|FN; Bank of China|3988.HK|FN; BYD|1211.HK|CD; JD.com|9618.HK|CD; Ping An|2318.HK|FN; CNOOC|0883.HK|EN; NetEase|9999.HK|CS; Kuaishou|1024.HK|CS; PetroChina|0857.HK|EN; Sun Hung Kai Properties|0016.HK|RE; Pop Mart|9992.HK|CD'),
};

/**
 * Indexes where each member counts by its share price, not its size (the Dow and the Nikkei).
 * Sizes in money still show what changed most, but the index itself moves by price, not value.
 */
export const PRICE_WEIGHTED = new Set(['^DJI', '^N225']);

/** Reads "Name (TICKER, Sector); …" from a sheet setting. */
export function readMembers(text: string | undefined): Member[] {
  return (text ?? '').split(/\s*;\s*/).map((p) => {
    const m = /^(.*?)\s*\(\s*([^,()]+?)\s*(?:,\s*([^()]+?))?\s*\)\s*$/.exec(p.trim());
    return m ? { name: m[1].trim() || m[2].toUpperCase(), ticker: m[2].toUpperCase(), sector: m[3]?.trim() || 'Other' } : null;
  }).filter((x): x is Member => !!x && /^[A-Z0-9^][A-Z0-9.\-=]{0,14}$/.test(x.ticker));
}

/** The members to use for an index: a `members:SYMBOL` setting wins over the built-in list. */
export function membersFor(symbol: string, settings: Record<string, string>): Member[] {
  const own = readMembers(settings[`members:${symbol}`]);
  return own.length ? own : INDEX_MEMBERS[symbol] ?? [];
}

export type Period = 'week' | 'month' | 'year';

export interface MemberMove extends Member {
  /** Price change over the period, as a fraction. */
  move: number | null;
  /** Market value now and its change over the period, in `currency`. */
  value: number | null;
  change: number | null;
  currency: string;
  /** Percentage points this member added to the combined move of all the listed members. */
  contribution: number | null;
}

export interface SectorMove {
  sector: string;
  members: number;
  /** The sector's members' combined move (bigger companies count for more). */
  move: number | null;
  change: number | null;
  contribution: number | null;
}

export interface Drivers {
  members: MemberMove[];
  sectors: SectorMove[];
  /** The combined move of the listed members that have a market value, as a fraction. */
  combined: number | null;
  /** Currency of the money amounts ('' if the members are in several). */
  currency: string;
  /** Members with a price but no market value (left out of sizes and contributions). */
  unsized: number;
}

export interface MemberData {
  h: PriceHistory | null;
  /** Market value and the date it was measured on, from Yahoo. */
  cap: { value: number; asOf: string; currency: string } | null;
}

/** Market value today: Yahoo's latest figure grown by the share price since its date. */
export function valueNow(d: MemberData): number | null {
  if (!d.cap || !(d.cap.value > 0)) return null;
  const h = d.h;
  if (!h?.closes.length || !d.cap.asOf) return d.cap.value;
  const then = closeOn(h, d.cap.asOf);
  return then && then > 0 ? (d.cap.value * h.closes.at(-1)!) / then : d.cap.value;
}

/** How each member and sector moved over the period, and what they added to the combined move. */
export function drivers(members: Member[], data: Record<string, MemberData | undefined>, period: Period): Drivers {
  const rows = members.map((m) => {
    const d = data[m.ticker];
    const mv = d?.h ? marketMoves(d.h)?.[period] ?? null : null;
    const value = d ? valueNow(d) : null;
    const change = value != null && mv != null ? (value * mv) / (1 + mv) : null;
    return { ...m, move: mv, value, change, currency: d?.cap?.currency || d?.h?.currency || '' };
  });
  const sized = rows.filter((r) => r.change != null);
  const currencies = new Set(sized.map((r) => r.currency));
  const currency = currencies.size === 1 ? [...currencies][0] : '';
  // Contributions only add up within one currency; otherwise sizes are still shown per member.
  const before = currency ? sized.reduce((t, r) => t + (r.value! - r.change!), 0) : 0;
  const contrib = (c: number | null) => (before > 0 && c != null ? c / before : null);
  const out: MemberMove[] = rows.map((r) => ({ ...r, contribution: contrib(r.change) }));
  const bySector = new Map<string, MemberMove[]>();
  for (const r of out) bySector.set(r.sector, [...(bySector.get(r.sector) ?? []), r]);
  const sectors: SectorMove[] = [...bySector].map(([sector, rs]) => {
    const s = rs.filter((r) => r.change != null);
    const change = currency && s.length ? s.reduce((t, r) => t + r.change!, 0) : null;
    const was = s.reduce((t, r) => t + r.value! - r.change!, 0);
    const priced = rs.filter((r) => r.move != null);
    // Without market values, fall back to a plain average of the members' moves.
    const move = change != null && was > 0 ? change / was : priced.length ? priced.reduce((t, r) => t + r.move!, 0) / priced.length : null;
    return { sector, members: rs.length, move, change, contribution: contrib(change) };
  });
  const total = sized.reduce((t, r) => t + r.change!, 0);
  return {
    members: out,
    sectors,
    combined: currency && before > 0 ? total / before : null,
    currency,
    unsized: rows.filter((r) => r.move != null && r.change == null).length,
  };
}

/** Biggest first, by the size of the change in money or by percentage, up or down. */
export function rankBy<T extends { move: number | null; change: number | null; contribution: number | null }>(rows: T[], by: 'size' | 'pct'): T[] {
  const key = (r: T) => (by === 'pct' ? r.move : r.contribution ?? r.change);
  return [...rows].sort((a, b) => {
    const x = key(a), y = key(b);
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    return Math.abs(y) - Math.abs(x);
  });
}
