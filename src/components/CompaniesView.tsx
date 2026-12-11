/**
 * Investments → Companies, split into five tabs: Markets, Years, Economy, Sectors and Companies.
 * Every tab stays mounted (hidden when not shown) so prices load once and open cards keep their state.
 * A sticky bar holds the tabs and a jump menu of the sections on the current tab.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppConfig } from '../config/appConfig';
import type { Fmt } from '../format';
import type { Holding } from '../model/invest';
import { Companies } from './Companies';
import { Markets } from './Markets';
import { YearsView } from './YearsView';
import { lookItems } from '../data/lookData';
import { readTable, readTopCompanies } from '../model/portfolio';
import { researchCompanies } from '../model/watchlist';

export type CompaniesTab = 'markets' | 'years' | 'economy' | 'sectors' | 'companies';
export const COMPANIES_TAB_KEY = 'fd.companies.tab';
const LABELS: Record<CompaniesTab, string> = { markets: 'Markets', years: 'Years', economy: 'Economy', sectors: 'Sectors', companies: 'Companies' };

/** Remember a tab for next time (Home alerts use this to open the Companies tab). */
export function saveCompaniesTab(t: CompaniesTab) {
  try { localStorage.setItem(COMPANIES_TAB_KEY, t); } catch { /* private mode */ }
}

type Grid = string[][];
export function CompaniesView({ ds, cfg, holdings, fmt }: { ds: Record<string, Grid | undefined>; cfg: AppConfig; holdings: Holding[]; fmt: Fmt }) {
  const marketsOn = !/^(none|off|no)$/i.test((cfg.settings.market_indexes ?? '').trim());
  const companiesOn = !!(ds.topcos || ds.watchlist || cfg.settings.company_platforms);
  const tabs: CompaniesTab[] = [...(marketsOn ? (['markets', 'years', 'economy', 'sectors'] as const) : []), ...(companiesOn ? (['companies'] as const) : [])];
  const [tab, setTab] = useState<CompaniesTab>(() => {
    try { const t = localStorage.getItem(COMPANIES_TAB_KEY) as CompaniesTab | null; if (t && LABELS[t]) return t; } catch { /* private mode */ }
    return 'markets';
  });
  const shown = tabs.includes(tab) ? tab : tabs[0];
  // Companies for the look score: the ones you follow plus the NZX 50 and the largest S&P 500 companies.
  const items = useMemo(() => lookItems(researchCompanies(readTopCompanies(readTable(ds.topcos)), ds.watchlist, holdings, cfg), cfg.settings), [ds.topcos, ds.watchlist, holdings, cfg]);
  const root = useRef<HTMLDivElement>(null);
  // The sticky bar's height, so the company list on wide screens can sit just under it.
  useEffect(() => {
    const bar = document.getElementById('companies-bar');
    if (!bar || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--bar-h', `${Math.round(bar.getBoundingClientRect().height) + 8}px`));
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);
  const go = (t: CompaniesTab) => {
    setTab(t); saveCompaniesTab(t);
    const bar = document.getElementById('companies-bar');
    if (bar && bar.getBoundingClientRect().top <= 1) window.scrollTo({ top: window.scrollY + bar.getBoundingClientRect().top - 1 });
  };
  if (!tabs.length) return null;
  return (
    <>
      <div className="companies-bar" id="companies-bar">
        {tabs.length > 1 && (
          <div className="segmented sub-tabs" role="tablist" aria-label="Markets and companies">
            {tabs.map((t) => <button key={t} role="tab" aria-selected={shown === t} aria-pressed={shown === t} onClick={() => go(t)}>{LABELS[t]}</button>)}
          </div>
        )}
        <JumpBar root={root} tab={shown} />
      </div>
      <div ref={root} className="companies-tabs">
        {marketsOn && (
          <Markets cfg={cfg} holdings={holdings} fmt={fmt} notes={ds.companynotes} tab={shown === 'companies' || shown === 'years' ? 'markets' : shown} hideAll={shown === 'companies' || shown === 'years'} onTab={(t) => go(t)} lookItems={items} />
        )}
        {marketsOn && <YearsView cfg={cfg} grid={ds.yearlyreturns} hidden={shown !== 'years'} />}
        {companiesOn && (
          <div hidden={shown !== 'companies'}>
            <Companies topcos={ds.topcos} watchlist={ds.watchlist} notes={ds.companynotes} figures={ds.companyfigures} holdings={holdings} cfg={cfg} fmt={fmt} lookItems={items} />
          </div>
        )}
      </div>
    </>
  );
}

type Spot = { el: HTMLElement; title: string; sum: string };

/** Sections marked with data-jump on the current tab, as chips that scroll there (and open a closed card). */
function JumpBar({ root, tab }: { root: React.RefObject<HTMLDivElement | null>; tab: CompaniesTab }) {
  const [spots, setSpots] = useState<Spot[]>([]);
  const [here, setHere] = useState(0);
  const [list, setList] = useState(false);
  const chips = useRef<HTMLDivElement>(null);

  // Find the visible sections, again whenever the tab's contents change.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const scan = () => {
      const found = [...el.querySelectorAll<HTMLElement>('[data-jump]')].filter((x) => x.offsetParent !== null || x.getClientRects().length > 0)
        .map((x) => ({ el: x, title: x.dataset.jump ?? '', sum: x.dataset.sum ?? '' }));
      setSpots((old) => (old.length === found.length && old.every((o, i) => o.el === found[i].el && o.title === found[i].title && o.sum === found[i].sum) ? old : found));
    };
    scan();
    let t = 0;
    const mo = new MutationObserver(() => { window.clearTimeout(t); t = window.setTimeout(scan, 150); });
    mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-jump', 'data-sum'] });
    return () => { mo.disconnect(); window.clearTimeout(t); };
  }, [root, tab]);

  // Highlight the section you're in.
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const line = (document.getElementById('companies-bar')?.getBoundingClientRect().bottom ?? 0) + 24;
        let i = 0;
        spots.forEach((s, k) => { if (s.el.getBoundingClientRect().top <= line) i = k; });
        setHere(i);
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, [spots]);
  useEffect(() => { chips.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [here]);
  useEffect(() => setList(false), [tab]);

  const jump = (s: Spot) => {
    if (s.el instanceof HTMLDetailsElement && !s.el.open) s.el.open = true;
    setList(false);
    const bar = document.getElementById('companies-bar')?.getBoundingClientRect().height ?? 0;
    window.scrollTo({ top: window.scrollY + s.el.getBoundingClientRect().top - bar - 8, behavior: 'smooth' });
  };
  if (spots.length < 2) return null;
  return (
    <>
      <div className="jump companies-jump" ref={chips} aria-label="Sections on this tab">
        <button className="jump-list-btn" aria-expanded={list} onClick={() => setList(!list)}>☰ Sections</button>
        {spots.map((s, i) => <button key={i} aria-current={i === here} onClick={() => jump(s)}>{s.title}</button>)}
        <button onClick={() => window.scrollTo({ top: Math.max(0, (root.current?.getBoundingClientRect().top ?? 0) + window.scrollY - 140), behavior: 'smooth' })}>↑ Top</button>
      </div>
      {list && (
        <ul className="jump-list">
          {spots.map((s, i) => (
            <li key={i}><button onClick={() => jump(s)}><b>{s.title}</b>{s.sum && <small className="muted">{s.sum}</small>}</button></li>
          ))}
        </ul>
      )}
    </>
  );
}
