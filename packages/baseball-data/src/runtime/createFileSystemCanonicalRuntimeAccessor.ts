import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CanonicalRuntimeDataError,
  createCanonicalRuntimeAccessor,
  createRuntimeIdResolver,
  isCanonicalPlayerIdFormat,
  getCanonicalPlayerIdShardId,
  readCanonicalReveal,
  type CanonicalRuntimeAccessor,
} from './createCanonicalRuntimeAccessor.js';
import type {
  CanonicalPlayerIndexPayload,
  CanonicalPlayerReveal,
  CanonicalRedirectPayload,
  CanonicalRevealShardPayload,
} from './types.js';

export type CanonicalRevealReader = {
  getReveal: (canonicalPlayerId: string) => CanonicalPlayerReveal;
};

export function createFileSystemCanonicalRuntimeAccessor(
  runtimeDirectory = resolve(process.cwd(), 'packages/baseball-data/reports/canonical-runtime-payload'),
): CanonicalRuntimeAccessor {
  const playerIndex = readJson<CanonicalPlayerIndexPayload>(resolve(runtimeDirectory, 'player-index.json'));
  const redirects = readJson<CanonicalRedirectPayload>(resolve(runtimeDirectory, 'legacy-redirects.json'));
  const loadRevealShard = createRevealShardLoader(runtimeDirectory);
  return createCanonicalRuntimeAccessor({ playerIndex, redirects, loadRevealShard });
}

/** For ID-only consumers. Never load names, team histories or reveal records here. */
export function createFileSystemCanonicalIdResolver(
  runtimeDirectory: string,
): CanonicalRuntimeAccessor['resolvePlayerId'] {
  const redirects = readJson<CanonicalRedirectPayload>(resolve(runtimeDirectory, 'legacy-redirects.json'));
  const ids = redirects.canonicalPlayerIds;
  // Existing local schema-1 builds may predate the projection.
  if (ids === undefined) return createFileSystemCanonicalRuntimeAccessor(runtimeDirectory).resolvePlayerId;
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new CanonicalRuntimeDataError('Invalid canonical identity projection.');
  }
  const members = new Set<string>();
  for (const id of ids) {
    if (typeof id !== 'string' || !isCanonicalPlayerIdFormat(id) || members.has(id)) {
      throw new CanonicalRuntimeDataError('Invalid or duplicate canonical ID in identity projection.');
    }
    members.add(id);
  }
  return createRuntimeIdResolver(members, redirects);
}

export function createFileSystemCanonicalRevealReader(
  runtimeDirectory = resolve(process.cwd(), 'packages/baseball-data/reports/canonical-runtime-payload'),
): CanonicalRevealReader {
  const loadRevealShard = createRevealShardLoader(runtimeDirectory);
  return {
    getReveal(canonicalPlayerId) {
      const shardId = getCanonicalPlayerIdShardId(canonicalPlayerId);
      const path = `reveal-shards/${shardId}.json`;
      return readCanonicalReveal(canonicalPlayerId, path, loadRevealShard);
    },
  };
}

function createRevealShardLoader(runtimeDirectory: string) {
  const shardCache = new Map<string, CanonicalRevealShardPayload>();
  return (path: string): CanonicalRevealShardPayload => {
    const cachedShard = shardCache.get(path);
    if (cachedShard !== undefined) return cachedShard;
    const shard = readJson<CanonicalRevealShardPayload>(resolve(runtimeDirectory, path));
    shardCache.set(path, shard);
    return shard;
  };
}

function readJson<T>(path: string): T {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not read canonical runtime artifact ${path}: ${message}`);
  }
}
