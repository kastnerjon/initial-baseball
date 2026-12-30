import type { CanonicalRevealStatLine, RevealStatValues } from './canonicalRevealViewModel';

const summaryFields = {
  hitter: ['BA', 'HR', 'RBI', 'SB', 'H', 'R', 'OBP', 'OPS'],
  pitcher: ['W', 'L', 'SV', 'K', 'ERA', 'WHIP', 'IP', 'K/9'],
} as const;

export const detailFields = {
  hitter: ['G','AB','R','H','2B','3B','HR','RBI','SB','BB','AVG','OBP','SLG','OPS','TB','XBH'],
  pitcher: ['G','W','L','SV','ERA','IP','H','ER','BB','K','WHIP','K/9','BB/9','H/9','K/BB'],
} as const;

function count(value: number | string | undefined): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

// Restore baseball innings as outs before computing any rate.
function perNine(value: number | string | undefined, stats: RevealStatValues) {
  const innings = /^(\d+)(?:\.([012]))?$/.exec(String(stats.IP));
  if (!innings || !count(value)) return '—';
  const outs = Number(innings[1]) * 3 + Number(innings[2] ?? 0);
  return count(outs) && outs > 0 ? (27 * value / outs).toFixed(2) : '—';
}

export function statValue(stats: RevealStatValues, field: string): number | string {
  const { H, HR, K, BB, '2B': doubles, '3B': triples } = stats;
  if (field === 'XBH' || field === 'TB') {
    if (!count(doubles) || !count(triples) || !count(HR)) return '—';
    if (field === 'XBH') return doubles + triples + HR;
    return count(H) ? H + doubles + 2 * triples + 3 * HR : '—';
  }
  if (field === 'K/BB') return count(K) && count(BB) && BB > 0 ? (K / BB).toFixed(2) : '—';
  if (field.endsWith('/9')) return perNine(stats[field.slice(0, -2)], stats);
  return stats[field === 'AVG' ? 'BA' : field] ?? '—';
}

export function displayStat(value: number | string) {
  return String(value).replace(/^(\d+)(?=\.|$)/, digits => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
}

export function careerSummary(line: CanonicalRevealStatLine, override?: readonly string[]) {
  return (override ?? summaryFields[line.kind]).map(field => ({
    label: field === 'BA' ? 'AVG' : field,
    value: statValue(line.stats, field),
  }));
}
