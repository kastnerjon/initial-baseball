import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OfficialDateHeading, officialDateChoiceStatus } from './OfficialDateHeading';
import type { OfficialDateLineupChoice } from '../serverOfficialDateLineupSelector';
import type { BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
const date = '2026-12-06', id = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
const main: OfficialDateLineupChoice = { kind: 'main', puzzleId: 'daily-2026-12-06-editorial-12345678',
  puzzleNumber: 224, title: 'Main lineup', href: '/archive/original/2026-12-06/daily-2026-12-06-editorial-12345678' };
const named: OfficialDateLineupChoice = { kind: 'named', puzzleId: id, puzzleNumber: 224, title: 'Retro',
  href: '/daily/editions/'+id+'?date='+date };
const current = { kind: 'named' as const, puzzleId: id, title: 'Retro' };
describe('official date heading', () => {
  it('shows compact date and title without a false dropdown when no alternate is admitted', () => {
    const html = renderToStaticMarkup(<OfficialDateHeading puzzleDate={date} current={current} selector={null} practice />);
    expect(html).toContain('<time dateTime="2026-12-06">12/6</time>');
    expect(html).toContain('Retro'); expect(html).toContain('Practice');
    expect(html).not.toContain('<details');
  });
  it('links exact same-day alternatives and marks the current lineup without reopening it', () => {
    const html = renderToStaticMarkup(<OfficialDateHeading puzzleDate={date} current={current}
      selector={{ puzzleDate: date, choices: [main, named], moreHref: '/archive?date=2026-12-06' }} />);
    expect(html).toContain('Switch lineups for '+date);
    expect(html).toContain('href="'+main.href+'"');
    expect(html).toContain('aria-current="page"');
    expect(html).not.toContain('href="'+named.href+'"');
    expect(html).toContain('More lineups on this date');
  });
  it('uses only exact completed history for display; does not infer unplayed', () => {
    const game = { mode: 'Daily', rulesetVersion: 'points-v4', puzzleId: main.puzzleId, puzzleDate: date, puzzleNumber: 224 };
    const history = { status: 'ready', games: [game], unreadableRecords: 0 } as BrowserCompletedGameHistory;
    expect(officialDateChoiceStatus(main, current, date, history)).toBe('Results');
    expect(officialDateChoiceStatus(main, current, '2026-12-07', history)).toBe('Play / resume');
    expect(officialDateChoiceStatus(main, current, date, null)).toBe('Play / resume');
    expect(officialDateChoiceStatus(named, current, date, history)).toBe('Current');
    expect(officialDateChoiceStatus(main, { kind: 'main', puzzleId: 'different-primary', title: 'Main lineup' }, date, history)).toBe('Results');
  });
});
