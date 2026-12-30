import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../serverGameCreators',()=>({gameUsernamesEnabled:vi.fn(()=>false),lineupWithUsername:vi.fn(async()=>null)}));
import {gameUsernamesEnabled,lineupWithUsername} from '../../serverGameCreators';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => { throw Error('NOT_FOUND'); }),
}));
vi.mock('../../serverCustomLineupV2GameplayHttp', () => ({
  isCustomLineupV2GameplayTransportEnabled: vi.fn(() => false),
}));
vi.mock('../CustomLineupGame', () => ({
  CustomLineupGame: ({ puzzleId, displayTitle, completionDisplayEnabled, comparisonEnabled, creatorAlias }: {
    puzzleId: string; displayTitle?: string | null; completionDisplayEnabled?: boolean; comparisonEnabled?: boolean; creatorAlias?: string | null;
  }) => React.createElement('div', {
    'data-testid': 'custom-game', 'data-completion-enabled': String(completionDisplayEnabled), 'data-comparison-enabled':String(comparisonEnabled),
  }, puzzleId, displayTitle, creatorAlias),
}));
vi.mock('../../serverCustomLineupV2CreatorAttribution',()=>({isCustomLineupCreatorAttributionEnabled:vi.fn(()=>false),readCustomLineupDisplayMetadata:vi.fn(async()=>null)}));
vi.mock('../../serverCustomLineupV2CompetitiveRead',()=>({isCustomLineupV2CompetitiveReadEnabled:vi.fn(()=>false)}));
vi.mock('../../serverCustomV2CompletionDisplayHttp', () => ({
  isCustomV2CompletionDisplayHttpEnabled: vi.fn(() => false),
}));
vi.mock('../../serverCustomLineupV2DisplayTitle', () => ({
  readCustomLineupV2DisplayTitle: vi.fn(async () => null),
}));
import { readCustomLineupV2DisplayTitle } from '../../serverCustomLineupV2DisplayTitle';
import { isCustomLineupV2GameplayTransportEnabled }
  from '../../serverCustomLineupV2GameplayHttp';
import { isCustomV2CompletionDisplayHttpEnabled }
  from '../../serverCustomV2CompletionDisplayHttp';
import { isCustomLineupV2CompetitiveReadEnabled } from '../../serverCustomLineupV2CompetitiveRead';
import {isCustomLineupCreatorAttributionEnabled,readCustomLineupDisplayMetadata} from '../../serverCustomLineupV2CreatorAttribution';
import CustomLineupPage, { metadata } from './page';

