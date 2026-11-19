import { describe, expect, it } from 'vitest';
import { checks, cikPad, findCompany, normName, readFinancials, readProfile, readTickers } from './company';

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
