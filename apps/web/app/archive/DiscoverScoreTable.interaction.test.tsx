// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { BrowserCompletedGame, BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
import type { OfficialDiscoverRow } from './OfficialDiscoverRows';
const readCompleted = vi.hoisted(() => vi.fn());
vi.mock('../dailyNineComparisonClient', () => ({ createBrowserDailyNineComparisonClient: () => ({ readCompleted }) }));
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

describe('Discover score table interactions', () => {
  it('shows exact saved results, resumes and new plays, then sorts numeric data and announces direction', async () => {
    Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
    const histogram = Array<number>(73).fill(0); histogram[16]=1; histogram[32]=1; histogram[40]=1;
    readCompleted.mockResolvedValue({ comparison:{completedGameCount:3,scoreHistogram:histogram,rulesetVersion:'points-v4'} });
    const host=document.createElement('div'); document.body.append(host); const root=createRoot(host);
    try {
      await act(async()=>root.render(<DiscoverScoreTable rows={rows} history={history} saved={new Set([ids[1]!])} metrics={metrics} hasMore />));
      const bodyRows = () => Array.from(host.querySelectorAll<HTMLTableRowElement>('tbody tr'));
      const titles = () => bodyRows().map(r=>r.cells[1]!.textContent);
      expect(titles()).toEqual(['Alpha','Beta','Gamma']);
      expect(bodyRows()[0]!.cells[5]!.textContent).toBe('16');
      expect(bodyRows()[0]!.cells[6]!.textContent).toBe('67%');
      expect(bodyRows()[0]!.cells[5]!.querySelector('a')?.getAttribute('href')).toContain('/results?');
      expect(bodyRows()[1]!.cells[2]!.textContent).toBe('0');
      expect(bodyRows()[1]!.cells[3]!.textContent).toBe('N/A');
      expect(bodyRows()[1]!.cells[5]!.textContent).toBe('Resume');
      expect(bodyRows()[2]!.cells[5]!.textContent).toBe('Play');
      expect(readCompleted).toHaveBeenCalledTimes(1);
      expect(readCompleted.mock.calls[0]?.[0]).toMatchObject({puzzleId:ids[0],puzzleDate:date});
      const button=Array.from(host.querySelectorAll('th button')).find(b=>b.textContent?.startsWith('Plays')) as HTMLButtonElement;
      act(()=>button.click()); expect(titles()).toEqual(['Gamma','Alpha','Beta']);
      expect(button.parentElement?.getAttribute('aria-sort')).toBe('descending');
      expect(host.textContent).toContain('Sorted on this page.');
      act(()=>button.click()); expect(titles()).toEqual(['Beta','Alpha','Gamma']);
      expect(button.parentElement?.getAttribute('aria-sort')).toBe('ascending');
    } finally {act(()=>root.unmount()); host.remove();}
  });
});
