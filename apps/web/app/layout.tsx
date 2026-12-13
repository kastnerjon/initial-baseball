import type { JSX } from 'react';
import type { Metadata } from 'next';
import { PlayerNavigation } from './components/PlayerNavigation';
import { isOfficialDailyEditionChooserVisible } from './serverOfficialDailyEditionChoice';
import { isOfficialDailyArchiveVisible } from './serverOfficialDailyArchiveSection';
import { isCustomLineupV2GameplayTransportEnabled } from './serverCustomLineupV2GameplayHttp';
import './styles.css';
import './daily-shell.css';
import './daily-game.css';
import './daily-at-bat-progress.css';
import './daily-results.css';
import './daily-score-distributions.css';
import './daily-leaderboard.css';
import './daily-scoreboard.css';
import './daily-your-nine.css';
import './daily-responsive.css';
import './archive/discover.css';

export const metadata: Metadata = {
  title: 'Initial Baseball',
  description: 'A daily baseball initials guessing game.',
  openGraph: {
    title: 'Initial Baseball',
    description: 'A daily baseball initials guessing game.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }): JSX.Element {
  return (
    <html lang="en">
      <body>
        <PlayerNavigation
          chooserAvailable={isOfficialDailyEditionChooserVisible()}
          archiveAvailable={isOfficialDailyArchiveVisible()}
          createAvailable={process.env.CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED === 'true' && isCustomLineupV2GameplayTransportEnabled()}
        />
        {children}
      </body>
    </html>
  );
}
