import { describe, expect, it } from 'vitest';
import { checks, cikPad, companyChecks, findCompany, latestChanges, normName, readFinancials, readProfile, readTickers } from './company';
import { readRss } from './news';

// Made-up companies and figures in the SEC's JSON shapes.
const tickers = readTickers({
  0: { cik_str: 1111, ticker: 'CHPA', title: 'Chipmaker A Corp' },
  1: { cik_str: 2222, ticker: 'SWB', title: 'Software B, Inc.' },
  2: { cik_str: 3333, ticker: 'SWBX', title: 'Software B Extra Holdings' },
});

const fy = (year: number, val: number, form = '10-K', filed = `${year + 1}-02-01`) =>
  ({ start: `${year}-01-01`, end: `${year}-12-31`, val, fy: year, fp: 'FY', form, filed });

describe('company drill-down', () => {
  it('finds a company by ticker, then by name without Inc/Corp', () => {
    expect(findCompany(tickers, 'anything', 'swb')?.cik).toBe(2222);
    expect(findCompany(tickers, 'Chipmaker A')?.ticker).toBe('CHPA');
    expect(findCompany(tickers, 'Software B')?.ticker).toBe('SWB');
    expect(findCompany(tickers, 'Unknown Co')).toBeNull();
    expect(normName('Phone & Co, Inc.')).toBe('phone and');
    expect(cikPad(320193)).toBe('CIK0000320193');
  });

  it('reads yearly figures from annual reports, joining concepts a company switched between', () => {
    const facts = {
      facts: {
        'us-gaap': {
          Revenues: { units: { USD: [fy(2019, 100), fy(2020, 110)] } },
          RevenueFromContractWithCustomerExcludingAssessedTax: { units: { USD: [fy(2021, 130), fy(2022, 150), fy(2023, 170)] } },
          NetIncomeLoss: { units: { USD: [fy(2019, -5), fy(2020, 8), fy(2021, 12), fy(2022, 20), fy(2023, 25),
            // a quarter (ignored) and a restatement filed later (wins)
            { start: '2023-10-01', end: '2023-12-31', val: 7, form: '10-Q', filed: '2024-01-15' }, fy(2023, 26, '10-K', '2025-02-01')] } },
          OperatingIncomeLoss: { units: { USD: [fy(2023, 34)] } },
          NetCashProvidedByUsedInOperatingActivities: { units: { USD: [fy(2023, 40)] } },
          PaymentsToAcquirePropertyPlantAndEquipment: { units: { USD: [fy(2023, 10)] } },
          EarningsPerShareDiluted: { units: { 'USD/shares': [fy(2023, 1.23)] } },
        },
      },
    };
    const f = readFinancials(facts);
    expect(f.currency).toBe('USD');
    expect(f.years.map((y) => y.year)).toEqual([2019, 2020, 2021, 2022, 2023]);
    expect(f.years.map((y) => y.revenue)).toEqual([100, 110, 130, 150, 170]);
    const last = f.years[4];
    expect(last).toMatchObject({ netIncome: 26, operatingIncome: 34, freeCashFlow: 30, eps: 1.23 });
    const k = checks(f);
    expect(k.revenueGrowth).toBeCloseTo((170 / 100) ** (1 / 4) - 1, 9);
    expect(k.netMargin).toBeCloseTo(26 / 170, 9);
    expect(k.fcfMargin).toBeCloseTo(30 / 170, 9);
    expect(k.lossYears).toBe(1);
    expect(readFinancials({}).years).toEqual([]);
  });

  it('lists annual reports with links', () => {
    const p = readProfile({
      name: 'SOFTWARE B INC', sicDescription: 'Services-Prepackaged Software', tickers: ['SWB'], exchanges: ['Nasdaq'],
      filings: { recent: { form: ['10-Q', '10-K', '8-K', '10-K'], accessionNumber: ['1-1', '0000002222-24-000010', '3', '0000002222-23-000009'],
        primaryDocument: ['q.htm', 'swb-2023.htm', 'x.htm', 'swb-2022.htm'], filingDate: ['2024-05-01', '2024-02-01', '', '2023-02-01'], reportDate: ['', '2023-12-31', '', '2022-12-31'] } },
    }, 2222);
    expect(p.annual.map((a) => a.period)).toEqual(['2023-12-31', '2022-12-31']);
    expect(p.annual[0].url).toBe('https://www.sec.gov/Archives/edgar/data/2222/000000222224000010/swb-2023.htm');
    expect(p.industry).toBe('Services-Prepackaged Software');
  });

});

