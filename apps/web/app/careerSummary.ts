import type { CanonicalRevealStatLine, RevealStatValues } from './canonicalRevealViewModel';

// Presentation only. Keep the full stat tables and the hint configuration independent.
const summaryFields = {
  hitter: ['R', 'H', 'HR', 'RBI', 'SB', 'BA', 'OBP', 'OPS'],
  pitcher: ['W', 'L', 'SV', 'K', 'ERA', 'WHIP', 'IP', 'K/9'],
} as const;

function strikeoutsPerNine(stats: RevealStatValues): string {
  // Current and restored reveals use baseball innings. The suffix counts outs.
  const innings = /^(\d+)(?:\.([012]))?$/.exec(String(stats.IP));
  const k = stats.K;
  if (!innings || typeof k !== 'number' || !Number.isSafeInteger(k) || k < 0) return '—';
  const outs = Number(innings[1]) * 3 + Number(innings[2] ?? 0);
  if (!Number.isSafeInteger(outs) || outs <= 0) return '—';
  return (27 * k / outs).toFixed(2);
}

export function careerSummary(line: CanonicalRevealStatLine, override?: readonly string[]) {
  return (override ?? summaryFields[line.kind]).map(field => ({
    label: field === 'BA' ? 'AVG' : field,
    value: field === 'K/9' ? strikeoutsPerNine(line.stats) : line.stats[field] ?? '—',
  }));
}
