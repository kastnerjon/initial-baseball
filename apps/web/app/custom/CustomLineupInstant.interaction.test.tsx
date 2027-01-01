// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { CustomLineupGame } from './CustomLineupGame';
import { revealLocal, restoreDepth, type Active } from './customAttempt';

const id = 'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
function bundle(pitchNumber: number): Active['hintBundle'] {
  return { pitchNumber, revealedCount: 0,
    hints: (['debut_year','main_decade','teams','stats'] as const).map((hintType,i) => ({
      hintType, hintLabel: hintType === 'debut_year' ? 'First MLB season' : hintType,
      hintValue: hintType === 'debut_year' ? String(1986 + pitchNumber) : 'clue-' + pitchNumber + '-' + i,
      slot: (i+1) as 1|2|3|4,
    })),
    checkpoints: ([1,2,3,4] as const).map(revealedCount => ({
      revealedCount, progressionToken: 'signed-' + pitchNumber + '-' + revealedCount,
    })) };
}
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

it('keeps higher hint depth and a newer anchor when stale tabs reveal locally', () => {
  const opening: Active = { puzzleId: id, progressionToken: 'opening', hintBundle: bundle(1),
    rulesetVersion:'points-v4', attemptMode:'reserved', strikeLimit:3,
    atBats:[1,2,3].map(pitchNumber=>({pitchNumber,initials:'AB'})),
    attemptProgress:{strikeCount:0,completedAtBats:[]} };
  const next: Active = { ...opening, progressionToken: 'next', hintBundle: bundle(2) };
  const one = revealLocal(opening, opening);
  revealLocal(opening, one);
  revealLocal(next, next);
  // A stale first-batter tab must not erase the next batter's saved depth.
  revealLocal(opening, opening);
  expect(restoreDepth(opening).hintBundle.revealedCount).toBe(2);
  expect(restoreDepth(next).hintBundle.revealedCount).toBe(1);
  expect(restoreDepth(next).progressionToken).toBe('signed-2-1');
});

it.each([false, true])('keeps hints and advancement local, restores depth and submits one signed action (comparison %s)', async comparisonEnabled => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('navigator', {locks:{request: (_key:string,_opts:unknown,fn:()=>unknown) => fn()}});
  const calls: string[] = [];
  const bodies: unknown[] = [];
  vi.stubGlobal('fetch', async (url:string, init:RequestInit) => {
    const action = url.split('/').at(-1)!;
    calls.push(action);
    if (action === 'comparison') {
      expect(new Headers(init.headers).get('x-ib-comparison')).toBe('active-v1');
      expect(init.body).toBeUndefined();
      return Response.json({ atBatCount: 3, peerCount: 1,
        buckets: [0, 1, 2, 3].map(pitchNumber => ({ pitchNumber, points: pitchNumber === 0 ? 12 : 4, count: 1 })),
        leaderboard: [{ rank: 1, points: 12, displayName: 'Peer Name', isSelf: false }],
      });
    }
    expect(new Headers(init.headers).get('x-ib-hints')).toBe('current-v1');
    if (action === 'bootstrap') return Response.json({
      puzzleId:id,attemptMode:'reserved',strikeLimit:2,rulesetVersion:'points-v4',
      atBats:[1,2,3].map(pitchNumber=>({pitchNumber,initials:'AB'})),
      progressionToken:'opening',hintBundle:bundle(1),attemptProgress:{strikeCount:0,completedAtBats:[]},
    });
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({ kind:'terminal',completed:false,revision:2,progressionToken:'next',
      hintBundle:bundle(2),result:{kind:'strikeout',outcome:'K',strikeCount:2,revealedCount:1,source:'strikeout'},
      reveal:{playerId:'ibp_'+'a'.repeat(20),displayName:'Resolved Player',playerType:'hitter',
        primaryPosition:'SS',yearsPlayedDisplay:'1980–2000',teamIds:['NYM'],
        career:{lines:[{kind:'hitter',stats:{HR:40}}]},seasons:[]} });
  });
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  const click=async(selector:string)=>act(async()=>{host.querySelector<HTMLButtonElement>(selector)!.click();});
  try {
    await act(async()=>root.render(<CustomLineupGame puzzleId={id} comparisonEnabled={comparisonEnabled}/>));
    expect(host.querySelector('.hint-slot-debut_year')?.textContent).toContain('First MLB season');
    expect(host.textContent).not.toContain('1987');
    expect(host.textContent).not.toContain('clue-');
    await click('.button-hint');
    expect(host.querySelector('.hint-slot-debut_year .hint-value')?.textContent).toBe('1987');
    expect(host.textContent).not.toContain('clue-1-1');
    expect(calls).toEqual(comparisonEnabled ? ['bootstrap', 'comparison'] : ['bootstrap']);
    if (comparisonEnabled) {
      expect(host.querySelector('.your-nine-current-average')?.textContent).toBe('AVG 4.0');
      expect(host.textContent).toContain('Peer Name');
    }
    await act(async()=>root.render(<CustomLineupGame key="reload" puzzleId={id} comparisonEnabled={comparisonEnabled}/>));
    expect(host.querySelector('.hint-slot-debut_year .hint-value')?.textContent).toBe('1987');
    await click('.button-give-up');
    await click('.give-up-confirmation-yes');
    expect(bodies).toEqual([{progressionToken:'signed-1-1',giveUp:true}]);
    expect(host.textContent).toContain('Resolved Player');
    const controls = '.at-bat-detail-controls button';
    expect(Array.from(host.querySelectorAll(controls), button => button.textContent))
      .toEqual(comparisonEnabled ? ['Full career stats', 'How others scored'] : ['Full career stats']);
    expect(host.querySelector(controls)?.getAttribute('aria-expanded')).toBe('false');
    await click(controls);
    expect(host.querySelector<HTMLElement>('.player-season-stats')?.hidden).toBe(false);
    if (comparisonEnabled) {
      await click(controls + ':last-child');
      expect(host.querySelector<HTMLElement>('.player-season-stats')?.hidden).toBe(true);
      expect(host.querySelector<HTMLElement>('.at-bat-distribution-disclosure')?.hidden).toBe(false);
    }
    await click('.button-next-at-bat');
    expect(host.textContent).toContain('At bat 2 of 3');
    expect(host.textContent).not.toContain('1988');
    expect(host.textContent).not.toContain('clue-');
    await click('.button-hint');
    expect(host.querySelector('.hint-slot-debut_year .hint-value')?.textContent).toBe('1988');
    expect(calls).toEqual(comparisonEnabled
      ? ['bootstrap', 'comparison', 'bootstrap', 'comparison', 'resolve']
      : ['bootstrap', 'bootstrap', 'resolve']);
  } finally {act(()=>root.unmount()); host.remove();}
});

