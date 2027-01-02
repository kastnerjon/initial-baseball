// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { BrowserCompletedGame, BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
import type { OfficialDiscoverRow } from './OfficialDiscoverRows';
const readCompleted = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock('../dailyNineComparisonClient', () => ({ createBrowserDailyNineComparisonClient: () => ({ readCompleted }) }));
import { lineupInitials, playCount } from '../lineupIdentity';
import { DiscoverScoreTable } from './DiscoverScoreTable';

const date = '2026-12-16';
const ids = ['daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08',
  'daily-ed-v1-6077ee21-9370-4cf3-aa21-74c50b485591', 'daily-ed-v1-269b64cf-1242-4775-a2e3-04b999ae088e'];
const rows: OfficialDiscoverRow[] = ids.map((id, i) => ({ date, title: ['Alpha','Beta','Gamma'][i]!,
  href: '/daily/editions/' + id + '?date=' + date, status: 'Scored play', identity: { puzzleId:id,puzzleDate:date,puzzleNumber:234 } }));
const game: BrowserCompletedGame = { key:'local-game', puzzleId:ids[0]!, puzzleDate:date,puzzleNumber:234,
  mode:'Daily',rulesetVersion:'points-v4',submissionStatus:'submitted',score:16,maximum:36,totalAtBats:9,atBats:[] };
const history: BrowserCompletedGameHistory = {status:'ready',games:[game],unreadableRecords:0};
const metrics = { [ids[0]!]:{plays:4,average:14}, [ids[1]!]:{plays:0,average:null}, [ids[2]!]:{plays:10,average:25} };

it('uses compact initials independent of difficulty and preserves meaningful digits', () => {
  expect(['The Ron Nine', 'More Mets LHP', '’06 Mets 1', 'Ångström', 'A New Era', 'O’Neill & Co.',
    '....', 'The', '2026 All Stars', 'World Series MVPs'].map(lineupInitials))
    .toEqual(['RN','MM','06','ÅN','NE','OC','IB','TH','20','WS']);
  expect([0, 1, 20].map(playCount)).toEqual(['0 plays', '1 play', '20 plays']);
});

