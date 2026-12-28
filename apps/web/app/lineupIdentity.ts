/** Display only. Never use a monogram to look up a game or creator. */
export function lineupInitials(title: string): string {
  const words = title.normalize('NFC').replace(/(\p{L})['’](?=\p{L})/gu, '$1')
    .match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? [];
  if (words.length > 1 && /^(a|an|the)$/i.test(words[0]!)) words.shift();
  const first = Array.from(words[0] ?? '');
  const second = Array.from(words[1] ?? '');
  const mark = /^\d{2}/.test(words[0] ?? '') || !second.length
    ? first.slice(0, 2).join('') : (first[0] ?? '') + second[0];
  return Array.from(mark.toUpperCase()).slice(0, 2).join('') || 'IB';
}

export function playCount(count: number): string {
  return count.toLocaleString('en-US') + (count === 1 ? ' play' : ' plays');
}
