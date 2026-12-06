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
      <p>Your scorecards, all in one place.</p>
    </header>
    <p className="library-note">Saved on this device · clearing site data removes history.</p>
    <ResultsView originalPrimaryReplayEnabled={isOriginalPrimaryArchiveReplayVisible()} />
  </section></main>;
}
