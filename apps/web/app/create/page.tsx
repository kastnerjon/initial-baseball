import React, { type JSX } from 'react';
import { notFound } from 'next/navigation';
import { CustomNineCreatorView } from '../admin/custom-nine/CustomNineCreatorView';
import { isCustomLineupV2GameplayTransportEnabled } from '../serverCustomLineupV2GameplayHttp';
import '../admin/custom-nine/custom-nine-creator.css';
import { isCustomBuilderVisualPreview } from '../customBuilderVisualPreview';
import AccountCustomLineupBuilder from './AccountCustomLineupBuilder';
import { isCommunityEnabled } from '../serverCommunity';

export const dynamic = 'force-dynamic';

/** Default-off guest draft builder. Issuance is separately account-gated by the server. */
export default function CreateLineupPage(): JSX.Element {
  const visualOnly = isCustomBuilderVisualPreview();
  const enabled = process.env.CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED === 'true'
    && isCustomLineupV2GameplayTransportEnabled();
  if (!enabled && !visualOnly) notFound();
  if (enabled && process.env.CUSTOM_LINEUP_ACCOUNT_DRAFTS_ENABLED === 'true') return <AccountCustomLineupBuilder
    communityEnabled={isCommunityEnabled()} gameplayAvailable={true}
    variableStrikesAvailable={process.env.CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED === 'true'}/>;
  return <CustomNineCreatorView mode="v2" audience="public" gameplayAvailable={enabled} visualOnly={visualOnly}
    variableStrikesAvailable={enabled && process.env.CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED === 'true'} />;
}
