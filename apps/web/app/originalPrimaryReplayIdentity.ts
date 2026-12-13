/** Shape only; a coherent marked receipt is the sole replay authority. */
export function isOriginalPrimaryPuzzleId(date: string, id: unknown): id is string {
  const prefix = 'daily-' + date + '-editorial-';
  return typeof id === 'string' && id.startsWith(prefix) && /^[a-f0-9]{8}$/.test(id.slice(prefix.length));
}
export function originalPrimaryReplayPath(date: string, id: string): string {
  return '/archive/original/' + encodeURIComponent(date) + '/' + encodeURIComponent(id);
}