describe('Discover row interactions', () => {
  it('shows exact saved results, resumes and new plays, then sorts numeric data and announces direction', async () => {
    Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
    const histogram = Array<number>(73).fill(0); histogram[16]=1; histogram[32]=1; histogram[40]=1;
    readCompleted.mockResolvedValue({ comparison:{completedGameCount:3,scoreHistogram:histogram,rulesetVersion:'points-v4'} });
    const host=document.createElement('div'); document.body.append(host); const root=createRoot(host);
    try {
      await act(async()=>root.render(<DiscoverScoreTable rows={rows} history={history} saved={new Set([ids[1]!])} metrics={metrics} hasMore />));
      const bodyRows = () => Array.from(host.querySelectorAll('.lineup-list > li'));
      const titles = () => bodyRows().map(r=>r.querySelector('strong')!.textContent);
      expect(titles()).toEqual(['Alpha','Beta','Gamma']);
      const [completed, active, fresh] = bodyRows();
      expect(completed!.textContent).toContain('16 pts · 67th percentile');
      expect(completed!.textContent).toContain('Results');
      expect(completed!.querySelector('a')?.getAttribute('href')).toContain('/results?');
      expect(completed!.querySelectorAll('a')).toHaveLength(1);
      expect(active!.textContent).toContain('Unrated · 0 plays');
      expect(active!.textContent).toContain('Resume');
      expect(fresh!.textContent).toContain('Play');
      expect(fresh!.querySelector('[data-difficulty="Easy"]')?.textContent).toBe('GA');
      expect(readCompleted).toHaveBeenCalledTimes(1);
      expect(readCompleted.mock.calls[0]?.[0]).toMatchObject({puzzleId:ids[0],puzzleDate:date});
      const select = host.querySelector('select')!;
      act(() => { select.value = 'plays'; select.dispatchEvent(new Event('change', { bubbles: true })); });
      expect(titles()).toEqual(['Gamma','Alpha','Beta']);
      expect(host.querySelector('[role=status]')?.textContent).toContain('Descending');
      expect(host.textContent).toContain('Sorted on this page.');
      act(() => host.querySelector('button')!.click());
      expect(titles()).toEqual(['Beta','Alpha','Gamma']);
      expect(host.querySelector('[role=status]')?.textContent).toContain('Ascending');
      expect(readCompleted).toHaveBeenCalledTimes(1);
    } finally {act(()=>root.unmount()); host.remove();}
  });

  it('selects one released date at a time, preserving exact actions and cancelling off-date comparisons', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const today = '2027-01-08';
    vi.useFakeTimers().setSystemTime(new Date(today + 'T12:00:00Z'));
    const yesterday = '2027-01-07';
    const current = { puzzleId: 'daily-' + today + '-editorial-12345678', puzzleDate: today, puzzleNumber: 257 };
    const main: OfficialDiscoverRow = { date: today, title: 'Daily Nine (All Eras)', href: '/daily/main/' + today,
      status: 'Play / resume', identity: current };
    const named = (i: number, day: string): OfficialDiscoverRow => ({
      ...rows[i]!, date: day, href: '/daily/editions/' + ids[i] + '?date=' + day,
      identity: { puzzleId: ids[i]!, puzzleDate: day, puzzleNumber: day === today ? 257 : 256 },
    });
    const games = [main, named(0, today), named(1, yesterday), named(2, yesterday)];
    const local: BrowserCompletedGameHistory = { status: 'ready', unreadableRecords: 0, games: [
      { ...game, ...current, score: 28, comparisonResultId: 'verified-primary' },
      { ...game, ...games[2]!.identity!, key: 'older-game' },
    ] };
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    const show = (day?: string, month?: string) => act(async () => root.render(<DiscoverScoreTable rows={games}
      display={{ today, earliest: '2026-12', day, ...(month ? { month } : {}) }}
      history={local} saved={new Set([ids[0]!])} metrics={{ ...metrics, [current.puzzleId]: { average: 18, plays: 4 } }} />));
    readCompleted.mockReset().mockImplementation(() => new Promise(() => {}));
    try {
      await show();
      const dates = () => [...host.querySelectorAll<HTMLAnchorElement>('.official-dates a')];
      expect(dates().map(el => el.textContent)).toEqual(['TodayJan 82 games', 'ThuJan 72 games']);
      expect(dates()[0]?.getAttribute('aria-current')).toBe('date');
      expect(host.querySelector('.official-month a')?.getAttribute('href')).toBe('/archive?month=2027-01&day=' + today);
      const links = () => [...host.querySelectorAll<HTMLAnchorElement>('a.lineup-row')];
      expect(links().map(link => link.querySelector('strong')?.textContent)).toEqual(['All Eras', 'Alpha']);
      expect(links()[0]?.textContent).toContain('Medium · 4 plays · 28/36 pts');
      expect(links()[0]?.getAttribute('href')).toBe('/results?dailyPuzzleId=' + current.puzzleId + '&date=' + today + '&puzzleNumber=257');
      expect(links()[1]?.getAttribute('href')).toBe(games[1]?.href);
      expect(links()[1]?.textContent).toContain('Medium · 4 plays');
      expect(links()[1]?.textContent).toContain('Resume');
      expect(links()[1]?.querySelector('[data-difficulty="Medium"]')?.textContent).toBe('9');
      expect(readCompleted).toHaveBeenCalledOnce();
      expect(readCompleted.mock.calls[0]?.[0]).toMatchObject({ puzzleId: current.puzzleId, excludedResultId: 'verified-primary' });
      const cancelDraft = vi.fn();
      window.addEventListener('ib:official-day', cancelDraft, { once: true });
      await act(async () => dates()[0]!.click());
      expect(cancelDraft).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
      await act(async () => dates()[1]!.click());
      expect(cancelDraft.mock.invocationCallOrder[0]).toBeLessThan(push.mock.invocationCallOrder[0]!);
      expect(push).toHaveBeenCalledWith('/archive?tab=official&day=' + yesterday, { scroll: false });
      await show(yesterday);
      expect(readCompleted.mock.calls[0]?.[1].aborted).toBe(true);
      expect(readCompleted.mock.calls[1]?.[0]).toMatchObject({ puzzleId: ids[1], puzzleDate: yesterday });
      expect(links().map(link => link.querySelector('strong')?.textContent)).toEqual(['Beta', 'Gamma']);
      expect(links()[1]?.textContent).toContain('Play');
      expect(links()[1]?.getAttribute('href')).toBe(games[3]?.href);
      await show(); // Browser Back supplies the previous route's props.
      expect(dates()[0]?.getAttribute('aria-current')).toBe('date');
      await show(yesterday, '2027-01');
      const archived = host.querySelector<HTMLAnchorElement>('.daily-calendar a[aria-current="date"]')!;
      expect(archived.getAttribute('href')).toBe('/archive?month=2027-01&day=' + yesterday);
      expect(archived.getAttribute('aria-label')).toBe('Jan 7, 2027 · 2 games');
      expect(links().map(link => link.querySelector('strong')?.textContent)).toEqual(['Beta', 'Gamma']);
      expect(host.querySelectorAll('.daily-calendar button[disabled]')).toHaveLength(29);
      expect(host.querySelector('.month-jump')).toBeTruthy();
      const reads = readCompleted.mock.calls.length;
      await show('2027-01-01', '2027-01');
      expect(host.textContent).toContain('No games available for Jan 1, 2027.');
      expect(links()).toHaveLength(0);
      expect(readCompleted).toHaveBeenCalledTimes(reads);
      expect(readCompleted.mock.calls.at(-1)?.[1].aborted).toBe(true);
    } finally { act(() => root.unmount()); host.remove(); vi.useRealTimers(); }
  });
});