it.each([
  [410,'lineup_retired',true,window.location.origin],
  [410,'lineup_retired',true,null],
  [410,'lineup_retired',true,'https://other.example.test'],
  [410,'other',false,null],[503,'lineup_retired',false,null],[404,'not_found',false,null],
] as const)(
  'offers only available recovery paths (%s, %s, closed %s, origin %s)', async (status,error,closed,accountOrigin) => {
    vi.stubGlobal('React',React);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    vi.stubGlobal('navigator',{locks:{request:(_key:string,_opts:unknown,fn:()=>unknown)=>fn()}});
    const fetcher=vi.fn(async()=>Response.json({error},{status}));
    vi.stubGlobal('fetch',fetcher);
    const host=document.createElement('div');
    const root=createRoot(host);
    try {
      await act(async()=>{root.render(<CustomLineupGame puzzleId={id} displayTitle="Old title" accountOrigin={accountOrigin}/>);});
      expect(host.textContent?.includes('Try again')).toBe(!closed);
      expect(host.textContent?.includes('no longer available to new players')).toBe(closed);
      if (closed) {
        expect(host.textContent).not.toContain('Old title');
        expect(host.querySelector('button')).toBeNull();
        expect(host.querySelector('a[href="/archive"]')?.textContent).toBe('Explore other lineups');
        if (accountOrigin !== window.location.origin) {
          expect(host.querySelector('a[href="/account"]')).toBeNull();
          expect(host.textContent).not.toMatch(/sign in/i);
          expect(host.textContent).toContain('Return to the browser');
          return;
        }
        const signIn=host.querySelector<HTMLAnchorElement>('a[href="/account"]')!;
        expect(signIn.textContent).toBe('Sign in');
        signIn.addEventListener('click',e=>e.preventDefault());
        signIn.click();
        expect(JSON.parse(sessionStorage.getItem('ib:custom-return:v1')!).path).toBe('/custom/'+id);
        expect(fetcher).toHaveBeenCalledOnce();
      }
    } finally { await act(async()=>root.unmount()); sessionStorage.clear(); }
  });
