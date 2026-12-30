import type { CanonicalRevealStatLine, CanonicalRevealViewModel } from './canonicalRevealViewModel';
import type { DailyResolutionResponse } from './dailyRuntimeContracts';

export const cardHeader = { 'x-ib-card': 'expanded-v1' };
export const extraFields = {
  hitter: ['G', '2B', '3B', 'BB'],
  pitcher: ['G', 'H', 'ER', 'BB'],
};
const labels = new Set(['Hits','HR','RBI','SB','AVG','OPS','Wins','K','Saves','IP','Lowest ERA','Lowest WHIP']);

// No unvalidated strings or additional properties in a public highlight.
export function validCardFields(value: Record<string, unknown>): boolean {
  if (!Object.hasOwn(value, 'hallOfFame') && !Object.hasOwn(value, 'highlights')) return true;
  const { hallOfFame, highlights } = value;
  return typeof hallOfFame === 'string' && (hallOfFame === '' || /^Hall of Fame(?: · \d{4})?$/.test(hallOfFame))
    && Array.isArray(highlights) && highlights.length <= labels.size
    && highlights.every((entry: unknown) => {
      if (!entry || typeof entry !== 'object' || Object.keys(entry).length !== 3) return false;
      const { label, year, display } = entry as Record<string, unknown>;
      return typeof label === 'string' && labels.has(label)
        && typeof year === 'number' && Number.isSafeInteger(year) && year >= 1800 && year <= 2100
        && typeof display === 'string' && display.length <= 16
        && /^(?:\d{1,6}(?:,\d{3})*(?:\.\d{1,3})?|\.\d{3})$/.test(display);
    });
}

// Already-open tabs have strict parsers. Negotiate only display fields after resolution.
export function compatibleCard(reveal: CanonicalRevealViewModel, request?: Request): CanonicalRevealViewModel {
  if (request?.headers.get('x-ib-card') === cardHeader['x-ib-card']) return reveal;
  const { hallOfFame, highlights, ...base } = reveal;
  const compact = ({ kind, stats }: CanonicalRevealStatLine) => ({
    kind, stats: Object.fromEntries(Object.entries(stats).filter(([key]) => !extraFields[kind].includes(key))),
  });
  return {
    ...base,
    career: { ...base.career, lines: base.career.lines.map(compact) },
    seasons: base.seasons.map(s => ({ ...s, lines: s.lines.map(compact) })),
  };
}

export function compatibleResolution(response: DailyResolutionResponse, request?: Request) {
  return response.reveal ? { ...response, reveal: compatibleCard(response.reveal, request) } : response;
}