describe('company checks, changes, announcements and news', () => {
  const year = (y: number, v: Record<string, number>) => ({ year: y, ...v });
  const healthy = {
    currency: 'USD',
    years: [2019, 2020, 2021, 2022, 2023, 2024].map((y, i) => year(y, {
      revenue: 100 * 1.1 ** i, operatingIncome: 30 * 1.12 ** i, netIncome: 25 * 1.12 ** i, eps: 1 * (i === 5 ? 1.3 : 1.1) ** i,
      operatingCashFlow: 35, capex: 5, freeCashFlow: 30, assets: 400, assetsCurrent: 150, liabilities: 200, liabilitiesCurrent: 100,
      equity: 100, longTermDebt: 30 - i, debtCurrent: 5, interest: 2, cash: 50, dps: 0.4 + 0.05 * i,
    })),
  };

  it('passes a steady, profitable, lightly indebted company', () => {
    const cs = companyChecks(healthy);
    const fails = cs.filter((c) => c.pass === false).map((c) => c.label);
    expect(fails).toEqual([]);
    expect(cs.filter((c) => c.area === 'dividends')).toHaveLength(3);
    expect(cs.find((c) => c.label.startsWith('Return on equity'))!.pass).toBe(true);
  });

  it('fails what a stretched company fails', () => {
    const last = healthy.years[5];
    const stretched = { ...healthy, years: [...healthy.years.slice(0, 5), { ...last, liabilities: 500, longTermDebt: 80, interest: 10, dps: 0.1 }] };
    const fails = companyChecks(stretched).filter((c) => c.pass === false).map((c) => c.label);
    expect(fails).toEqual(expect.arrayContaining(['Short-term assets cover long-term liabilities', 'Debt below 40% of equity', 'Debt to equity not up over 5 years', 'No dividend cut of over 10% in 6 years']));
  });

  it('uses cash runway checks for a loss-making company and leaves unknowns open', () => {
    const losing = { currency: 'USD', years: [2021, 2022, 2023, 2024].map((y, i) => year(y, { revenue: 10, netIncome: -20, freeCashFlow: -10 * 1.5 ** i, operatingIncome: -18, cash: 50 })) };
    const cs = companyChecks(losing);
    expect(cs.find((c) => c.label.startsWith('Cash lasts a year at'))!.pass).toBe(true);
    expect(cs.find((c) => c.label.startsWith('Cash lasts a year if'))!.pass).toBe(false);
    expect(cs.find((c) => c.label.startsWith('Short-term assets cover short'))!.pass).toBeNull();
    expect(cs.some((c) => c.area === 'dividends')).toBe(false);
  });

  it('says what changed in the latest year', () => {
    const ch = latestChanges(healthy)!;
    expect(ch.year).toBe(2024);
    expect(ch.changes.find((c) => c.label === 'Revenue')).toMatchObject({ text: '+10.0%', good: true });
    expect(ch.changes.find((c) => c.label === 'Debt')).toMatchObject({ good: true });
  });

  it('lists recent announcements in plain words', () => {
    const p = readProfile({ filings: { recent: { form: ['8-K', '10-Q', '8-K'], accessionNumber: ['a-1', 'b', 'c-2'], primaryDocument: ['x.htm', '', 'y.htm'],
      filingDate: ['2026-10-30', '2026-10-01', '2026-09-01'], items: ['2.02,9.01', '', '5.02'], primaryDocDescription: ['8-K', '', ''] } } }, 5);
    expect(p.announcements.map((a) => a.about)).toEqual(['Results announced', 'Director or executive change']);
    expect(p.announcements[0].url).toBe('https://www.sec.gov/Archives/edgar/data/5/a1/x.htm');
  });

  it('reads news headlines from RSS', () => {
    const xml = `<rss><channel><item><title>Chipmaker A beats forecasts - Example News</title><link>https://news.example/a</link>
      <pubDate>Tue, 18 Nov 2026 10:00:00 GMT</pubDate><source url="https://news.example">Example News</source></item>
      <item><title><![CDATA[R&amp;D spend rises]]></title><link>javascript:alert(1)</link></item></channel></rss>`;
    expect(readRss(xml)).toEqual([{ title: 'Chipmaker A beats forecasts', link: 'https://news.example/a', source: 'Example News', date: '2026-11-18' }]);
    const bing = `<rss xmlns:News="https://www.bing.com/news/search?q=x&amp;format=rss"><channel><item><title>Robot maker H opens plant</title>
      <link>https://news.example/b</link><pubDate>Wed, 19 Nov 2026 01:00:00 GMT</pubDate><News:Source>Other News</News:Source></item></channel></rss>`;
    expect(readRss(bing)).toEqual([{ title: 'Robot maker H opens plant', link: 'https://news.example/b', source: 'Other News', date: '2026-11-19' }]);
  });
});

