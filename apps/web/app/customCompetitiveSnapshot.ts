import { parseCompletionDisplayName } from '@initial-baseball/shared';

export type CustomScoreBucket = Readonly<{ pitchNumber: number; points: number; count: number }>;
export type CustomLeaderboardEntry = Readonly<{
  rank: number; points: number; displayName: string | null; isSelf: boolean;
}>;
export type CustomCompetitiveSnapshot = Readonly<{
  atBatCount: number; ownPoints: number; ownRank: number; ownDisplayName: string | null;
  eligibleCount: number; buckets: readonly CustomScoreBucket[];
  leaderboard: readonly CustomLeaderboardEntry[];
}>;

function invalid(): never { throw new Error('Invalid private Custom competitive snapshot.'); }
function record(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}
function exact(x: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(x).length === keys.length && keys.every(key => Object.hasOwn(x,key));
}
function integer(x: unknown, min: number, max = Number.MAX_SAFE_INTEGER): x is number {
  return typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
}
function points(x: unknown, max: number): x is number {
  return typeof x === 'number' && Number.isSafeInteger(x * 2) && x >= 0 && x <= max;
}
function name(x: unknown): string | null {
  if (x === null) return null;
  const parsed = parseCompletionDisplayName(x);
  if (!parsed.ok || parsed.displayName !== x) return invalid();
  return parsed.displayName;
}

export type CustomActiveComparison = Readonly<{
  atBatCount: number; peerCount: number; buckets: readonly CustomScoreBucket[];
  leaderboard: readonly CustomLeaderboardEntry[];
}>;

function decodeBuckets(rawBuckets: unknown[], n: number, peerCount: number): CustomScoreBucket[] {
  const totals = Array<number>(n+1).fill(0);
  const seen = new Set<string>();
  const buckets: CustomScoreBucket[] = rawBuckets.map((value: unknown) => {
    if (!record(value) || !exact(value,['pitchNumber','points','count'])
      || !integer(value.pitchNumber,0,n) || !points(value.points,value.pitchNumber===0?4*n:4)
      || !integer(value.count,1,peerCount)) return invalid();
    const { pitchNumber, points:p, count } = value;
    const key = pitchNumber+':'+p;
    if (seen.has(key)) return invalid();
    seen.add(key);
    totals[pitchNumber] = (totals[pitchNumber] ?? 0) + count;
    if (!integer(totals[pitchNumber],0,peerCount)) return invalid();
    return { pitchNumber, points:p, count };
  });
  if (totals.some(count => count !== peerCount)) return invalid();
  return buckets;
}

export function decodeCustomActiveComparison(raw: unknown): CustomActiveComparison {
  if (!record(raw) || !exact(raw, ['atBatCount', 'peerCount', 'buckets', 'leaderboard'])) return invalid();
  const { atBatCount, peerCount, buckets } = raw;
  if (!integer(atBatCount, 1, 10) || !integer(peerCount, 0)
    || !Array.isArray(buckets) || buckets.length > 17 * atBatCount + 1) return invalid();
  const decodedBuckets = decodeBuckets(buckets, atBatCount, peerCount);
  const leaderboard = decodeLeaderboard(raw.leaderboard, decodedBuckets, atBatCount, peerCount, 10);
  return { atBatCount, peerCount, buckets: decodedBuckets, leaderboard };
}

/** Decode only the bounded aggregate projection, never ledger or answer facts. */
export function decodeCustomCompetitiveSnapshot(raw: unknown): CustomCompetitiveSnapshot {
  if (!record(raw) || !exact(raw,['atBatCount','ownPoints','ownRank','ownDisplayName',
    'eligibleCount','buckets','leaderboard'])) return invalid();
  const { atBatCount:n, ownPoints, ownRank, eligibleCount } = raw;
  if (!integer(n,1,10) || !integer(eligibleCount,1)
    || !points(ownPoints,4*n) || !integer(ownRank,1,eligibleCount)
    || !Array.isArray(raw.buckets) || raw.buckets.length > 17*n+1) return invalid();
  const ownDisplayName = name(raw.ownDisplayName);
  const buckets = decodeBuckets(raw.buckets, n, eligibleCount - 1);
  const leaderboard = decodeLeaderboard(raw.leaderboard, buckets, n, eligibleCount, 50,
    { points: ownPoints, rank: ownRank, displayName: ownDisplayName });
  return { atBatCount:n,ownPoints,ownRank,ownDisplayName,eligibleCount,buckets,leaderboard };
}

/** Validate ordering and tied ranks against the same total-score buckets. */
function decodeLeaderboard(raw: unknown, buckets: readonly CustomScoreBucket[], n: number,
  count: number, limit: number, own?: Pick<CustomLeaderboardEntry, 'points' | 'rank' | 'displayName'>): CustomLeaderboardEntry[] {
  if (!Array.isArray(raw) || raw.length !== Math.min(limit, count)) return invalid();
  const population = new Map<number, number>();
  if (own) population.set(own.points, 1);
  for (const bucket of buckets) {
    if (bucket.pitchNumber === 0) {
      population.set(bucket.points, (population.get(bucket.points) ?? 0) + bucket.count);
    }
  }
  const rankByPoints = new Map<number, number>();
  const topPoints: number[] = [];
  let rank = 1;
  for (const [score, size] of [...population.entries()].sort((a, b) => b[0] - a[0])) {
    rankByPoints.set(score, rank);
    rank += size;
    for (let i = 0; i < size && topPoints.length < limit; i++) topPoints.push(score);
  }
  if (own && rankByPoints.get(own.points) !== own.rank) return invalid();

  let selfCount = 0;
  const leaderboard = raw.map((value: unknown, index: number) => {
    if (!record(value) || !exact(value, ['rank', 'points', 'displayName', 'isSelf'])
      || !points(value.points, 4 * n) || value.points !== topPoints[index]
      || !integer(value.rank, 1, count) || rankByPoints.get(value.points) !== value.rank
      || typeof value.isSelf !== 'boolean') return invalid();
    const displayName = name(value.displayName);
    if (value.isSelf) {
      selfCount++;
      if (!own || selfCount > 1 || value.points !== own.points || value.rank !== own.rank
        || displayName !== own.displayName) return invalid();
    }
    return { rank: value.rank, points: value.points, displayName, isSelf: value.isSelf };
  });
  if (own && count <= limit && selfCount !== 1) return invalid();
  return leaderboard;
}