const ID='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
beforeEach(()=>{
  vi.clearAllMocks();
  vi.mocked(isCustomLineupV2GameplayTransportEnabled).mockReturnValue(false);
  vi.mocked(isCustomV2CompletionDisplayHttpEnabled).mockReturnValue(false);
  vi.mocked(isCustomLineupV2CompetitiveReadEnabled).mockReturnValue(false);
  vi.mocked(isCustomLineupCreatorAttributionEnabled).mockReturnValue(false);
});
describe('Custom v2 page release boundary',()=>{
  it('keeps every unlisted challenge non-indexable without exposing challenge details',()=>{
    expect(metadata.title).toBe('Custom Lineup | Initial Baseball');
    expect(metadata.description).toBe('An unlisted baseball initials challenge.');
    expect(metadata.robots).toEqual({ index: false, follow: false, nocache: true });
    expect(metadata.referrer).toBe('no-referrer');
    const exported = JSON.stringify(metadata);
    for (const forbidden of [ID, 'ibp_', 'canonicalPlayerIds', 'clueSnapshot', 'PRIVATE_ANSWER']) {
      expect(exported).not.toContain(forbidden);
    }
  });

  it('404s every challenge when flag is off, even a valid v2 identifier',async()=>{
    await expect(CustomLineupPage({params:Promise.resolve({puzzleId:ID})}))
      .rejects.toThrow('NOT_FOUND');
    expect(isCustomLineupV2GameplayTransportEnabled).toHaveBeenCalledOnce();
    expect(readCustomLineupV2DisplayTitle).not.toHaveBeenCalled();
  });
  it('rejects legacy and malformed IDs even when enabled',async()=>{
    vi.mocked(isCustomLineupV2GameplayTransportEnabled).mockReturnValue(true);
    for(const id of ['daily-1','custom-nine-v1-123e4567-e89b-42d3-a456-426614174000','bad']){
      await expect(CustomLineupPage({params:Promise.resolve({puzzleId:id})}))
        .rejects.toThrow('NOT_FOUND');
    }
  });
  it('shows a sanitized unlisted title with its link but keeps search metadata generic', async () => {
    vi.mocked(isCustomLineupV2GameplayTransportEnabled).mockReturnValue(true);
    vi.mocked(readCustomLineupV2DisplayTitle).mockResolvedValue('Yankees Legends');
    const page = await CustomLineupPage({params: Promise.resolve({puzzleId: ID})});
    const html = renderToStaticMarkup(page);
    expect(html).toContain('Yankees Legends');
    expect(html).toContain('data-completion-enabled="false"');
    expect(readCustomLineupV2DisplayTitle).toHaveBeenCalledWith(ID);
    expect(JSON.stringify(metadata)).not.toContain('Yankees Legends');
  });
  it('forwards the separate exact-true completion display release gate, never public by default', async () => {
    vi.mocked(isCustomLineupV2GameplayTransportEnabled).mockReturnValue(true);
    let page = await CustomLineupPage({ params: Promise.resolve({ puzzleId: ID }) });
    expect(renderToStaticMarkup(page)).toContain('data-completion-enabled="false"');
    vi.mocked(isCustomV2CompletionDisplayHttpEnabled).mockReturnValue(true);
    page = await CustomLineupPage({ params: Promise.resolve({ puzzleId: ID }) });
    expect(renderToStaticMarkup(page)).toContain('data-completion-enabled="true"');
    expect(JSON.stringify(metadata)).not.toContain('completionDisplayEnabled');
  });

  it('renders only the opaque authorized challenge ID when explicitly enabled',async()=>{
    vi.mocked(isCustomLineupV2GameplayTransportEnabled).mockReturnValue(true);
    const page=await CustomLineupPage({params:Promise.resolve({puzzleId:ID})});
    const html=renderToStaticMarkup(page);
    expect(html).toContain(ID);
    expect(html).not.toContain('canonicalPlayerIds');
    expect(html).not.toContain('PRIVATE_ANSWER');
  });
});

it('passes comparison gate separately without changing private metadata',async()=>{
  vi.mocked(isCustomLineupV2GameplayTransportEnabled).mockReturnValue(true);
  expect(renderToStaticMarkup(await CustomLineupPage({params:Promise.resolve({puzzleId:ID})}))).toContain('data-comparison-enabled="false"');
  vi.mocked(isCustomLineupV2CompetitiveReadEnabled).mockReturnValue(true);
  expect(renderToStaticMarkup(await CustomLineupPage({params:Promise.resolve({puzzleId:ID})}))).toContain('data-comparison-enabled="true"');
});

it('projects only an explicitly saved alias with unlisted metadata, never into indexable metadata',async()=>{
  vi.mocked(isCustomLineupV2GameplayTransportEnabled).mockReturnValue(true);
  vi.mocked(isCustomLineupCreatorAttributionEnabled).mockReturnValue(true);
  vi.mocked(readCustomLineupDisplayMetadata).mockResolvedValue({title:'Fixture lineup',creatorAlias:'Opted & in'});
  const html=renderToStaticMarkup(await CustomLineupPage({params:Promise.resolve({puzzleId:ID})}));
  expect(html).toContain('Opted &amp; in');
  expect(readCustomLineupV2DisplayTitle).not.toHaveBeenCalled();
  expect(JSON.stringify(metadata)).not.toContain('Opted');
});

it('renders the current public username on a shared link and never puts it in page metadata',async()=>{
  vi.mocked(isCustomLineupV2GameplayTransportEnabled).mockReturnValue(true);
  vi.mocked(gameUsernamesEnabled).mockReturnValueOnce(true);
  vi.mocked(lineupWithUsername).mockResolvedValueOnce({title:'Fixture lineup',creatorAlias:'Casey'});
  const html=renderToStaticMarkup(await CustomLineupPage({params:Promise.resolve({puzzleId:ID})}));
  expect(html).toContain('Casey');
  expect(JSON.stringify(metadata)).not.toContain('Casey');
});
