'use client';

import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DiscoverResults, useDiscoverGames } from '../archive/DiscoverResults';
import { useLocalOfficialHistory } from '../archive/OfficialDiscoverRows';
import { dailyResultPath } from '../dailyResultNavigation';
import { PostgameHighlights } from './PostgameHighlights';
import { parseFeaturedLineupReference, featuredLineupPath } from '../featuredLineup';
import { getPacificDailyDateString } from '../getPacificDailyDateString';
import { datedMainPath } from '../officialMainNavigation';
import { SIGNED_GAME_HISTORY_CHANGED } from '../signedGameCompletionOutbox';
import { useLibrarySnapshot } from '../useGameLibrary';

type Options = { origin: string | null; cutoff: string | null | false };
type Footer = { owner?: string | null | undefined; day: string; puzzleId: string; target: HTMLDivElement };
const Today = createContext<(Options & { footer: Footer | null; setFooter: (item: Footer | null) => void }) | null>(null);

// No reads until PlayerNavigation admits the route. Render the second trigger
// in the scorecard itself without mounting a second menu or checking Auth twice.
export function TodayProvider({ children, ...options }: Options & { children: React.ReactNode }) {
  const [footer, setFooter] = useState<Footer | null>(null);
  return <Today.Provider value={{ ...options, footer, setFooter }}>{children}</Today.Provider>;
}

export function MoreToday({ puzzleId, day, owner }: { owner?: string | null | undefined; puzzleId: string; day: string }) {
  const setFooter = useContext(Today)?.setFooter;
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!setFooter || !node.current) return;
    setFooter({ target: node.current, puzzleId, day, owner });
    return () => setFooter(null);
  }, [setFooter, puzzleId, day, owner]);
  return setFooter ? <div className="today-footer" ref={node} /> : !puzzleId.startsWith('daily-ed-v1-') ? <PostgameHighlights day={day} /> : null;
}

type Row = { puzzleId: string; puzzleDate: string; puzzleNumber: number; kind: 'primary' | 'ranked' | 'practice';
  title: string; difficulty: string };
type Catalog = { date: string; rows: (Row & { href: string })[] };

function catalog(day: string, value: { date: string; rows: Row[] }): Catalog {
  if (value.date !== day || !Array.isArray(value.rows)) throw new Error();
  const seen = new Set<string>();
  const rows = value.rows.map((row, index) => {
    const primary = row.kind === 'primary';
    const ref = parseFeaturedLineupReference({ ...row, kind: primary ? 'original-primary' : 'named' });
    if (!ref || ref.puzzleDate !== day || seen.has(ref.puzzleId) || (primary && index !== 0)
        || !['primary','ranked','practice'].includes(row.kind) || !Number.isSafeInteger(row.puzzleNumber)
        || row.puzzleNumber < 1 || typeof row.title !== 'string' || !row.title.trim()
        || typeof row.difficulty !== 'string') throw new Error();
    seen.add(ref.puzzleId);
    return { ...row, href: primary ? datedMainPath(day) : featuredLineupPath(ref) };
  });
  return { date: day, rows };
}

