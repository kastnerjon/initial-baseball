import type { JSX } from 'react';
import type { Metadata } from 'next';
import { ResultsView } from './ResultsView';
import { isOriginalPrimaryArchiveReplayVisible } from '../serverOfficialDailyArchiveSection';
import './results.css';

export const metadata: Metadata = {
  title: 'My Results · Initial Baseball',
  robots: { index: false, follow: false },
};

export default function MyResultsPage(): JSX.Element {
  return <main className="page-shell"><section className="daily-card player-library">
    <header className="library-heading">
      <p className="eyebrow">My Baseball</p>
      <h1>My Results</h1>
      <p>Your completed lineups on this device.</p>
    </header>
    <p className="library-note">Results on other devices do not appear here. Clearing site data removes this history.</p>
    <ResultsView originalPrimaryReplayEnabled={isOriginalPrimaryArchiveReplayVisible()} />
  </section></main>;
}
