import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { CustomLineupCompletedResults } from './CustomLineupCompletedResults';

vi.mock('../components/AccountLineupGate', () => ({useAccountLineupContext: () => null}));
vi.mock('./CustomLineupScorecard', () => ({CustomLineupScorecard: () => null}));
vi.mock('./customLineupResultShare', () => ({createCustomLineupResultShareText: () => 'Shared result'}));
vi.mock('../components/DailyShareCard', () => ({DailyShareCard: () => null}));

it('explains link access without claiming privacy and keeps sharing gated on a saved result', () => {
  const render = (admission: 'saved'|'private'|'error') => renderToStaticMarkup(
    <CustomLineupCompletedResults puzzleId="fixture" atBats={[]} completedAtBats={[]} answers={{}}
      strikeLimit={3} admission={admission} retryAdmission={() => {}}
      comparisonEnabled={false} completionDisplayEnabled={false} />);
  const html = render('saved');
  expect(html).toContain('Anyone with the link can play.');
  expect(html).not.toMatch(/private|unlisted/i);
  for (const state of ['private','error'] as const) expect(render(state)).not.toContain('Share Result');
});
