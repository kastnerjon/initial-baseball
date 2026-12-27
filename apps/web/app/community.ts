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
