import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import MyResultsPage from './page';

vi.mock('./AccountGameResultsView', () => ({ AccountGameResultsView: () => null }));
vi.mock('../primarySignedCohort', () => ({ primarySignedCutover: () => null }));
vi.mock('../serverCreatorAccountAuth', () => ({ creatorAuthEnvironment: () => null }));
vi.mock('../serverOfficialDailyEditionChoice', () => ({ isOfficialDailyEditionChooserVisible: () => false }));
vi.mock('../serverOfficialDailyArchiveSection', () => ({
  isOfficialDailyArchiveVisible: () => true,
  isOriginalPrimaryArchiveReplayVisible: () => true,
}));

it('renders the visible My Games collection heading even without an account origin', () => {
  const html = renderToStaticMarkup(<MyResultsPage />);
  expect(html).toContain('<header class="library-heading player-collection-heading"><h1>My Games</h1></header>');
  expect(html.match(/<h1\b/g)).toHaveLength(1);
});
