import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { CustomLineupCompletedResults } from './CustomLineupCompletedResults';

vi.mock('../components/AccountLineupGate', () => ({useAccountLineupContext: () => null}));
vi.mock('./CustomLineupScorecard', () => ({CustomLineupScorecard: () => null}));
vi.mock('./customLineupResultShare', () => ({createCustomLineupResultShareText: () => 'Shared result'}));
(globalThis as Record<string, unknown>).React = React;

it('explains link access without claiming privacy and keeps sharing gated on a saved result', () => {
  const render = (admission: 'saved'|'saving'|'private'|'error') => renderToStaticMarkup(
    <CustomLineupCompletedResults puzzleId="fixture" atBats={[]} completedAtBats={[]} answers={{}}
      strikeLimit={3} admission={admission} retryAdmission={() => {}}
      comparisonEnabled={false} completionDisplayEnabled={false} />);
  const html = render('saved');
  expect(html).toContain('Anyone with the link can play.');
  expect(html).not.toMatch(/private|unlisted/i);
  const share = html.slice(html.indexOf('aria-label="Share Result"'));
  expect(share).toContain('<h2 class="your-nine-heading">Share Result</h2>');
  expect(share).toContain('Shared result');
  expect(share).toContain('>Copy<');
  expect(share).not.toMatch(/ hidden|aria-expanded/);
  for (const state of ['saving','private','error'] as const) expect(render(state)).not.toContain('Share Result');
});
