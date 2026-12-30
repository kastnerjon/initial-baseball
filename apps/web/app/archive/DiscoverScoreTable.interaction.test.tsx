// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { BrowserCompletedGame, BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
import type { OfficialDiscoverRow } from './OfficialDiscoverRows';
const readCompleted = vi.hoisted(() => vi.fn());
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
      expect(active!.textContent).toContain('0 plays · Unrated');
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
});
