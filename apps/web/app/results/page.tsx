import './games-search.css';
import './my-games.css';
import React, { type JSX } from 'react';
import type { Metadata } from 'next';
import { AccountGameResultsView } from './AccountGameResultsView';
import { primarySignedCutover } from '../primarySignedCohort';
import { creatorAuthEnvironment } from '../serverCreatorAccountAuth';
import { isOfficialDailyEditionChooserVisible } from '../serverOfficialDailyEditionChoice';
import { isOfficialDailyArchiveVisible, isOriginalPrimaryArchiveReplayVisible } from '../serverOfficialDailyArchiveSection';

export const metadata: Metadata = {
  title: 'My Games · Initial Baseball',
  robots: { index: false, follow: false },
};

export default function MyResultsPage(): JSX.Element {
  const accountOrigin = process.env.ACCOUNT_GAME_RESULTS_ENABLED === 'true' ? creatorAuthEnvironment()?.origin ?? null : null;
  return <main className="page-shell"><section className="daily-card player-library">
    <header className="library-heading player-collection-heading"><h1>My Games</h1></header>
    <AccountGameResultsView datedMain={isOfficialDailyEditionChooserVisible() || isOfficialDailyArchiveVisible()} accountOrigin={accountOrigin} signedCutover={accountOrigin === null ? null : primarySignedCutover()} originalPrimaryReplayEnabled={isOriginalPrimaryArchiveReplayVisible()} />
  </section></main>;
}