describe('which companies get the drill-down', () => {
  it('takes the top ones, the watchlist and shares on chosen platforms, each once', async () => {
    const { buildLedger } = await import('../data/ledger');
    const { loadSheet } = await import('../data/load');
    const { gridSource } = await import('../data/source');
    const { sampleHoldings } = await import('../sample/sampleHoldings');
    const { sampleSheet } = await import('../sample/sampleSheet');
    const { readHoldings } = await import('./invest');
    const { readTable, readTopCompanies } = await import('./portfolio');
    const { researchCompanies, readWatchlist } = await import('./watchlist');
    const data = await loadSheet(gridSource(sampleSheet()), () => new Date('2026-10-05'), () => gridSource(sampleHoldings()));
    buildLedger(data);
    const list = researchCompanies(readTopCompanies(readTable(data.datasets.topcos)), data.datasets.watchlist, readHoldings(data.datasets.holdings), data.config);
    expect(list.filter((c) => c.group === 'top')).toHaveLength(5);
    // Chipmaker A is in the top list already, so the watchlist only adds the robot maker.
    expect(list.filter((c) => c.group === 'watch').map((c) => c.name)).toEqual(['Robot maker H', 'Sample Health']);
    expect(list.find((c) => c.name === 'Robot maker H')?.follow).toBe(true);
    expect(list.find((c) => c.name === 'Chipmaker A')?.follow).toBe(false);
    expect(list.filter((c) => c.group === 'top' && c.name !== 'Chipmaker A').every((c) => c.follow)).toBe(true);
    // "Example Co shares" on the Shares platform is already a top exposure ("Example Co").
    expect(list.filter((c) => c.group === 'held')).toEqual([]);
    expect(readWatchlist([['x'], ['Name', 'Symbol'], ['', 'ABC'], ['Foo', '']])).toEqual([{ name: 'ABC', ticker: 'ABC', note: '', follow: true, unlisted: false }, { name: 'Foo', ticker: '', note: '', follow: true, unlisted: false }]);
    const priv = readWatchlist([['Company', 'Ticker'], ['Example AI', 'private'], ['Example Co', 'EXC']]);
    expect(priv[0]).toMatchObject({ name: 'Example AI', ticker: '', unlisted: true });
    expect(priv[1]).toMatchObject({ ticker: 'EXC', unlisted: false });
    expect(researchCompanies([], [['Company', 'Ticker'], ['Example AI', 'unlisted']], [], { settings: {} } as never)[0]).toMatchObject({ ticker: '', unlisted: true });
    data.config.settings.company_skip = 'Example Co';
    const skipped = researchCompanies(readTopCompanies(readTable(data.datasets.topcos)), data.datasets.watchlist, readHoldings(data.datasets.holdings), data.config);
    expect(skipped.some((c) => c.name === 'Example Co')).toBe(false);
  });
});
