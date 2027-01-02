import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDailyPuzzleNumber } from '@initial-baseball/daily';
vi.mock('server-only', () => ({}));
const catalog = vi.hoisted(() => ({ primary: vi.fn(), secondary: vi.fn(), today: vi.fn(), connect: vi.fn(), replay: vi.fn() }));
vi.mock('../serverLegacyPrimaryDailyArchiveCatalog', () => ({ listPrivateLegacyPrimaryDailyPublications: catalog.primary }));
vi.mock('../serverOfficialDailyEditionCatalog', () => ({ listPrivateOfficialDailyArchivePage: catalog.secondary }));
vi.mock('../serverSupabaseClient', () => ({ createServerSupabaseClient: catalog.connect }));
const mocked = vi.hoisted(() => ({ community: vi.fn(), beta: vi.fn(), visible: vi.fn(), archive: vi.fn(), practice: vi.fn(), competitive: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('../serverCommunity', () => ({ isCommunityEnabled: mocked.community }));
vi.mock('../serverArchiveBetaRuntime', () => ({ listAvailableArchiveBetaPuzzles: mocked.beta }));
vi.mock('../serverOfficialDailyArchiveSection', () => ({ isOfficialDailyArchiveVisible: mocked.visible,
  isOriginalPrimaryArchiveReplayVisible: catalog.replay, parseOfficialDailyArchiveCursor: () => ({}) }));
vi.mock('../serverOfficialDailyEditionChoice', () => ({
  isOfficialDailyEditionChooserVisible: () => true, isOfficialDailyEditionPracticeVisible: mocked.practice, getOfficialDailyEditionPlayMode: () => mocked.competitive() ? 'ranked' : 'practice',
}));
vi.mock('../getPacificDailyDateString', () => ({ getPacificDailyDateString: () => catalog.today() ?? '2026-12-07' }));
vi.mock('../serverUnifiedOfficialDailyArchiveSection', () => ({ readPrivateOfficialDiscover: mocked.archive, RECENT_OFFICIAL_DATES: 5 }));
vi.mock('./serverDiscoverMetrics', () => ({ readDiscoverMetrics: vi.fn(async () => ({ byPuzzleId: {} })) }));
vi.mock('./ArchiveLocalResults', () => ({ ArchiveLocalResults: () => React.createElement('div', { 'data-testid': 'beta-results' }) }));
import { discoverSearchUrl } from './DiscoverSearchControls';
import { readDiscoverMetrics } from './serverDiscoverMetrics';
import ArchivePage from './page';
const ID = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
beforeEach(() => {
  vi.resetAllMocks();
  mocked.beta.mockResolvedValue([{ dailyNumber: 1, puzzleDate: '2026-10-20' }]);
  mocked.visible.mockReturnValue(true); mocked.practice.mockReturnValue(true); mocked.competitive.mockReturnValue(true);
  mocked.archive.mockResolvedValue({ dates: [
    { puzzleDate: '2026-12-07', editions: [{ kind: 'current-primary', puzzleId: null, puzzleDate: '2026-12-07',
      puzzleNumber: 225, editionNumber: 1, title: 'Daily Nine (All Eras)' }] },
    { puzzleDate: '2026-12-06', editions: [{ kind: 'official-secondary', puzzleId: ID, puzzleDate: '2026-12-06',
      puzzleNumber: 224, editionNumber: 2, title: 'Retro' }] },
  ], nextCursor: { puzzleDate: '2026-12-06', editionNumber: 2 } });
});
const render = async (query: Record<string,string|string[]|undefined> = {}) =>
  renderToStaticMarkup(await ArchivePage({ searchParams: Promise.resolve(query) }));
describe('Discover official library', () => {
  it('keeps Discover available when signed history has an invalid cutover', async () => {
    mocked.community.mockReturnValue(true);
    for (const flag of ['CREATOR_AUTH_ENABLED','ACCOUNT_GAME_RESULTS_ENABLED']) vi.stubEnv(flag,'true');
    vi.stubEnv('SUPABASE_URL','https://qa.supabase.co');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY','fixture');
    vi.stubEnv('CREATOR_AUTH_SITE_URL','https://game.example');
    vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM','2026-02-30');
    try {
      for (const tab of ['community','mine','all','official']) {
        const html = await render({ tab });
        expect(html).toContain('Try again');
        expect(html).toContain('aria-current="page"');
      }
    } finally { vi.unstubAllEnvs(); }
  });
  it('opens Community only when enabled and skips all official reads on that tab', async () => {
    mocked.community.mockReturnValue(true);
    const html = await render({ tab: 'community' });
    expect(html).toContain('<header class="library-heading player-section-label"><h1>Discover</h1></header>');
    expect(html).toContain('href="/archive?tab=community" aria-current="page"');
    expect(html).not.toContain('Search by title or date');
    expect(mocked.archive).not.toHaveBeenCalled();
    expect(mocked.beta).not.toHaveBeenCalled();
    const home = await render();
    expect(home).toContain('href="/archive" aria-current="page">All</a>');
    expect(home).toContain('href="/archive?tab=official">Official');
    expect(home).toContain('Search all lineups');
    expect(home).toContain('Today</span>');
    expect(home).toContain('aria-label="Daily Nine (All Eras) · Today · ');
    expect(home).toContain('Browse all');
    expect(home).not.toContain('tab=mine');
    expect(home).not.toContain('See all ›');
    expect(mocked.archive).toHaveBeenCalledWith({}, { now: expect.any(Date), view: 'strip' });
    expect(await render({tab:'official'})).toContain('Recent official dates');
    mocked.community.mockReturnValue(false);
    expect(await render({ tab: 'community' })).not.toContain('Community');
  });
  it('selects only My creations even with a supplied byline and leaves the calendar and rollback separate', async () => {
    mocked.community.mockReturnValue(true);
    const html = await render({ tab: 'mine', creator: 'intruder' });
    expect(html).toContain('href="/archive?tab=mine" aria-current="page"');
    expect(html).not.toContain('intruder');
    expect(mocked.archive).not.toHaveBeenCalled();
    expect(await render({ tab: 'mine', month: '2026-12' })).not.toContain('tab=mine');
    mocked.community.mockReturnValue(false);
    expect(await render({ tab: 'mine' })).not.toContain('tab=mine');
  });
  it('keeps existing rollback fallback without privileged official reads', async () => {
    mocked.visible.mockReturnValue(false);
    expect(await render()).toContain('beta-results');
    expect(mocked.archive).not.toHaveBeenCalled();
  });
  it('shows one official day and links to the other published date on the official page', async () => {
    const html = await render();
    expect(html).toContain('Recent official dates');
    expect(html).toContain('/archive?month=2026-12');
    expect(html).toContain('href="/daily/main/2026-12-07"');
    expect(html).toContain('aria-current="date"');
    expect(html).not.toContain('More lineups</h2>');
    expect(html).toContain('tab=official&amp;day=2026-12-06');
    expect(html).not.toContain('Retro');
    expect(html).not.toContain('Order this page');
    expect(html).not.toContain('Sort lineups');
    expect(mocked.archive).toHaveBeenCalledWith({}, { now: expect.any(Date), view: 'recent' });
  });
  it('round trips to all results on clearing, returning to newest and resetting the cursor', async () => {
    expect(discoverSearchUrl('', 'oldest', undefined, false, true)).toBe('/archive?sort=oldest');
    expect(discoverSearchUrl('', 'newest', undefined, false, true)).toBe('/archive?sort=newest');
    const html = await render({ afterDate: '2026-12-06', afterEdition: '2' });
    expect(html).toContain('href="/archive?sort=newest">Back to first page');
    expect(html).not.toContain('Show oldest first');
  });
  it('supports empty calendars and skips Community and search', async () => {
    mocked.archive.mockResolvedValue({dates:[],nextCursor:null});
    const html = await render({month:'2026-12'});
    expect(html).toContain('<header class="library-heading"><h1>Daily Nine Archive</h1></header>');
    expect(html).toContain('December 2026');
    expect(html).toContain('No games available');
    expect(html).not.toContain('Search by title');
    expect(html).not.toContain('Next month');
    expect(html).not.toContain('Previous month');
    expect((html.match(/ unavailable"/g) ?? []).length).toBe(31);
    expect(mocked.archive).toHaveBeenCalledWith({month:'2026-12'}, { now: expect.any(Date), view:'calendar' });
  });
  it('lists today and past exact playable official lineups with global filter controls', async () => {
    const html = await render({sort:'newest'});
    expect(html).toContain('<header class="library-heading player-section-label"><h1>Discover</h1></header>');
    expect(html).toContain('Daily Nine (All Eras)');
    expect(html).toContain('Retro');
    expect(html.indexOf('Daily Nine (All Eras)')).toBeLessThan(html.indexOf('Retro'));
    expect(html).toContain('href="/daily/editions/' + ID + '?date=2026-12-06"');
    expect(html).toContain('name="search"'); expect(html).not.toContain('type="date"');
    expect(html).toContain('Search by title or date'); expect(html).toContain('Oldest');
    expect(html).toContain('Dec 7, 2026'); expect(html).toContain('Dec 6, 2026');
    expect(html).not.toContain('Discover includes playable official lineups from');
    expect(html).not.toContain('Archive beta'); expect(html).not.toContain('Daily #224');
    expect(mocked.beta).not.toHaveBeenCalled();
    expect(mocked.archive).toHaveBeenCalledWith({sort:'newest'}, { now: expect.any(Date) });
  });
  it('preserves title/date/order on keyset continuation and resets only the cursor', async () => {
    const query = { q: 'Retro', date: '2026-12-06', sort: 'oldest', afterDate: '2026-12-06', afterEdition: '1' };
    const html = await render(query);
    expect(mocked.archive).toHaveBeenCalledWith(query, { now: expect.any(Date) });
    expect(html).toContain('/archive?sort=oldest&amp;q=Retro&amp;date=2026-12-06&amp;afterDate=2026-12-06&amp;afterEdition=2');
    expect(html).toContain('/archive?sort=oldest&amp;q=Retro&amp;date=2026-12-06');
    expect(html).toContain('Back to first page');
    expect(html).toContain('type="hidden" name="date" value="2026-12-06"');
  });
  it('retains the literal-title input name when an existing query looks like a date', async () => {
    const html = await render({ q: '12/6' });
    expect(html).toContain('name="q" value="12/6"');
  });
  it('rejects invalid repeated filters before privileged reader and never reflects secrets', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const html = await render({ q: ['PRIVATE', 'OTHER'] });
      expect(html).toContain('Invalid search');
      expect(html).toContain('href="/archive?tab=official">Clear filters</a>');
      expect(html).not.toContain('PRIVATE');
      expect(mocked.archive).not.toHaveBeenCalled();
    } finally { log.mockRestore(); }
  });
  it('keeps the current main available on an unfiltered provider failure and redacts the fault', async () => {
    mocked.archive.mockRejectedValue(new Error('PRIVATE_PROVIDER_TOKEN'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const html = await render();
      expect(html).toContain('Daily Nine (All Eras)');
      expect(html).toContain('temporarily unavailable');
      expect(html).not.toContain('PRIVATE_');
      expect(log).toHaveBeenCalledWith('official-daily-archive-read-failed', { kind: 'unknown' });
      expect(await render({ q: 'Retro' })).not.toContain('Daily Nine (All Eras)');
    } finally { log.mockRestore(); }
  });
  it('shows a sanitized legacy rollback failure', async () => {
    mocked.visible.mockReturnValue(false);
    mocked.beta.mockRejectedValue(new Error('PRIVATE_BETA_TOKEN'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const html = await render();
      expect(html).toContain('The Archive beta is temporarily unavailable.');
      expect(html).not.toContain('PRIVATE_BETA_TOKEN');
    } finally { log.mockRestore(); }
  });
});

describe('server calendar window', () => {
  const actual = () => vi.importActual<typeof import('../serverUnifiedOfficialDailyArchiveSection')>(
    '../serverUnifiedOfficialDailyArchiveSection');
  it('opens an older Official link on its exact calendar date and reads only that day’s comparisons', async () => {
    const day = '2027-01-01';
    catalog.today.mockReturnValue('2027-01-08');
    catalog.replay.mockReturnValue(true);
    catalog.primary.mockResolvedValue({ nextCursor: null, publications: ['2027-01-04', day].map(puzzleDate => ({
      puzzleDate, puzzleNumber: getDailyPuzzleNumber(puzzleDate), sealedPrimaryPuzzleId: 'daily-' + puzzleDate + '-editorial-12345678',
    })) });
    catalog.secondary.mockResolvedValue({ nextCursor: null, dates: [{ puzzleDate: day, editions: [{
      puzzleId: ID, puzzleDate: day, puzzleNumber: getDailyPuzzleNumber(day), title: 'New Year', editionNumber: 2,
    }] }] });
    mocked.archive.mockImplementation((await actual()).readPrivateOfficialDiscover);
    const html = await render({ tab: 'official', day });
    expect(html).toContain('Daily Nine Archive');
    expect(html).toContain('aria-label="Jan 1, 2027 · 2 games"');
    expect(html).toContain('/archive/original/2027-01-01/daily-2027-01-01-editorial-12345678');
    expect(html).toContain('/daily/editions/' + ID + '?date=2027-01-01');
    expect(html).not.toContain('/daily/main/');
    expect(mocked.archive).toHaveBeenCalledOnce();
    expect(mocked.archive).toHaveBeenCalledWith({ month: '2027-01' }, { now: expect.any(Date), view: 'calendar' });
    expect(readDiscoverMetrics).toHaveBeenCalledOnce();
    expect(readDiscoverMetrics).toHaveBeenCalledWith({
      dates: [{ puzzleDate: day, editions: [expect.objectContaining({ kind: 'sealed-primary' }), expect.objectContaining({ puzzleId: ID })] }],
      nextCursor: null,
    }, expect.objectContaining({ kind: 'current-primary', puzzleDate: '2027-01-08' }));
    const recent = await render({ tab: 'official', day: '2027-01-04' });
    expect(recent).toContain('Recent official dates');
    expect(recent).toContain('/archive/original/2027-01-04/');
    expect(recent).not.toContain('/daily/main/');
  });
  it('applies an entered date before the selected day but keeps title searches local',async()=>{
    catalog.today.mockReturnValue('2027-01-04');
    for(const search of ['1/3','2027-01-03']){
      const html=await render({tab:'official',day:'2027-01-04',search});
      expect(html).toContain('name="day" value="2027-01-03"');
      const params=mocked.archive.mock.calls.at(-1)![0];
      expect(params.search).toBe(search);
      expect(params.date).toBeUndefined();
    }
    await render({tab:'official',day:'2027-01-04',q:'1/3'});
    expect(mocked.archive.mock.calls.at(-1)![0]).toMatchObject({q:'1/3',date:'2027-01-04'});
  });
  it('leaves an unavailable selected day empty in the calendar and recent strip without reading other scores', async () => {
    catalog.today.mockReturnValue('2026-12-09');
    for (const query of [{ tab: 'official' }, { month: '2026-12' }]) {
      const html = await render({ ...query, day: '2026-12-08' });
      expect(html).toContain('No games available for Dec 8, 2026.');
      expect(html).not.toMatch(/href="\/daily\/|aria-current="date"/);
    }
    mocked.archive.mockRejectedValue(new Error('SENSITIVE_PROVIDER_DETAILS'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const query of [{ tab: 'official' }, { month: '2026-12' }]) {
        const html = await render({ ...query, day: '2026-12-08' });
        expect(html).toContain('unavailable');
        expect(html).not.toMatch(/href="\/daily\/|SENSITIVE_PROVIDER_DETAILS/);
      }
    } finally { log.mockRestore(); }
    expect(readDiscoverMetrics).not.toHaveBeenCalled();
  });
  it('rejects invalid, repeated, future, pre-launch or conflicting days before a catalog read', async () => {
    catalog.today.mockReturnValue('2027-01-08');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const query of [{ day: '' }, { day: ['2027-01-05', 'PRIVATE'] }, { day: '2027-01-09' }, { day: '2026-12-32' },
        { day: '2026-12-05' }, { day: '2026-12-31', month: '2027-01' }, { day: '2027-01-05', date: '2027-01-06' }]) {
        const html = await render({ tab: 'official', ...query });
        expect(html).toContain('Invalid official date.');
        expect(html).not.toMatch(/href="\/daily\/|PRIVATE/);
      }
    } finally { log.mockRestore(); }
    expect(mocked.archive).not.toHaveBeenCalled();
    expect(readDiscoverMetrics).not.toHaveBeenCalled();
  });
  it('rejects repeated, invalid, pre-launch and future months before any database connection', async () => {
    const { readPrivateOfficialDiscover } = await actual();
    for (const month of [['2026-12','2026-12'], '2026-13', '2026-11', '2027-01', '2026-12-01']) {
      await expect(readPrivateOfficialDiscover({month}, {view:'calendar'})).rejects.toThrow();
    }
    expect(catalog.connect).not.toHaveBeenCalled();
  });
  it('crosses years with an exclusive upper bound and requests both eligible kinds', async () => {
    const { readPrivateOfficialDiscover } = await actual();
    catalog.today.mockReturnValue('2028-01-01');
    catalog.replay.mockReturnValue(true);
    catalog.primary.mockResolvedValue({ nextCursor:null, publications:['2027-12-31','2027-11-30'].map(puzzleDate => ({
      puzzleDate, puzzleNumber:getDailyPuzzleNumber(puzzleDate), sealedPrimaryPuzzleId:'daily-'+puzzleDate+'-editorial-12345678',
    })) });
    catalog.secondary.mockResolvedValue({dates:[],nextCursor:null});
    const data = await readPrivateOfficialDiscover({month:'2027-12'}, {view:'calendar'});
    expect(catalog.primary.mock.calls[0]?.[1]).toEqual({afterDate:'2028-01-01',pageSize:100});
    expect(data?.dates.map(group => group.puzzleDate)).toEqual(['2027-12-31']);
    expect(catalog.secondary).toHaveBeenCalledOnce();
  });
  it('preserves today when replay is closed and excludes practice previews', async () => {
    const { readPrivateOfficialDiscover } = await actual();
    const puzzleDate = '2026-12-07';
    catalog.replay.mockReturnValue(false);
    mocked.competitive.mockReturnValue(false);
    catalog.secondary.mockResolvedValue({nextCursor:null, dates:[{puzzleDate,editions:[{
      puzzleId:ID, puzzleDate, puzzleNumber:getDailyPuzzleNumber(puzzleDate), title:'Practice', editionNumber:2,
    }]}]});
    const data = await readPrivateOfficialDiscover({}, {view:'recent'});
    expect(catalog.primary).not.toHaveBeenCalled();
    expect(data?.dates.flatMap(group => group.editions.map(entry => entry.kind))).toEqual(['current-primary']);
  });
});

it('uses the full official reader in All, preserving its own return, reset and continuation links', async () => {
  mocked.community.mockReturnValue(true);
  const query = { tab:'all', sort:'oldest', afterDate:'2026-12-06', afterEdition:'1' };
  const html = await render(query);
  expect(mocked.archive).toHaveBeenCalledWith(query, {now:expect.any(Date)});
  expect(html).toContain('href="/archive" aria-current="page"');
  expect(html).toContain('Search by title, creator or date');
  expect(html).not.toContain('Recent Daily Nine games');
  expect(html).toContain('href="/archive?tab=all&amp;sort=oldest&amp;afterDate=2026-12-06&amp;afterEdition=2"');
  expect(html).toContain('href="/archive?tab=all&amp;sort=oldest">Back to first page');
  expect(await render({tab:'all',sort:'bogus'})).toContain('href="/archive?tab=all">Clear filters');
  expect(await render({tab:'all',month:'2026-12'})).not.toContain('tab=all');
  mocked.community.mockReturnValue(false);
  expect(await render({tab:'all'})).not.toContain('tab=all');
});

it('uses the whole matching catalog for personal filters even on a prior page, but never on calendar or rollback',async()=>{
  mocked.community.mockReturnValue(true);
  for (const flag of ['CREATOR_AUTH_ENABLED','ACCOUNT_GAME_RESULTS_ENABLED']) vi.stubEnv(flag,'true');
  vi.stubEnv('SUPABASE_URL','https://qa.supabase.co');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY','fixture');
  vi.stubEnv('CREATOR_AUTH_SITE_URL','https://game.example');
  try {
    const html = await render({tab:'all',status:'active',afterDate:'2026-12-06',afterEdition:'2',search:'Retro'});
    expect(mocked.archive).toHaveBeenLastCalledWith(expect.objectContaining({search:'Retro',afterDate:undefined,afterEdition:undefined}),
      {now:expect.any(Date),view:'status'});
    expect(html).toContain('Game status');
    expect(html).not.toContain('Lineup recommendations');
    for (const query of [{pick:'1'}, {status:'unplayed'}]) {
      const personal = await render({...query,tab:'all',afterDate:'2026-12-06',afterEdition:'2'});
      expect(mocked.archive).toHaveBeenLastCalledWith(expect.objectContaining({afterDate:undefined,afterEdition:undefined}),
        {now:expect.any(Date),view:'status'});
      expect(personal).toContain(query.pick ? 'Back to list' : 'Surprise Me');
      expect(personal).not.toContain('Lineup recommendations');
    }
    expect(await render({month:'2026-12',status:'active'})).not.toContain('Game status');
    mocked.community.mockReturnValue(false);
    expect(await render({tab:'all',status:'active'})).not.toContain('Game status');
  } finally { vi.unstubAllEnvs(); }
});

it('opens only the full ranked feed for fresh visits and explicit Hot filters, with the other three sources intact',async()=>{
  vi.stubEnv('DISCOVER_RANKED_LINEUPS_ENABLED','true');
  mocked.community.mockReturnValue(true);
  try{
    for(const q of [{},{tab:'hot',search:'Blue'},{tab:'hot',q:'12/7',status:'active'}]){
      const html=await render(q);
      expect(html).toMatch(/tab=hot[^"]*" aria-current="page"/);
      expect(html).toContain('Search Hot lineups');
      expect(html).toContain('Loading lineups');
      expect(html).not.toMatch(/Surprise Me|Recent Daily Nine games|daily-calendar/);
      const tabs=['hot','official','community','all'].map(tab=>html.indexOf('tab='+tab));
      expect(tabs[0]).toBeGreaterThan(0);
      expect(tabs).toEqual([...tabs].sort((a,b)=>a-b));
    }
    expect(mocked.archive).not.toHaveBeenCalled();
    expect(await render({tab:'hot',search:['bad','url']})).toContain('Invalid search');
    expect(await render({tab:'community'})).toContain('Loading community lineups');
    expect(mocked.archive).not.toHaveBeenCalled();
    expect(await render({tab:'all'})).toContain('Search all lineups');
    expect(await render({status:'complete'})).toContain('Search all lineups');
    expect(await render({tab:'official'})).toContain('Recent official dates');
    expect(await render({q:'Retro'})).toContain('Search official lineups');
    expect(await render({month:'2026-12'})).toContain('Daily Nine Archive');
  }finally{vi.unstubAllEnvs();}
});
