import React, { type JSX } from 'react';
import { listAvailableArchiveBetaPuzzles } from '../serverArchiveBetaRuntime';
import { isOfficialDailyArchiveVisible } from '../serverOfficialDailyArchiveSection';
import {
  getOfficialDailyEditionPlayMode, isOfficialDailyEditionPracticeVisible,
} from '../serverOfficialDailyEditionChoice';
import { getPacificDailyDateString } from '../getPacificDailyDateString';
import { readPrivateOfficialDiscover, RECENT_OFFICIAL_DATES } from '../serverUnifiedOfficialDailyArchiveSection';
import { DiscoverQueryError, OFFICIAL_DISCOVER_START, discoverMainMatches, discoverPath, parseDiscoverFilter, type DiscoverFilter } from '../officialDiscoverQuery';
import type { UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';
import { isCommunityEnabled } from '../serverCommunity';
import { creatorAuthEnvironment } from '../serverCreatorAccountAuth';
import { lineupOpenNeedsAccountVerification } from '../serverLineupOpenHint';
import { primarySignedCutover } from '../primarySignedCohort';
import { RankedLineups } from './RankedLineups';
import { DiscoverHighlights } from './DiscoverHighlights';
import { DiscoverResults } from './DiscoverResults';
import { DiscoverBrowser, type ProgressFilter } from './DiscoverStatus';
import { CommunityDiscover } from './CommunityDiscover';
import { ArchiveLocalResults } from './ArchiveLocalResults';
import { DiscoverSearchControls } from './DiscoverSearchControls';
import { readDiscoverMetrics } from './serverDiscoverMetrics';
import { UnifiedOfficialDailyArchiveSection } from './UnifiedOfficialDailyArchiveSection';

export const dynamic = 'force-dynamic';

type ArchivePageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function discoverCutover() {
  try { return primarySignedCutover(); }
  catch { return false as const; }
}

export default async function ArchivePage({ searchParams }: ArchivePageProps): Promise<JSX.Element> {
  if (!isOfficialDailyArchiveVisible()) return LegacyBetaLibrary();
  const params = await searchParams;
  const now = new Date();
  // A saved date link can age out of the recent strip. Open its calendar
  // directly, with the same Pacific clock used for release and validation.
  const query: typeof params = (params.tab === 'official' || params.tab === undefined) && !params.status && !params.pick
    && unfiltered(params) && typeof params.day === 'string' && params.day.length === 10
    && Date.parse(getPacificDailyDateString(now)) - Date.parse(params.day) >= RECENT_OFFICIAL_DATES * 86400000
    ? { ...params, month: params.day.slice(0, 7) } : params;
  const calendar = query.month !== undefined;
  const enabled = !calendar && isCommunityEnabled();
  // Preserve old Official search, calendar and cursor URLs. tab=all is Browse all.
  const ranked = enabled && process.env.DISCOVER_RANKED_LINEUPS_ENABLED === 'true';
  const bare = enabled && query.tab === undefined && query.day===undefined && unfiltered(query);
  const hot = ranked && (query.tab==='hot' || (bare && query.status===undefined && query.pick===undefined && query.creator===undefined));
  const landing = bare && !hot && !query.status && !query.pick;
  const all = enabled && !hot && (bare || query.tab === 'all' ||
    (query.pick==='1' && query.tab!=='community' && query.tab!=='mine'));
  const mine = enabled && query.tab === 'mine';
  const community = enabled && query.tab === 'community';
  const creator = community && query.creator !== undefined
    ? typeof query.creator === 'string' && query.creator.length === 36 ? query.creator : 'invalid'
    : null;
  const origin = process.env.ACCOUNT_GAME_RESULTS_ENABLED === 'true' ? creatorAuthEnvironment()?.origin : undefined;
  const status = enabled && origin && (query.status === 'active' || query.status === 'complete' || query.status === 'unplayed') ? query.status : '';
  const controls = enabled && !!origin;
  const pick = controls && all && query.pick === '1' && (!status || status === 'unplayed');
  const content = hot ? hotLibrary(query,controls,status) : community || mine
    ? <CommunityDiscover key={mine ? 'mine' : creator ?? 'all'} creator={creator} mine={mine} controls={controls} />
    : await officialLibrary(query, all, landing && !status && !pick, controls, status, pick, now);
  const library = origin ? <DiscoverResults origin={origin} cutoff={discoverCutover()}
    initiallyGuest={!(await lineupOpenNeedsAccountVerification())}>{content}</DiscoverResults> : content;
  return <main className="page-shell">
    <section className="daily-card player-library official-discover">
      <header className={calendar ? 'library-heading' : 'library-heading player-section-label'}><h1>{calendar ? 'Daily Nine Archive' : 'Discover'}</h1></header>
      {enabled ? <DiscoverBrowser ranked={ranked} initial={status} pick={pick}
        selected={hot ? 'hot' : all ? 'all' : mine ? 'mine' : !community ? 'official' : creator ? null : 'community'}>
        {library}
      </DiscoverBrowser> : library}
    </section>
  </main>;
}

function hotLibrary(query:Awaited<ArchivePageProps['searchParams']>,controls:boolean,status:ProgressFilter){
  let filter:DiscoverFilter;
  try {
    filter=parseDiscoverFilter(query,getPacificDailyDateString());
  } catch {
    return <p role="status">Invalid search. <a className="discover-reset" href="/archive?tab=hot">Clear filters</a></p>;
  }
  return <>
    <DiscoverSearchControls controls={controls} hot status={status} initialText={filter.title??filter.date??''}
      initialLiteralTitle={filter.title!==undefined} initialOrder="newest"
      fixedDate={filter.title&&filter.date?filter.date:undefined}/>
    <RankedLineups filter={filter}/>
  </>;
}

function unfiltered(query: Awaited<ArchivePageProps['searchParams']>) {
  return ['sort','q','search','date','afterDate','afterEdition','month'].every(key => query[key] === undefined);
}

async function officialLibrary(query: Awaited<ArchivePageProps['searchParams']>, all: boolean, landing: boolean,
  controls:boolean, selectedStatus: ProgressFilter, pick:boolean, now: Date): Promise<JSX.Element> {
  const status = pick ? 'unplayed' : selectedStatus;
  const calendar = query.month !== undefined;
  const recent = !status && (landing || (!all && unfiltered(query)));
  let selectedDay: string | undefined;
  const earliest = OFFICIAL_DISCOVER_START.slice(0, 7);
  const firstPage = !!status || (query.afterDate === undefined && query.afterEdition === undefined);
  const today = getPacificDailyDateString(now);
  let filter: DiscoverFilter = { order: 'newest' };
  let official: UnifiedArchivePage | null = null;
  let unavailable = false;
  let invalid = false;
  try {
    if (!all && query.day !== undefined) {
      const day = parseDiscoverFilter({ date: query.day }).date;
      if (!day || day < OFFICIAL_DISCOVER_START || day > today || (calendar && day.slice(0, 7) !== query.month)
        || (!calendar && query.date !== undefined && query.date !== day)) throw new DiscoverQueryError();
      selectedDay = day;
    }
    const raw = calendar ? { month: query.month }
      : status ? { ...query, afterDate: undefined, afterEdition: undefined } : query;
    filter = parseDiscoverFilter(raw, today);
    // A date in the editable search changes days. A literal q stays scoped.
    const dateSearch = !calendar && selectedDay && query.search !== undefined && !query.date && filter.date;
    if (dateSearch) {
      if (dateSearch < OFFICIAL_DISCOVER_START || dateSearch > today) throw new DiscoverQueryError();
      selectedDay = dateSearch;
    }
    const params = !calendar && !recent && selectedDay && !dateSearch ? { ...raw, date: selectedDay } : raw;
    if (params !== raw) filter = parseDiscoverFilter(params, today);
    official = await readPrivateOfficialDiscover(params, { now,
      ...(status ? { view: 'status' as const } : landing ? { view: 'strip' as const } : calendar ? { view: 'calendar' as const } : recent ? { view: 'recent' as const } : {}),
    });
  } catch (error) {
    const fault = error instanceof Error ? error as Error & { kind?: unknown } : null;
    const known = fault && ['DiscoverQueryError', 'UnifiedDailyArchiveError', 'OfficialDailyCatalogError',
      'LegacyPrimaryArchiveError'].includes(fault.name);
    const kind = known && (fault.kind === 'invalid' || fault.kind === 'unavailable') ? fault.kind : 'unknown';
    invalid = kind === 'invalid';
    unavailable = !invalid;
    console.error('official-daily-archive-read-failed', { kind });
  }
  // Do not read comparisons for games on dates that are not on screen.
  const selected = selectedDay ? official?.dates.find(d => d.puzzleDate === selectedDay) : official?.dates[0];
  // A single-game calendar cell shows progress even on a different day.
  // Resolve its identity under the existing deadline, without reading its scores.
  const currentDay = official?.dates.find(d => d.puzzleDate === today);
  const statusOnly = status || (calendar && currentDay?.editions.length === 1 && selected !== currentDay)
    ? currentDay?.editions.find(e => e.kind === 'current-primary') : undefined;
  const visible: UnifiedArchivePage | undefined = !official ? undefined
    : status || !selected ? {dates:[],nextCursor:null}
    : (recent && !landing) || calendar
      ? {dates:[{...selected,editions:selected.editions.slice(0,31)}],nextCursor:null}
      : official;
  const metrics = visible && (visible.dates.length || statusOnly)
    ? await readDiscoverMetrics(visible, statusOnly) : undefined;
  return <>
    {calendar ? <a className="discover-reset" href="/archive">‹ Discover</a> : <DiscoverSearchControls controls={controls} status={selectedStatus} all={all} selectedDay={selectedDay ?? (recent && !all ? selected?.puzzleDate : undefined)} landing={recent} initialText={filter.title ?? (selectedDay===filter.date && query.search===undefined?'':filter.date) ?? ''}
      initialOrder={filter.order} initialLiteralTitle={filter.title !== undefined} fixedDate={filter.title && filter.date && filter.date!==selectedDay ? filter.date : undefined} />}
    {invalid && <p role="status" className="library-note">{!all && query.day !== undefined ? 'Invalid official date.' : calendar ? 'Invalid archive month.' : 'Invalid search.'} <a className="discover-reset" href={all ? '/archive?tab=all' : '/archive?tab=official'}>Clear filters</a> and try again.</p>}
    {status && unavailable ? <p role="status">Lineups unavailable. <a href="/archive">Return to Discover</a></p> : calendar && unavailable ? <p role="status">Archive unavailable. <a href="/archive">Return to Discover</a></p>
      : !invalid && <UnifiedOfficialDailyArchiveSection
      progressFilter={status}
      display={calendar && typeof query.month === 'string' ? { today, earliest, month: query.month,day:selectedDay }
        : recent && !unavailable ? { today, earliest, strip: landing,day:selectedDay } : undefined}
      page={official ?? { dates: [], nextCursor: null }}
      practiceAvailable={isOfficialDailyEditionPracticeVisible()}
      competitiveAvailable={getOfficialDailyEditionPlayMode}
      today={unavailable && firstPage && (!selectedDay || selectedDay === today) && discoverMainMatches(filter, today) ? today : null}
      officialUnavailable={unavailable}
      discoverFilter={filter}
      metrics={metrics}
      paginated={!firstPage}
      mixed={all && !landing ? { afterDate: typeof query.afterDate === 'string' ? query.afterDate : null } : undefined}
    />}
    {landing && <DiscoverHighlights />}
    {!calendar && !firstPage && <p><a href={all ? discoverPath(filter, undefined, true) : discoverPath(filter) === '/archive' ? '/archive?sort=newest' : discoverPath(filter)}>Back to first page</a></p>}
  </>;
}

async function LegacyBetaLibrary(): Promise<JSX.Element> {
  let puzzles: Awaited<ReturnType<typeof listAvailableArchiveBetaPuzzles>> | null = null;
  try { puzzles = await listAvailableArchiveBetaPuzzles(); }
  catch { console.error('archive-beta-read-failed'); }
  return <main className="page-shell"><section className="daily-card player-library">
    <header className="library-heading"><p className="eyebrow">Archive beta</p><h1>Play an earlier lineup</h1></header>
    <p className="library-note">Extra lineups to play anytime. Separate scores from the original Daily puzzles.</p>
    {puzzles === null ? <p>The Archive beta is temporarily unavailable.</p> : puzzles.length === 0
      ? <p>No archive puzzles have been issued yet.</p>
      : <ArchiveLocalResults puzzles={puzzles.map(puzzle => ({ dailyNumber: puzzle.dailyNumber, puzzleDate: puzzle.puzzleDate }))} />}
    {puzzles !== null && puzzles.length >= 60 ? <p className="library-note">Showing up to 60 most recent issued puzzles.</p> : null}
    <p><a href="/">Back to today’s Daily</a> · <a href="/results">My Games</a></p>
  </section></main>;
}
