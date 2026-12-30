import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createFileSystemCanonicalIdResolver, createFileSystemCanonicalRevealReader } from './createFileSystemCanonicalRuntimeAccessor.js';
import type { CanonicalPlayerReveal } from './types.js';

const playerId = 'ibp_ab000000000000000000';
const tempDirectories: string[] = [];

afterEach(() => {
  for (const directory of tempDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('file-system canonical reveal reader', () => {
  it('loads a canonical reveal without requiring the player index or redirects', () => {
    const runtimeDirectory = createRuntimeDirectory();
    const reveal = buildReveal();
    mkdirSync(join(runtimeDirectory, 'reveal-shards'));
    writeFileSync(join(runtimeDirectory, 'reveal-shards', 'ab.json'), JSON.stringify({
      schemaVersion: 1,
      shardId: 'ab',
      players: { [playerId]: reveal },
    }));

    const reader = createFileSystemCanonicalRevealReader(runtimeDirectory);

    expect(reader.getReveal(playerId)).toEqual(reveal);
  });
});

function createRuntimeDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'initial-baseball-reveal-'));
  tempDirectories.push(directory);
  return directory;
}

function buildReveal(): CanonicalPlayerReveal {
  return {
    schemaVersion: 1,
    playerId,
    lahmanPlayerId: 'sample01',
    displayName: 'Sample Player',
    playerType: 'hitter',
    career: {
      firstSeason: 2000,
      lastSeason: 2001,
      seasonCount: 2,
      teamIds: ['AAA'],
      primaryPosition: '1B',
      batting: null,
      pitching: null,
      advanced: null,
      achievements: null,
    },
    seasons: [],
    provenance: {
      canonicalUniversePresent: true,
      careerEnrichmentPresent: true,
      seasonCardCount: 0,
      legalNameExcludedFromDisplayPayload: true,
    },
  };
}

describe('ID-only runtime lookup', () => {
  const legacy = 'chadwick:old';
  const otherId = 'ibp_cd000000000000000000';
  const payload = {
    schemaVersion: 1, canonicalPlayerIds: [playerId, otherId], redirects: { [legacy]: playerId },
    excludedRedirects: [{ legacyPlayerId: 'absent', playerId: 'missing', reason: 'unavailable' }],
  };

  function writeRedirects(value: unknown) {
    const directory = createRuntimeDirectory();
    writeFileSync(join(directory, 'legacy-redirects.json'), JSON.stringify(value));
    return directory;
  }

  it('works without search metadata or reveal files, including players without a redirect', () => {
    const resolveId = createFileSystemCanonicalIdResolver(writeRedirects(payload));
    expect(resolveId(otherId)).toEqual({ status: 'canonical', playerId: otherId });
    expect(resolveId(legacy)).toEqual({ status: 'redirected', playerId, legacyPlayerId: legacy });
    expect(resolveId('absent')).toMatchObject({ status: 'excluded', reason: 'unavailable' });
    expect(resolveId('other')).toEqual({ status: 'unknown', requestedPlayerId: 'other' });
  });

  it('validates projection and redirects before resolving any IDs', () => {
    for (const canonicalPlayerIds of [null, [], 'bad', [null], ['not-an-id'], [playerId, playerId], [otherId]]) {
      const directory = writeRedirects({ ...payload, canonicalPlayerIds });
      expect(() => createFileSystemCanonicalIdResolver(directory)).toThrow();
    }
    expect(() => createFileSystemCanonicalIdResolver(writeRedirects({ ...payload, schemaVersion: 2 })))
      .toThrow('Unsupported legacy redirects');
  });

  it('uses the validated full roster for older builds without a projection', () => {
    const directory = writeRedirects({ ...payload, canonicalPlayerIds: undefined });
    expect(() => createFileSystemCanonicalIdResolver(directory)).toThrow();
    writeFileSync(join(directory, 'player-index.json'), JSON.stringify({
      schemaVersion: 1, players: [{ playerId, revealShard: 'reveal-shards/ab.json' }],
    }));
    expect(createFileSystemCanonicalIdResolver(directory)(legacy)).toMatchObject({ status: 'redirected', playerId });
  });
});
