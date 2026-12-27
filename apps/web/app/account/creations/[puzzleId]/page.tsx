import type { JSX } from 'react';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { creatorAuthEnvironment, creatorAuthPageHostAllowed } from '../../../serverCreatorAccountAuth';
import { isCustomLineupCreatorAttributionEnabled } from '../../../serverCustomLineupV2CreatorAttribution';
import { CreatorReport } from '../../../components/CreatorReport';
import { isCommunityEnabled } from '../../../serverCommunity';
export const metadata={title:'Creator view · Initial Baseball',robots:{index:false,follow:false}};

export const dynamic = 'force-dynamic';

export default async function CreatorPage({params}:{params:Promise<{puzzleId:string}>}): Promise<JSX.Element> {
  const config = creatorAuthEnvironment();
  if (!config || !creatorAuthPageHostAllowed(config, (await headers()).get('host'))) notFound();
  const {puzzleId}=await params;
  if(!/^custom-lineup-v2-[0-9a-f-]{36}$/.test(puzzleId))notFound();
  return <CreatorReport key={puzzleId} puzzleId={puzzleId} communityEnabled={isCommunityEnabled()}
    attributionEnabled={isCustomLineupCreatorAttributionEnabled()}/>;
}
