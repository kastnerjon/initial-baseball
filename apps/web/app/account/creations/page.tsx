import type { JSX } from 'react';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { creatorAuthEnvironment, creatorAuthPageHostAllowed } from '../../serverCreatorAccountAuth';
import { isCustomLineupCreatorAttributionEnabled } from '../../serverCustomLineupV2CreatorAttribution';
import { isCommunityEnabled } from '../../serverCommunity';
import { isOfficialDailyArchiveVisible } from '../../serverOfficialDailyArchiveSection';
import MyCreationsClient from './MyCreationsClient';

export const dynamic = 'force-dynamic';

export default async function MyCreationsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }): Promise<JSX.Element> {
  const config = creatorAuthEnvironment();
  if (!config || !creatorAuthPageHostAllowed(config, (await headers()).get('host'))) notFound();
  return <MyCreationsClient publicBrowse={isOfficialDailyArchiveVisible() && isCommunityEnabled()} initialTab={(await searchParams).tab === 'drafts' ? 'drafts' : 'saved'}
    reportsEnabled={process.env.CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED==='true' && process.env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED==='true'} attributionEnabled={isCustomLineupCreatorAttributionEnabled()} cloudDraftsEnabled={process.env.CUSTOM_LINEUP_ACCOUNT_DRAFTS_ENABLED === 'true'} />;
}
