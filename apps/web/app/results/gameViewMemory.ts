import { useCallback } from 'react';

// Document-local UI choices only. Never retain a score, a response, or a cursor
// while the account is being checked. Discard the choices on identity change.
function newCollectionView() {
  return { stats: false, query: '', type: 'all', sort: 'newest', page: 0, accountDepth: 0, expanded: new Set<string>() };
}
export type GameView = ReturnType<typeof newCollectionView>;
export function newGameView() {
  return { ...newCollectionView(), older: newCollectionView() };
}

// Capture even a toggle immediately followed by pagehide, before the browser's
// asynchronous toggle event. Leave the native disclosure in charge while mounted.
export function useGameDisclosure(view: GameView | undefined, key: string) {
  return useCallback((node: HTMLDetailsElement | null) => {
    if (!node || !view) return;
    if (view.expanded.has(key)) node.open = true;
    return () => {
      if (node.open) view.expanded.add(key);
      else view.expanded.delete(key);
    };
  }, [view, key]);
}
