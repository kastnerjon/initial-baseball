import type { DiscoverCompletions } from './discoverCompletions';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { datedMainPath } from './officialMainNavigation';
import { featuredLineupPath, parseFeaturedLineupReference } from './featuredLineup';

// Navigation hints only. Never persist a supplied URL, credential, answer or score.
export type LibraryGame = {
  id: string; date: string | null; title: string; at: number; total: number;
  state: 'opened' | 'active' | 'complete';
};
const custom = /^custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const prefix = 'ib:my-games:v1:';
export const changed = 'ib:my-games-changed';
const key = (owner: string | null) => prefix + (owner === null ? 'guest' : 'account:' + owner);
export function gamePath(game: LibraryGame, replay = true, today = getPacificDailyDateString(), datedMain = false): string | null {
  if (game.date === null) return custom.test(game.id) ? '/custom/' + game.id : null;
  const ref = parseFeaturedLineupReference({kind:game.id.startsWith('daily-ed-v1-') ? 'named' : 'original-primary',
    puzzleId:game.id,puzzleDate:game.date});
  if (!ref) return null;
  if (ref.kind === 'original-primary') {
    if (ref.puzzleDate === today) return datedMain ? datedMainPath(today) : '/';
    if (!replay || ref.puzzleDate > today) return null;
  }
  return featuredLineupPath(ref);
}
function valid(x: LibraryGame): boolean {
  return !!x && typeof x.id === 'string' && x.id.length < 100 && typeof x.title === 'string'
    && x.title.length <= 160 && x.title.length > 0 && Number.isInteger(x.at) && Number.isInteger(x.total)
    && x.at >= 1 && x.total >= x.at && x.total <= 99 && ['opened','active','complete'].includes(x.state)
    && (x.date === null || (typeof x.date === 'string' && x.state !== 'opened')) && gamePath(x,true,x.date ?? '') !== null;
}
export function library(owner: string | null): LibraryGame[] {
  return readLibrarySnapshot(owner).list;
}
export function readLibrarySnapshot(owner: string | null): {list:LibraryGame[]; incomplete:boolean; absent?:boolean} {
  const unknown = { list: [], incomplete:true };
  try {
    const raw = localStorage.getItem(key(owner));
    if (raw === null) return { ...unknown, absent:true };
    if (!raw || raw.length > 150000) return unknown;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return unknown;
    const list = parsed.slice(0,250).filter(valid);
    const seen = new Set<string>();
    const repeated = new Set<string>();
    for (const game of list) {
      if (seen.has(game.id)) repeated.add(game.id);
      seen.add(game.id);
    }
    return { list: repeated.size ? list.filter(game => !repeated.has(game.id)) : list,
      incomplete: !list.length || list.length !== parsed.length || list.length >= 250 || repeated.size > 0 };
  } catch { return unknown; }
}
export function rememberGame(owner: string | null, game: LibraryGame) {
  try {
    if (!valid(game)) return;
    const rows = library(owner);
    const old = rows.find(row => row.id === game.id);
    if (old && (old.state === 'complete' || (game.state !== 'complete' &&
      (old.at > game.at || (old.state === 'active' && game.state === 'opened') ||
       (old.state === game.state && old.at === game.at && old.title === game.title))))) return;
    const next = [game,...rows.filter(row => row.id !== game.id)];
    localStorage.setItem(key(owner),JSON.stringify(next.slice(0,250)));
    if (owner !== null) localStorage.setItem(prefix+'account-present','1');
    window.dispatchEvent(new Event(changed));
  } catch { /* The actual save and server result are independent. */ }
}
export function hasAccountHints() {
  try { return localStorage.getItem(prefix+'account-present') === '1'; } catch { return false; }
}
export function action(game?: LibraryGame) {
  return game?.state === 'complete' ? 'View Results' : game?.state === 'active' ? 'Resume' : 'Play';
}
export function rememberRank(owner:string|null,id:string,rank:number,total:number) {
  try {
    if (Number.isSafeInteger(rank) && Number.isSafeInteger(total) && rank > 0 && rank <= total) {
      localStorage.setItem(key(owner)+':rank:'+id,JSON.stringify([rank,total]));
    }
  } catch { /* Optional snapshot only. */ }
}
export function placement(owner:string|null,id:string): string | null {
  try {
    const pair:unknown = JSON.parse(localStorage.getItem(key(owner)+':rank:'+id) ?? 'null');
    return Array.isArray(pair) && pair.length === 2 && pair.every(Number.isSafeInteger)
      && pair[0] > 0 && pair[0] <= pair[1] ? 'Last seen #' + pair[0] + ' of ' + pair[1] : null;
  } catch { return null; }
}

/** Classic and Daily can share an editorial ID, never a completion. */
export function libraryCompletion(game:{mode:string; rulesetVersion:string}):boolean {
  return (game.mode==='Daily'||game.mode==='Custom') && game.rulesetVersion==='points-v4';
}

// Navigation only. Never write account rows into device storage. Keep a local
// finish reachable until its scorecard arrives, even if the read raced a save.
export function mergeGameProgress(local: LibraryGame[], verified?: DiscoverCompletions | null): LibraryGame[] {
  if (!verified || verified.active === undefined) return local;
  const finished = new Set([...verified.custom, ...verified.daily.map(item => item.puzzleId)]);
  const games = new Map<string, LibraryGame>();
  for (const item of local) {
    if (item.state === 'complete' || !finished.has(item.id)) games.set(item.id, item);
  }
  for (const item of verified.active ?? []) {
    if (!finished.has(item.id) && games.get(item.id)?.state !== 'complete') games.set(item.id, item);
  }
  return Array.from(games.values());
}
