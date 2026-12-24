import { describe, expect, it } from 'vitest';
import { parseCustomLineupDraft, readCustomLineupDraftSummary } from './customLineupDraftSession';

const player = { playerId: 'ibp_00000000000000000001', displayName: 'Babe Ruth', label: 'Babe Ruth · 1914–1935' };

describe('session-only Custom creator draft decoding', () => {
  it('round trips a partial, ordered 1–10-player draft without server issuance', () => {
    const value = { title: '  All-time Yankees ', slots: [null, player, null] };
    expect(parseCustomLineupDraft(JSON.parse(JSON.stringify(value)))).toEqual({ ...value, strikeLimit: 3 });
  });
  it.each([1, 2, 3] as const)('round-trips immutable draft %i-strike setting', strikeLimit => {
    const value = { title: 'All-time Yankees', slots: [player], strikeLimit };
    expect(parseCustomLineupDraft(JSON.parse(JSON.stringify(value)))).toEqual(value);
  });
  it('rejects malformed, oversized, duplicated and untrusted local data', () => {
    for (const value of [
      null, {}, [], { title: 'x', slots: [] },
      { title: 'x'.repeat(101), slots: [player] },
      { title: 'abc', slots: Array(11).fill(null) },
      { title: 'abc', slots: [player, player] },
      { title: 'abc', slots: [{ ...player, playerId: '../spoof' }] },
      { title: 'abc', slots: [{ ...player, label: '' }] },
      { title: 'abc', slots: [player], ownerCapability: 'secret' },
      ...[null, 0, 4, -1, '2', 1.5, false].map(strikeLimit => ({
        title: 'abc', slots: [player], strikeLimit,
      })),
    ]) expect(parseCustomLineupDraft(value)).toBeNull();
  });
});

it('projects only existing tab-local draft metadata and ignores empty or invalid saves', () => {
  expect(readCustomLineupDraftSummary(JSON.stringify({ title: '', slots: [null, null, null] }))).toBeNull();
  expect(readCustomLineupDraftSummary(JSON.stringify({ title: '', slots: [null, player, null] }))).toEqual({ title: 'Untitled lineup', selected: 1, slots: 3 });
  expect(readCustomLineupDraftSummary(JSON.stringify({ title: 'Mets Legends', slots: [null] }))).toEqual({ title: 'Mets Legends', selected: 0, slots: 1 });
  expect(readCustomLineupDraftSummary('{')).toBeNull();
  expect(readCustomLineupDraftSummary('x'.repeat(6001))).toBeNull();
});
