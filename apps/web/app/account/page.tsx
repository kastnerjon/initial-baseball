import type { JSX } from 'react';
import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import AccountClient from './AccountClient';
import { creatorAuthEnvironment, creatorAuthPageHostAllowed, creatorEmailOtpEnabled, creatorOAuthProviders } from '../serverCreatorAccountAuth';

import { accountProfileEnabled } from '../serverAccountProfile';

export const dynamic = 'force-dynamic';

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ status?: string }> }): Promise<JSX.Element> {
  const config = creatorAuthEnvironment();
  if (!config || !creatorAuthPageHostAllowed(config, (await headers()).get('host'))) notFound();
  const { status } = await searchParams;
  return <AccountClient status={status} emailOtpEnabled={creatorEmailOtpEnabled()} oauthProviders={creatorOAuthProviders()} profileEnabled={accountProfileEnabled()} accountResultsEnabled={process.env.ACCOUNT_GAME_RESULTS_ENABLED === 'true'} cloudDraftsEnabled={process.env.CUSTOM_LINEUP_ACCOUNT_DRAFTS_ENABLED === 'true'} />;
}
