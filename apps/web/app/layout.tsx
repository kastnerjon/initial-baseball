import type { JSX } from 'react';
import type { Metadata } from 'next';
import { SignedGameCompletionRecovery } from './components/SignedGameCompletionRecovery';
import { isAuthoritativeOriginalPrimaryReadEnabled } from './originalPrimaryReadAvailability';
import { HighlightsProvider } from './components/PostgameHighlights';
import { TodayProvider } from './components/TodayLineups';
import { primarySignedCutover } from './primarySignedCohort';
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
import './archive/discover-official.css';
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
  let cutoff: string | null | false = null;
  try { cutoff = primarySignedCutover(); } catch { cutoff = false; }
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
    {children}
  </>;
  return (
    <html lang="en">
      <body>
        {compact && isOfficialDailyEditionChooserVisible() && isAuthoritativeOriginalPrimaryReadEnabled() ? <TodayProvider cutoff={cutoff}
          origin={process.env.ACCOUNT_GAME_RESULTS_ENABLED === 'true' ? accountOrigin : null}>{content}</TodayProvider>
          : compact ? <HighlightsProvider>{content}</HighlightsProvider>
          : featuredAvailable ? <FeaturedLineupIdentityProvider>{content}</FeaturedLineupIdentityProvider> : content}
      </body>
    </html>
  );
}
