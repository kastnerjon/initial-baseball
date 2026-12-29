import { prepareCanonicalPlayerSearch } from '@initial-baseball/engine';
import { getCanonicalSearchCandidates } from '../../../serverCanonicalData';

let search: ReturnType<typeof prepareCanonicalPlayerSearch> | undefined;

// The live endpoint and build-time responses must use the same public roster
// and ranking. Never consult a puzzle, account, or request-specific state here.
export function publicSearch(query: string, lineup: boolean) {
  search ??= prepareCanonicalPlayerSearch(getCanonicalSearchCandidates());
  return { results: search(query, { preferExactNames: lineup }) };
}
