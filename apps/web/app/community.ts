import { parseCompletionDisplayName } from '@initial-baseball/shared';

export function isCommunityByline(value: unknown): value is string {
  const parsed = parseCompletionDisplayName(value);
  return parsed.ok && parsed.displayName === value && !/[@<>\p{C}\p{Zl}\p{Zp}]/u.test(value)
    && value.toLowerCase() !== 'anonymous';
}

/** Browser-safe projections only. No account IDs or submitted answers. */
export type CommunityListing = Readonly<{
  puzzleId: string;
  title: string;
  creator: string;
  atBats: number;
  publishedAt: string;
  plays: number;
  weekPlays: number;
  average: number | null;
}>;

export type CommunityStatus = Readonly<{
  state: 'unlisted' | 'pending' | 'public' | 'hidden' | 'changed';
  title: string;
  creator: string | null;
  revision: number;
}>;
