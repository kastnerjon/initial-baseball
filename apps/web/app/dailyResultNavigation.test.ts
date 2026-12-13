import { describe, expect, it } from 'vitest';
import { dailyResultPath, readDailyResultSelection } from './dailyResultNavigation';
describe('retained Daily result links', () => {
  it.each(['daily-2026-12-06', 'daily-2026-12-06-editorial-12345678',
    'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08'])('round trips %s without attempt credentials', puzzleId => {
    const identity = { puzzleId, puzzleDate: '2026-12-06', puzzleNumber: 224 };
    const url = dailyResultPath(identity);
    expect(readDailyResultSelection(new URLSearchParams(url.split('?')[1]))).toEqual(identity);
  });
  it('rejects invalid dates, identity, duplicate params, wrong mode and number', () => {
    for (const query of [
      'dailyPuzzleId=daily-2026-12-06&date=2026-12-07&puzzleNumber=224',
      'dailyPuzzleId=daily-2026-02-30&date=2026-02-30&puzzleNumber=224',
      'dailyPuzzleId=daily-2026-12-06&date=2026-12-06&puzzleNumber=0',
      'dailyPuzzleId=daily-2026-12-06&date=2026-12-06&date=2026-12-07&puzzleNumber=224',
      'dailyPuzzleId=daily-2026-12-06&date=2026-12-06&puzzleNumber=224&archivePuzzleId=archive-beta-v1-daily-7',
    ]) expect(readDailyResultSelection(new URLSearchParams(query))).toBeNull();
  });
});
