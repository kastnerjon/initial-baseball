const ID = /^custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Build only same-origin guest play links from verified immutable Custom IDs. */
export function creationShareUrl(puzzleId: string, origin: string): string | null {
  if (!ID.test(puzzleId)) return null;
  try {
    const parsed = new URL(origin);
    if (parsed.origin !== origin || (parsed.protocol !== 'https:'
      && !(parsed.protocol === 'http:' && parsed.hostname === 'localhost'))) return null;
    return parsed.origin + '/custom/' + encodeURIComponent(puzzleId);
  } catch { return null; }
}