function useCatalog(attempt: number) {
  const [result, setResult] = useState<Catalog | 'error' | null>(null);
  const [rollover, setRollover] = useState(0);
  useEffect(() => {
    let current = '';
    let timer: ReturnType<typeof setTimeout>;
    let timeout: ReturnType<typeof setTimeout>;
    let request: AbortController | undefined;
    function clear() {
      clearTimeout(timer);
      clearTimeout(timeout);
      request?.abort();
      current = '';
      setResult(null);
    }
    function check(event?: Event) {
      if (document.visibilityState === 'hidden') { clear(); return; }
      const day = getPacificDailyDateString();
      if (day === current) return;
      // DiscoverResults already revalidates on focus, visibility and persisted
      // pageshow. Only an in-place clock transition needs another account read.
      if (current && !event) setRollover(n => n + 1);
      clear();
      current = day;
      const seven = Date.parse(day + 'T07:00:00Z') + 86400000;
      const midnight = getPacificDailyDateString(new Date(seven)) === day ? seven + 3600000 : seven;
      timer = setTimeout(check, Math.max(1, midnight - Date.now()));
      const controller = new AbortController();
      request = controller;
      timeout = setTimeout(() => { controller.abort(); setResult('error'); }, 6000);
      void fetch('/api/daily/today', { cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal: controller.signal })
        .then(async response => {
          if (!response.ok) throw new Error();
          const data = await response.json();
          if (controller.signal.aborted) return;
          if (getPacificDailyDateString() !== day) { check(); return; }
          setResult(catalog(day, data));
        }).catch(() => { if (!controller.signal.aborted) setResult('error'); })
        .finally(() => { if (request === controller) clearTimeout(timeout); });
    }
    check();
    window.addEventListener('pagehide', clear);
    window.addEventListener('pageshow', check);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      clear();
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('pageshow', check);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [attempt]);
  return { data: result, rollover };
}

export function useTodayAvailable() {
  return useContext(Today) !== null;
}

export function TodayLinks({ active }: { active: boolean }) {
  const config = useContext(Today);
  return config ? <Available active={active} config={config} />
    : <a className="player-navigation-brand" href="/" aria-label="Initial Baseball, today’s Daily Nine">IB</a>;
}
function Available({ active, config }: { active: boolean; config: Options }) {
  const [attempt, setAttempt] = useState(0);
  const { data, rollover } = useCatalog(attempt);
  return <DiscoverResults navigation origin={config?.origin ?? ''} initiallyGuest={!config?.origin}
    cutoff={config?.cutoff ?? null} refreshKey={attempt + ':' + rollover}>
    <Menu active={active} data={data} retry={() => setAttempt(n => n + 1)} />
  </DiscoverResults>;
}

const shortDate = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

function Menu({ data, active, retry }: { data: Catalog | 'error' | null; active: boolean; retry: () => void }) {
  const footer = useContext(Today)?.footer;
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const navigation = useRef<HTMLButtonElement>(null);
  const { games, progress, completed, allowLocal, accountId, remoteActive, localGames } = useDiscoverGames();
  const list = data && data !== 'error' ? data : null;
  // Named games have edition-scoped browser credentials even for a signed-in player.
  const needsDevice = progress.known && !progress.guest && !!list?.rows.some(row => row.kind !== 'primary');
  const device = useLibrarySnapshot(needsDevice, null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision(n => n + 1);
    window.addEventListener(SIGNED_GAME_HISTORY_CHANGED, refresh);
    return () => window.removeEventListener(SIGNED_GAME_HISTORY_CHANGED, refresh);
  }, []);
  const identities = React.useMemo(() => list?.rows.filter(allowLocal).map(row => ({
    ...row, date: row.puzzleDate, identity: row, status: 'Play / resume',
  })) ?? [], [list, footer, revision, allowLocal]);
  const { history, saved } = useLocalOfficialHistory(identities, !!list && progress.known && 'today',
    progress.guest && progress.cutoff ? progress.cutoff : null);
  // A pre-existing shortcut never supersedes an account checkpoint. Track only
  // advances observed after that read, scoped to this exact verified snapshot.
  // Capture this even if the public catalog is still pending. An account
  // recheck supplies a fresh array and invalidates all earlier hints.
  const [baseline, setBaseline] = useState<{ checkpoints: NonNullable<typeof remoteActive>;
    games: NonNullable<typeof localGames> } | null>(null);
  useEffect(() => {
    if (!remoteActive?.length || !localGames) { setBaseline(null); return; }
    setBaseline(old => old?.checkpoints === remoteActive ? old : { checkpoints: remoteActive, games: localGames });
  }, [remoteActive, localGames]);
  useLayoutEffect(() => {
    // A retry or rollover can remove the focused control while still open.
    const root = panel.current;
    if (trigger && root && !root.contains(document.activeElement)) root.focus({ preventScroll: true });
  });
  useEffect(() => {
    if (!trigger) return;
    const root = panel.current!;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function keyboard(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setTrigger(null); }
      if (e.key !== 'Tab') return;
      const items = root.querySelectorAll<HTMLElement>('a,button');
      const first = items[0], last = items[items.length - 1];
      if (!root.contains(document.activeElement)) {
        e.preventDefault(); (e.shiftKey ? last : first)?.focus();
      } else if (e.shiftKey && (document.activeElement === first || document.activeElement === root)) {
        e.preventDefault(); last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }
    function outside(e: MouseEvent) {
      if (e.target instanceof Node && !root.contains(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        setTrigger(null);
      }
    }
    document.addEventListener('click', outside, true);
    document.addEventListener('keydown', keyboard, true);
    return () => {
      document.removeEventListener('click', outside, true);
      document.removeEventListener('keydown', keyboard, true);
      document.body.style.overflow = previous;
      // The scorecard opener can disappear while the dialog is open.
      (trigger.isConnected ? trigger : navigation.current)?.focus({ preventScroll: true });
    };
  }, [trigger]);

  const pending = progress.pending || (progress.known && !history) || (needsDevice && !device);
  const ownerMatches = footer?.owner === undefined || (progress.known && footer.owner === accountId);
  const rows = list?.rows.map(row => {
    const primary = row.kind === 'primary';
    const remote = remoteActive?.find(game => game.id === row.puzzleId && game.date === row.puzzleDate);
    const local = progress.known && allowLocal(row) && history?.status === 'ready' && history.games.find(g =>
      g.mode === 'Daily' && g.rulesetVersion === 'points-v4' && g.puzzleId === row.puzzleId
      && g.puzzleDate === row.puzzleDate && g.puzzleNumber === row.puzzleNumber);
    const hint = progress.known && (primary || progress.guest ? games : device?.list)?.find(g =>
      g.id === row.puzzleId && g.date === row.puzzleDate && g.total === 9);
    const recorded = !!local || (progress.known && completed(row));
    const scorecard = recorded || (footer?.puzzleId === row.puzzleId && footer.day === row.puzzleDate && ownerMatches);
    const finished = scorecard || (!!hint && hint.state === 'complete' && !remote);
    // A full shortcut list can omit a pending finish. Require it only for
    // rows without an exact scorecard or verified active checkpoint.
    const shortcutsReadable = primary || progress.guest ? progress.readable : !device?.incomplete || device.absent;
    const resolved = scorecard || !!remote || shortcutsReadable;
    const activeGame = hint && hint.state === 'active' || (progress.known && allowLocal(row) && saved.has(row.puzzleId))
      || !!remote;
    const action = finished ? 'Results' : activeGame ? 'Resume' : 'Play';
    const position = (entries: typeof localGames) => entries?.find(g => g.id === row.puzzleId &&
      g.date === row.puzzleDate && g.state === 'active' && g.total === 9)?.at ?? 0;
    const at = remote ? position(localGames) : 0;
    const progressHint = remote && baseline && baseline.checkpoints === remoteActive
      && at > position(baseline.games) && at > remote.at ? { at } : remote || hint;
    const detail = local ? local.score + '/' + local.maximum + ' pts'
      : !finished && progressHint ? 'At bat ' + progressHint.at + ' of 9' : !primary ? 'This device' : '';
    return { ...row, href: recorded ? dailyResultPath(row) : row.href, action, detail, finished, resolved };
  }) ?? [];
  const readable = progress.known && (progress.guest || Array.isArray(remoteActive)) && !pending
    && history?.status === 'ready' && !history.unreadableRecords && rows.every(row => row.resolved);
  const remaining = rows.filter(row => !row.finished);
  const more = ownerMatches && footer && list?.date === footer.day && rows.some(row => row.puzzleId === footer.puzzleId)
    && remaining.some(row => row.puzzleId !== footer.puzzleId);
  const primary = rows.find(row => row.kind === 'primary');
  const show = (e: React.MouseEvent<HTMLButtonElement>) => setTrigger(trigger ? null : e.currentTarget);
  return <>
    <a className="player-navigation-brand" href={primary?.href ?? '/'} aria-label="Initial Baseball, today’s Daily Nine">IB</a>
    <button ref={navigation} className="today-trigger" type="button" aria-haspopup="dialog" aria-expanded={!!trigger}
      aria-current={active ? 'location' : undefined} onClick={show}>Today
      {readable && remaining.length > 0 && <span aria-label={remaining.length + ' unfinished'}>{remaining.length}</span>}
    </button>
    {more && readable && createPortal(<button type="button" aria-haspopup="dialog" aria-expanded={!!trigger}
      className="today-more" onClick={show}>More of today’s lineups <span aria-hidden="true">→</span></button>, footer.target)}
    {trigger && createPortal(<div className="today-backdrop" style={{ top: trigger.closest('nav') ? Math.max(0, trigger.getBoundingClientRect().bottom) : 0 }}>
      <div role="dialog" ref={panel} tabIndex={-1} aria-modal="true" aria-label="Today’s lineups" className="today-panel">
        <header><strong>Today’s lineups</strong>{list && <time dateTime={list.date}>{shortDate.format(new Date(list.date))}</time>}
          <button type="button" aria-label="Close today’s lineups" onClick={() => setTrigger(null)}>×</button>
        </header>
        {!data ? <p role="status">Checking today’s lineups…</p> : data === 'error' || (!readable && !pending)
          ? <p role="status">{data === 'error' ? 'Couldn’t load lineups.' : 'Couldn’t verify progress.'} <button type="button" onClick={retry}>Try again</button></p>
          : rows.length === 0 ? <p>No lineups have been released today.</p> : null}
        {rows.map(row => <a key={row.puzzleId} href={row.href}>
          <span>{row.title}<small>{[row.difficulty, row.kind === 'practice' ? 'Practice' : '', row.detail].filter(Boolean).join(' · ')}</small></span>
          <b>{row.action} ›</b>
        </a>)}
      </div>
    </div>, document.body)}
  </>;
}
