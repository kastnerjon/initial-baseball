import { describe, expect, it } from 'vitest';
import { featuredLineupPath, readFeaturedReferences, readFeaturedTiles, type FeaturedLineupReference } from './featuredLineup';

const named: FeaturedLineupReference = { kind: 'named', puzzleId: 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08', puzzleDate: '2026-12-16' };
const original: FeaturedLineupReference = { kind: 'original-primary', puzzleId: 'daily-2026-12-15-editorial-12345678', puzzleDate: '2026-12-15' };

describe('featured lineup reference and DTO boundaries', () => {
  it('preserves only valid exact ordered references, never arbitrary links or current-primary placeholders', () => {
    expect(readFeaturedReferences([named, { ...named, title: 'duplicated title' }, original,
      { ...original, puzzleDate: '2026-12-14' }, { ...named, puzzleDate: '2026-02-30' }, named,
      { kind: 'today', puzzleId: '/', puzzleDate: '2026-12-16' }, null])).toEqual([named, original]);
    expect(readFeaturedReferences([])).toEqual([]);
    expect(() => readFeaturedReferences(Array(13).fill(named))).toThrow();
    expect(() => readFeaturedReferences({ targets: [] })).toThrow();
  });

  it('checks canonical destination and reconstructs the public projection without private fields', () => {
    const tile = { ...named, title: 'Named', href: featuredLineupPath(named), practice: true };
    expect(readFeaturedTiles([{ ...tile, href: 'https://external.example' },
      { ...tile, href: '/daily/editions/another' }, { ...tile, title: '' },
      { ...tile, secret: 'do not expose' }, tile, { ...original, title: 'Original', href: featuredLineupPath(original), practice: true }])).toEqual([tile]);
    expect(featuredLineupPath(original)).toBe('/archive/original/2026-12-15/daily-2026-12-15-editorial-12345678');
  });
});
