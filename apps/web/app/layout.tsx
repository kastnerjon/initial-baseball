import type { JSX } from 'react';
import type { Metadata } from 'next';
import { SignedGameCompletionRecovery } from './components/SignedGameCompletionRecovery';
import { HighlightsProvider } from './components/PostgameHighlights';
import { PlayerNavigation } from './components/PlayerNavigation';
import { FeaturedLineupIdentityProvider } from './components/FeaturedLineupNavigation';
import { isCommunityEnabled } from './serverCommunity';
import { isFeaturedLineupTickerEnabled } from './featuredLineup';
import { isOfficialDailyEditionChooserVisible } from './serverOfficialDailyEditionChoice';
import { isOfficialDailyArchiveVisible } from './serverOfficialDailyArchiveSection';
import { isCustomLineupV2GameplayTransportEnabled } from './serverCustomLineupV2GameplayHttp';
import { creatorAuthEnvironment } from './serverCreatorAccountAuth';
import { isCustomBuilderVisualPreview } from './customBuilderVisualPreview';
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
import './daily-refined-gameplay.css';
import './archive/discover.css';
import './account/creator-account.css';
import './results/results.css';
import './player-surfaces.css';

export const metadata: Metadata = {
  title: 'Initial Baseball',
  description: 'A daily baseball initials guessing game.',
  openGraph: {
    title: 'Initial Baseball',
    description: 'A daily baseball initials guessing game.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }): JSX.Element {
  const compact = isOfficialDailyArchiveVisible() && isCommunityEnabled();
  const featuredAvailable = !compact && isFeaturedLineupTickerEnabled();
  const accountOrigin = creatorAuthEnvironment()?.origin ?? null;
  const content = <>
    {process.env.PRIMARY_DAILY_SIGNED_FROM ? <SignedGameCompletionRecovery /> : null}
    <PlayerNavigation compact={compact}
      chooserAvailable={isOfficialDailyEditionChooserVisible()}
      archiveAvailable={isOfficialDailyArchiveVisible()}
      createAvailable={(process.env.CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED === 'true' && isCustomLineupV2GameplayTransportEnabled()) || isCustomBuilderVisualPreview()}
      featuredAvailable={featuredAvailable}
      accountOrigin={accountOrigin}
      customAvailable={isCustomLineupV2GameplayTransportEnabled()}
    />
    {compact ? <HighlightsProvider>{children}</HighlightsProvider> : children}
  </>;
  return (
    <html lang="en">
      <body>
        {featuredAvailable ? <FeaturedLineupIdentityProvider>{content}</FeaturedLineupIdentityProvider> : content}
      </body>
    </html>
  );
}
