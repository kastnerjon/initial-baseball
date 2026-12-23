import type { JSX } from 'react';
import type { Metadata } from 'next';
import { AccountGameResultsView } from './AccountGameResultsView';
import { primarySignedCutover } from '../primarySignedCohort';
import { creatorAuthEnvironment } from '../serverCreatorAccountAuth';
import { isOriginalPrimaryArchiveReplayVisible } from '../serverOfficialDailyArchiveSection';
import './results.css';

export const metadata: Metadata = {
  title: 'My Results · Initial Baseball',
  robots: { index: false, follow: false },
};

export default function MyResultsPage(): JSX.Element {
  const accountOrigin = process.env.ACCOUNT_GAME_RESULTS_ENABLED === 'true' ? creatorAuthEnvironment()?.origin ?? null : null;
  return <main className="page-shell"><section className="daily-card player-library">
    <header className="library-heading">
      <p className="eyebrow">My Baseball</p>
      <h1>My Results</h1>
      <p>Your scorecards, all in one place.</p>
    </header>
    <AccountGameResultsView accountOrigin={accountOrigin} signedCutover={accountOrigin === null ? null : primarySignedCutover()} originalPrimaryReplayEnabled={isOriginalPrimaryArchiveReplayVisible()} />
  </section></main>;
}
