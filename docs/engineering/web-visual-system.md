# Web visual system and player journeys

Start with the task the player is trying to finish. Find the matching [journey](#journeys), then check the affected [patterns](#change-impact), [tables](#table-families) and [state transitions](#review-by-state). Paths in the tables are relative to `apps/web/app/`. A file listed twice has more than one job. Feature gates still determine which variants can appear.

This is the living implementation map. [Issue #815](https://github.com/kastnerjon/initial-baseball/issues/815) holds observations, screenshots, decisions and verification. A difference recorded here is not automatically a design decision. Preserve game rules, account boundaries, availability and eligibility when aligning the UI.

## Design decisions

Show the product owner a visual mockup before implementing any player-facing UI or UX change. Record the approved direction and scope in [#815](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8196062886). Design approval and production release approval are separate.

Start here when a change is proposed, before building it. Follow the journey, then trace the shared control, wrapper, stylesheet and route overrides. Classify separate elements independently.

| Scope | Test | Example |
| --- | --- | --- |
| Local | Only this task needs the change | Discover's page-order note |
| Component-wide | The same interaction or visual family should change wherever used | A disclosure arrow in player and creator score rows |
| Global | A sitewide convention changes | Display type or keyboard focus treatment |

Explain current friction, the recommendation and any standard it revises. Name automatic consumers, manual work, useful parallels and exceptions with reasons. Show a mockup if that makes a material choice clearer. Ask one material question at a time, log the owner's decision in #815 and implement the full approved scope. A recorded implementation is not a mandate to retain it.

**Example — redesign Discover.** Present Official and Community together. A change to a Discover selector can leave My Games, My Creations and creator statistics untouched. A shared header token reaches other sheets listed below. Inspect My Games' separate list and detail views, My Creations actions, creator reports, archive fallbacks and compact game rankings. Recommend carrying text hierarchy, search clearing, row affordances and meaningful focus cues across matching tasks. Preserve first-column visibility, sorting, scroll, privacy, return paths and data-fetch strategies according to the task. Decide whether new lineup information also belongs in the featured menu, saved summaries and creator library. Ask which family should adopt a new treatment before extending it. The approved library rollout is tracked in #815 L01–L06.

## Journeys

```mermaid
flowchart TD
  Nav[Discover · All] --> Official[Daily or themed]
  Home[IB] --> Today[Today’s Daily Nine] --> Play
  Nav --> Custom[Community or friend link]
  Official --> Play[Play]
  Custom --> Play
  Play --> AB[Review resolved at-bats]
  AB --> Play
  Play --> Finish[Your results]
  Finish --> Share[Leaderboard and share when eligible]
  Account[My Account] --> Games[My Games]
  Games -->|Resume| Play
  Games -->|Completed| Saved[Saved summary]
  Saved -->|When available| Finish
  Account --> Creations[My Creations]
  Creations -->|Draft| Create[Create]
  Create -->|Save and share| Custom
  Creations -->|Saved lineup| Report[Creator report]
  Custom -->|Owner preview| Report
```

| Where a player starts | Entry points | What to follow through |
| --- | --- | --- |
| Today's Daily or a dated game | `page.tsx`, `daily/main/[puzzleDate]/page.tsx`, `components/DailyModePage.tsx` | Open, play, leave and return. Compare scheduled, fallback and unavailable days. Keep the exact date and lineup across rollover. |
| Lineups menu, chooser or a themed link | `daily/editions/page.tsx`, `daily/editions/[puzzleId]/page.tsx`, `components/OfficialDateHeading.tsx` | Check title and date in picker, active summary, results, leaderboard and share. Include practice, unavailable and already played states. Never infer competition from a shared layout. |
| Discover and today’s completed Daily Nine → recommendations | `archive/DiscoverHighlights.tsx`, `components/PostgameHighlights.tsx`, `components/GameCompleteView.tsx`, `archive/discover.css` | Verify two or three Hot picks, recent fallback, service failure, hidden tab, restored page, report, creator, Play / Resume / Results and Browse all. Keep active play, share copy, practice, historical, Custom and named results separate. |
| Game browsing | `components/presentation/LineupRow.tsx`, `player-surfaces.css` | One link with badge, title, summary, personal detail and action. Keep reporting and any future creator links as separate targets. |
| Discover → Official | `archive/page.tsx`, `archive/discover.css`, `archive/UnifiedOfficialDailyArchiveSection.tsx`, `archive/OfficialDiscoverRows.tsx`, `archive/DiscoverSearchControls.tsx`, `archive/DiscoverScoreTable.tsx` | Search by title or date, sort, page, open a game or saved result, then return. Check deferred metrics, empty filters, retries and missing replay links. |
| Original or older games | `archive/original/[puzzleDate]/[puzzleId]/page.tsx`, `components/OriginalPrimaryReplayHistoryMarker.tsx`, `archive/ArchiveLocalResults.tsx`, `archive/[dailyNumber]/page.tsx`, `classic/page.tsx` | Compare exact original replay with dated main. Separately check legacy numbered archive, Classic or redirect where enabled. Do not substitute a different edition with the same players. |
| Discover → Daily Nine Archive | `archive/page.tsx`, `archive/DiscoverScoreTable.tsx` (DailyDates), `archive/discover.css`, `serverUnifiedOfficialDailyArchiveSection.ts`, `archive/serverDiscoverMetrics.ts` | Strip and monthly calendar inherit row difficulty, Pacific day, exact saved action and original replay links. Test today, month and year boundaries, inaccessible dates, missing comparisons, selection by keyboard and tap, then return. The strip navigates directly. The calendar selects first and shows details with one action. My Games and legacy beta remain separate. |
| Discover → Saved results | `archive/DiscoverResults.tsx`, `archive/page.tsx`, `archive/AllLineups.tsx`, `archive/DiscoverScoreTable.tsx`, `archive/CommunityDiscover.tsx` | Verify exact Results links, guest continuity, account switch, timeout, retry and the calendar on another device. |
| Discover → Game status | `archive/DiscoverStatus.tsx`, `archive/DiscoverSearchControls.tsx`, `archive/DiscoverResults.tsx`, `archive/AllLineups.tsx`, `archive/CommunityDiscover.tsx` | Component-wide [L03g](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8205045671). All statuses, In progress or Completed. Combine with search and sort on All, Official, Community, creator and public My creations. Preserve status across source links. Keep private search out of URLs. Filter before paging and keep Resume and Results links. Show checking, incomplete history, no matches and retry states. Calendar, My Games and private management keep their own controls. |
| Discover → All lineups | `archive/AllLineups.tsx`, `archive/UnifiedOfficialDailyArchiveSection.tsx`, `archive/CommunityDiscover.tsx`, `archive/DiscoverSearchControls.tsx` | Search title, creator or date. Verify oldest/newest, split dates, return after withdrawal and unavailable catalogs. |
| Discover → Choose source | `archive/page.tsx`, `components/presentation/DiscoverSources.tsx`, `archive/discover.css` | Switch between All, Official and Community. Reach My creations from Account → My Creations → View my public lineups. Check focus, wrapping and current source. Keep My creations limited to the signed-in creator’s public lineups. Verify sign-out, account switches and return after withdrawal. |
| Discover → Community, My creations or direct Custom link | `archive/CommunityDiscover.tsx`, `custom/[puzzleId]/page.tsx`, `custom/CustomLineupGame.tsx` | Search by lineup or creator, filter, open and return. Report is a separate action. Compare public and link-only access, missing games, owner preview and return through My Account. |
| My Account | `account/page.tsx`, `account/AccountClient.tsx`, `account/AccountProfileEditor.tsx` | Verify origin, sign in, edit name, return to a Custom game, go to My Games or My Creations, sign out. Check cancel, invalid code, retry, keyboard focus and account switch. Keep verified email private. No profile Anonymous toggle. |
| My Games | `results/page.tsx`, `results/MyGames.tsx`, `results/AccountGameResultsView.tsx`, `results/AccountGameViews.tsx`, `results/ResultsView.tsx`, `results/useGameSearch.tsx` | Games and My Stats switch only on a verified account. Keep Games mounted for filters and open summaries. Exclude device-only finishes from Career and reset on owner change. Resume confirmed account games and local starts in one In Progress list with existing bars and no storage labels. Inspect recent local finishes, search completed games, expand a summary and reopen when available. Direct selections and list cards use Open scorecard for the same eligible primary. Pass the replay gate to the selected account result. Keep the receipt marker for device history. Keep one Back to My Games for the selected result, including missing matches and unavailable history. Index themed games by title without a Daily number. Compare account switches, list entry and older pages. Keep device history distinct from verified account results. |
| Create → Drafts | `create/page.tsx`, `create/AccountCustomLineupBuilder.tsx`, `admin/custom-nine/CustomNineCreatorView.tsx`, `admin/custom-nine/OtherBrowserDrafts.tsx`, `admin/custom-lineup/CustomLineupShareLink.tsx`, `admin/custom-nine/CustomLineupSlotPicker.tsx` | Start or resume, replace and reorder, choose hints, title and visibility, then leave and recover. Cover local guest copy, sign-in import, unsaved changes, full library, two editors, conflicts, retry and discard. Name the browser copy before discard. Cancel must leave it untouched. The public builder uses files under admin. |
| My Creations → Saved lineups or Drafts | `account/creations/page.tsx`, `account/creations/MyCreationsClient.tsx`, `account/creations/CreatorAttributionEditor.tsx` | Search, change tab, paginate, resume, import or recover edits. Check empty and account-changed states, discard confirmation, older rows, share actions and legacy name removal. |
| Saved lineup or creator preview → private report | `account/creations/[puzzleId]/page.tsx`, `components/CreatorReport.tsx`, `components/CommunityVisibility.tsx` | Verify owner before showing any roster. Inspect lineup, average, top scores and share options. Copy only the playable URL. CreatorReport and MyCreationsClient copy separately. CustomLineupShareLink is the post-issue field on Create. Check visible username, unlisted, removed and unavailable states. Removal from Discover preserves play by link. |

## Change impact

**Player navigation · Global · [#815 L05](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8261357163).** In the compact header, reserve 44px each for IB and the Help slot. Give the links between them equal widths even when Create is unavailable. Keep these rules in `player-surfaces.css` so a page stylesheet or the `DailyBannerHelp` portal cannot reposition links. The empty slot has no control or tab stop. Check Daily, themed games, Custom, Discover, Create, Account, My Games, replays and creator pages. Compare centers at the same viewport width through hydration and Help mounting. Verify a visible active underline, keyboard focus and 44px touch targets. Account keeps its safe My Games destination until origin verification. The legacy dropdown, page tabs, gameplay headings, admin and auth callbacks stay separate.

**Window width · [L05 live follow-up](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8261986608).** Compare short Create and Account with long Discover and My Games at the same window size with classic scrollbars visible. From 360px, reserve the browser's native scrollbar space on compact player pages so the page and links stay centered together. Below 360px preserve the 320px minimum without forcing a gutter. Overlay scrollbars need no space. Leave the legacy header and pages without compact navigation alone.

**Resume · Component-wide · #844.** [Owner decision](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8236060535). The private My Games shelf can include link-only Custom. Discover applies the same progress to existing eligible rows before filtering and paging, including the Daily strip, calendar and public recommendations on Discover. Preserve catalog titles and links. Keep hints local and omit mere openings. Show a retry for incomplete reads. No storage badges or routine sync messages. Keep separate local result recovery. The postgame recommendation panel and featured menu outside Discover keep their existing device shortcuts.

**Saved results · Component-wide · #815 L03e.** [Scope and verification](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8193736761). One automatic background check above the lists supplies account completions and the owner for local shortcuts. Keep ordinary navigation usable throughout. A verified finish takes precedence over stale Resume hints. Open the exact Daily result or the existing Custom gate, which checks ownership again. Do not borrow guest points or percentiles for an account. Preserve earlier device-only scores. Clear private state on departure and recheck on return. Offer Try again on failure. Play is an action and does not prove a game unplayed.

**All lineups · Component-wide · #815 L03d.** [Source scope](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8192248479). [L03f](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8196648154) makes All the landing page with the Daily strip, Today and Archive. Below it show hourly Hot lineups or Recent lineups. Browse all opens the combined list for browsing and searching across dates. Keep Official and Community separately selectable. Use the same display dates as the source lists, the same exact destinations and the same public byline and report controls. Show the word Official on its rows. Keep date order across pages, provisional device actions separate from verified status, and unavailable sources distinct from zero matches. Check the three tabs in one row on narrow screens and the four-tab personal collection in two columns, with visible keyboard focus and 44px targets. Scrolling back after failure must wait for Try again. Retire postgame picks at midnight Pacific. Keep individual source controls, private management, My Games and the featured menu distinct.

**My creations in Discover · Component-wide · #815 L03c.** [Approved selection](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8160956480). `components/presentation/DiscoverSources.tsx` shows three main sources and preserves the fourth only on the personal public collection. Calendar and legacy rollback stay separate. The private source at `/archive?tab=mine` uses `archive/CommunityDiscover.tsx` and the same public row, local sort, length, byline, report and play actions. Link to My Creations for management. Drafts, unlisted games, owner-only actions and creator reports belong there. Keep sign-in, no public rows, no filter matches and failed reads distinct. Discard stale responses and clear personal rows on leave. Recheck identity and publication on return. Keep length and order in the history entry. Search on My creations stays in memory for the same account. The public collection can restore search from history. Keep My Games, the featured menu and the official calendar independent.

**Creator links · Component-wide · #815 L03b.** See [owner decision and boundaries](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8154410466). Only eligible public rows in Discover, the library and creator results may link the current byline using its stable public key. Make that link a sibling of the primary lineup action and the report button. Recheck the current listing when paging or returning. Empty collections disclose no profile. Never infer Manage by matching names. Username editing and publishing need separate persistence notices before web exposure. Shared game links can include unlisted credit and must not inherit public key lookup automatically. Device history, private reports, drafts and leaderboards stay distinct. CommunityDiscover uses /archive?tab=community&creator=<key> for the searchable collection. Verify separate lineup, byline and report targets, a rename, a return from browser cache after withdrawal, and empty versus unavailable states. AccountProfileEditor and both CommunityVisibility publication paths explain persistent links. The public key never authorizes management.

**First visit · Local · [#815](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8168579281).** On the primary points-v4 Daily Nine page, `DailyModePage` opts the session into waiting for first help. `DailyHowToDialog` reports its initial decision through the `DailyBannerHelp` portal. During automatic help, an unstarted game in `DailyInningGame` waits to load both its nine-slot snapshot and active leaderboard. The dialog can close by button, backdrop or Escape. Return focus to the trigger. Play never waits for statistics. If opening fails or the player has seen help, proceed automatically. Reopening help leaves reads alone. Check guest and account restore, resolved at-bats, owned completions and replay. Preserve independent archive, themed, Custom and legacy behavior. No sitewide change to disclosure loading.

**Daily comparisons · Component-wide · #815.** `useDailyGameComparisons` and `useDailyScorecardSnapshot` serve Daily, the original archive and completed Daily reopens from My Games. Your Nine loads all nine slots at open and refreshes them with the overall comparison in one request at terminal points or reopen. The scorecard stays usable immediately. Each comparison may wait briefly for the other. Show the valid half independently, retry only failed slots once and never poll. Keep first-visit help gating, separate early totals for the legacy scoreboard, secondary credential paths, practice suppression and Custom challenge eligibility. No changes to scoring, layout or controls.

**Example — change a scorecard row.** Daily and themed use `PitchResultList`. Custom uses `CustomLineupScorecard`. Both pass through `DailyNineYourNine` → `CompletedBoxScore` → `ScoreBreakdownRow`. Editing the last component also affects the creator report. Editing only the box score misses that report, the My Games summaries and the controls above and below the table.

| Change | Shared implementation | Check separately |
| --- | --- | --- |
| Navigation, spacing or title | `layout.tsx`, `components/PlayerNavigation.tsx`, `components/FeaturedLineupNavigation.tsx`, `styles.css`, `player-surfaces.css` | With both catalogs enabled use IB for today, Discover, Create when available and Account. Preserve the existing help portal and account fallback. On rollback compare closed/open menu, active link, help slot, long titles, account hydration and route changes. Defer featured reads until interest in the Lineups trigger or native opening. Preserve open-only behavior on Create and private reports. Account links safely fall back to device results until the origin is verified. Never make root rendering request-dependent for this. |
| Gameplay frame | `components/DailyGameplayHeader.tsx`, `components/DailyBannerHelp.tsx`, `components/DailyModeNavigation.tsx`, `components/DailyFooter.tsx`, `daily-shell.css`, `daily-responsive.css` | Daily and themed help, Custom byline and reserved space, archived headings, older mode links. Inspect the full band and the gap below it through loading, resolution and completion. |
| Open, resume and recover | `components/AccountLineupGate.tsx`, `components/CompetitiveDailyGame.tsx`, `components/DailyGameplayOwnershipMessage.tsx`, `components/SignedGameCompletionRecovery.tsx` | Compare signed, guest and practice flows as applicable. Verify expired, already finished, offline, changed account and retry. Hide private data during checks. Focus, blur or a keyboard tap must not restart the game or lose the intended action. |
| Guess, Hint, Give up, Next | `components/DailyInningGame.tsx`, `custom/CustomLineupGame.tsx`, `components/AtBatCard.tsx`, `components/SearchInput.tsx`, `components/ResultsDropdown.tsx`, `components/ConfirmGiveUp.tsx`, `daily-game.css`, `custom/custom-lineup.css` | The card is shared. Verify each mode's handlers independently. Cover keyboard selection, no match, slow or failed lookup, double tap, cancel, masked and revealed hints, last strike and the final at-bat. Keep local hints responsive. |
| Resolve a player | `components/AtBatCard.tsx`, `components/ResultDisplay.tsx`, `components/PlayerRevealCard.tsx`, `components/DailyNineAtBatComparison.tsx`, `components/CountIndicator.tsx`, `daily-results.css` | Daily Nine, themed and Custom points-v4 share the outcome, name, `careerSummary.ts` four-column grids, Your Score / Avg Score / Percentile, then paired Full career stats and How others scored controls in `daily-refined-gameplay.css`. Start closed, switch full-width panels by tap or keyboard, reset on Next. Test correct, strikeout and give-up, long teams, partial innings K/9, two-way grids, expanded AB and SLG and the last action. Practice keeps career detail without peers. Check loading, missing data and late comparisons. Match the game panel score. Standalone and legacy cards retain native season disclosure. Preserve hint fields and scorecard abbreviations. |
| Open progress or Your results | `components/PitchResultList.tsx`, `custom/CustomLineupScorecard.tsx`, `components/DailyNineYourNine.tsx`, `components/DailyGameplayFooter.tsx`, `daily-your-nine.css`, `daily-refined-gameplay.css` | Check trigger, visible and accessible progress, identifier, totals, game vs at-bat average, Reveal players, current and upcoming markers, **then** the rows. Compare the footer total. Check zero rows and the gap between a resolved player and Next. |
| Expand a score | `components/CompletedBoxScore.tsx`, `components/ScoreBreakdownRow.tsx`, `components/ScoreBreakdownChart.tsx`, `components/presentation/ScoreDistribution.tsx`, `components/DailyNineAtBatDistribution.tsx`, `daily-score-distributions.css` | Live rows and the resolved card use the distribution adapter. Finished rows and creator report can supply bars directly. Compare peer count label, personal marker, row stripe, toggle position, detail width and unavailable data in all four places. |
| Finish or reopen | `components/GameCompleteView.tsx`, `components/AccountCompletedDailyGame.tsx`, `custom/CustomLineupCompletedResults.tsx`, `custom/CustomLineupTerminalPanel.tsx`, `components/DailyNineCompletedComparison.tsx`, `components/FinalScoreHistogram.tsx` | Check score, average and percentile tiles, practice, variable lengths, histogram and save feedback. Compare immediate finish, reload, signed reopen and My Games summary. The histogram is a whole-game distribution. Custom result sharing must explain link access for both Public and Unlisted without promising privacy. |
| Leaderboard and share | `components/ResultsDisclosure.tsx`, `components/DailyNineLeaderboard.tsx`, `custom/CustomLineupLeaderboard.tsx`, `custom/CustomLineupCompletionDisplay.tsx`, `components/ResultShareSection.tsx`, `components/DailyShareCard.tsx`, `daily-leaderboard.css` | Active footer vs final board vs creator top scores. Compare anonymity, allowed edits, rank ties, empty, retry and private results. Show the full card immediately on all eligible completions and reopens. Custom explains link access. Legacy games use DailyShareCard directly. Creator invitations remain separate. Check copy success/failure, title, initials, points, destination and visibility wording even after revealing players. |
| Other rulesets and older presentations | `components/AtBatProgressTracker.tsx`, `daily-at-bat-progress.css`, `components/DailyScorebug.tsx`, `components/ScorebugShell.tsx`, `components/ScoreLine.tsx`, `daily-scoreboard.css`, `components/DailyNineScoreDistributionCharts.tsx`, `components/NineAtBatStackedDistribution.tsx` | Trace actual callers before changing legacy progress, innings, stacked charts or score text. A retained renderer does not prove a production route uses it. |

## Table families

The Official landing page previews recent Daily dates and up to four recent eligible themed games. See all and search open full Official results with the existing keyset cursor. Preserve the full list when clearing filters. Keep Community separate until the unified directory is ready. Reuse sage, gold, coral and neutral from lineup badges for Daily dates. The outline means today, underline means selected, and progress and completion have text alternatives. Disabled dates have no difficulty fill. Preserve exact score and privacy checks across these routes.

Use rows for game browsing and keep native comparison tables for data. The Discover decision in #815 L01 supersedes the browsing table hold only. Review My Games and My Creations as separate consumers until migrated.

For a **table style** change, review every player row below and the lists that follow. For a **row action** change, follow the [shared controls](#shared-controls) instead. The middle column names the file containing each native table, once per definition. The same component can render in multiple modes.

| Surface and selector | Owner | Interaction and comparison |
| --- | --- | --- |
| Live and final box score · `.your-nine-stat-sheet` | `components/CompletedBoxScore.tsx` | Full-width Player / PTS / AVG / PCT. Tap a resolved row or use its player button. Practice shows only Player and PTS. Compare Daily, themed, original, Custom and restored games. |
| Creator lineup · `.ib-table` | `components/CreatorReport.tsx` | AB / Player / Avg score. Same expandable row, different cells. Each average includes zero scores, out of four, from eligible finishes. Owner sees names. No personal marker. |
| Creator leaderboard · `.ib-table` | `components/CreatorReport.tsx` | Static rank / player / points. Top three, then up to ten via separate button. Check ties, missing name, no eligible finishes and creator exclusion. |
| Account game · `.my-result-table` | `results/AccountGameResultsView.tsx` | Static AB / initials / outcome / points inside an expandable summary. Check direct and list entry. Only the full scorecard has interactive at-bat rows. |
| Browser game · `.my-result-table` | `results/ResultsView.tsx` | Check the equivalent local summary, older run scoring, confirmation status and precise replay links. |
| Era stats · `.account-era-table` | `results/AccountGameViews.tsx`, `results/results.css` | Signed My Stats. Career points per nine at-bats across all account games. Keep guessed counts and decade coverage. Bars share the 0–4 points per at-bat scale and have adjacent numbers. Leave rank unavailable below the sample threshold. Check no sample, ties, missing comparison and How stats work. |
| Reveal · `.player-reveal-stat-strip` | `components/PlayerRevealCard.tsx` | Daily, themed and Custom points-v4 use `canonicalRevealViewModel.ts` and `playerCardStats.ts` for Hall recognition and qualified season highlights. `careerSummary.ts` owns the eight tiles and extended columns. Verify pinned Season/Team (keep Team and each club code intact before and after horizontal scrolling, allowing wraps between clubs), Career totals with AB and SLG, 400 AB and 50 IP cutoffs, zero and missing stats, two-way lines, keyboard and touch. Legacy strips and hints keep separate columns. |
| Help · `.daily-how-to-scoring-table` | `components/DailyHowToDialog.tsx` | Read-only scoring rules. First visit vs manual help, dialog close and focus return. |
| Inning strip · `.inning-scoreboard` | `components/InningScoreboard.tsx` | Separate compact innings layout. Preserve alignment and scoring units for older rules. |
| Detailed scores · `.daily-nine-detail-table` | `components/DailyNineDetailedScoreboard.tsx` | Separate reveal and scroll controls for the older points layout. Preserve spoiler masking. |
| Admin roster | `admin/daily/DailyAdministrationView.tsx` | Private editorial table with warnings and replacement controls. Exclude from automatic player restyling. |
| Admin attempts | `admin/daily/attempts/DailyAttemptScoresView.tsx` | Private per-at-bat receipt columns. Preserve the wide inspection area. |
| Admin editions | `admin/daily/editions/page.tsx` | Private edition list. Check status and operator actions independently. |

## Related lists and styles

- `--ib-table-head` and `--ib-row-tint` remain for existing data layouts. Browse rows use separators and difficulty colors instead.
- Player box scores use `--clubhouse-deep`, a thin outline, 8px corners and row separators. A change to the library token misses them. Avoid recoloring global navigation for a table request. Expanded player and creator rows both use explicit slot stripes in `daily-score-distributions.css`, using the shared row tint. Check a stripe after expanding a row.
- `daily-score-distributions.css` positions one trailing chevron after PCT for players and Avg score for creators. The accessible button stays on the name. Verify long names, static rows, stable stripes and keyboard expansion on both.

| Related rows without a native table | Styling | Interaction to preserve |
| --- | --- | --- |
| Saved creations | `account/creator-account.css` | `.ib-head` and `.ib-line` resemble the report. Navigate to the report or use separate share actions. Drafts support recovery and discard. |
| In progress, completed and local finishes | `results/my-games.css`, `results/results.css`, `results/games-search.css` | Resume navigates. A completed summary expands in place. Compare the signed-in and device lists, search state, arrow position and small-screen name wrapping. |
| Official and Custom leaderboards | `daily-leaderboard.css`, `custom/custom-lineup.css` | Ranked lists, separate from the creator table. Check rank, points, display name actions and a collapsed heading. |
| Roster picker and hint rows | `admin/custom-nine/custom-nine-creator.css` | Editable slots. Compare public Create with the legacy editor when changing this stylesheet. |

## Shared controls

Read across to find the files that render each component directly. Follow each caller back up through the [journeys](#journeys). These relations are checked in the web tests. Multiple uses in one file count once.

| Component | Direct JSX callers |
| --- | --- |
| `AccountLineupGate` | `components/DailyModePage.tsx`, `archive/original/[puzzleDate]/[puzzleId]/page.tsx`, `custom/[puzzleId]/page.tsx` |
| `AtBatCard` | `components/DailyInningGame.tsx`, `custom/CustomLineupGame.tsx` |
| `PlayerRevealCard` | `components/AtBatCard.tsx`, `custom/CustomLineupTerminalPanel.tsx` |
| `GameCompleteView` | `components/DailyInningGame.tsx`, `components/CompetitiveDailyGame.tsx`, `components/AccountCompletedDailyGame.tsx` |
| `PitchResultList` | `components/DailyInningGame.tsx`, `components/GameCompleteView.tsx` |
| `CustomLineupScorecard` | `custom/CustomLineupGame.tsx`, `custom/CustomLineupCompletedResults.tsx` |
| `DailyNineYourNine` | `components/PitchResultList.tsx`, `custom/CustomLineupScorecard.tsx` |
| `CompletedBoxScore` | `components/DailyNineYourNine.tsx` |
| `ScoreBreakdownRow` | `components/CompletedBoxScore.tsx`, `components/CreatorReport.tsx` |
| `DailyNineAtBatDistribution` | `components/DailyNineAtBatComparison.tsx`, `components/CompletedBoxScore.tsx` |
| `ScoreBreakdownChart` | `components/DailyNineAtBatDistribution.tsx`, `components/ScoreBreakdownRow.tsx` |
| `ScoreDistribution` | `components/ScoreBreakdownChart.tsx` |
| `DailyNineCompletedComparison` | `components/GameCompleteView.tsx`, `custom/CustomLineupScorecard.tsx` |
| `FinalScoreHistogram` | `components/DailyNineYourNine.tsx`, `components/DailyNineScoreDistributionCharts.tsx` |
| `ResultsDisclosure` | `components/GameCompleteView.tsx`, `custom/CustomLineupCompletedResults.tsx`, `components/DailyNineScoreDistributionCharts.tsx` |
| `DailyShareCard` | `components/GameCompleteView.tsx`, `components/ResultShareSection.tsx` |
| `ResultShareSection` | `components/GameCompleteView.tsx`, `custom/CustomLineupCompletedResults.tsx` |
| `OfficialDateHeading` | `archive/original/[puzzleDate]/[puzzleId]/page.tsx`, `components/DailyModePage.tsx`, `daily/editions/[puzzleId]/page.tsx` |
| `DailyHowToDialog` | `archive/[dailyNumber]/page.tsx`, `archive/original/[puzzleDate]/[puzzleId]/page.tsx`, `components/DailyModePage.tsx`, `daily/editions/[puzzleId]/page.tsx` |
| `FeaturedLineupIdentity` | `archive/original/[puzzleDate]/[puzzleId]/page.tsx`, `components/DailyModePage.tsx`, `daily/editions/[puzzleId]/page.tsx` |
| `OriginalPrimaryReplayHistoryMarker` | `archive/original/[puzzleDate]/[puzzleId]/page.tsx`, `components/DailyModePage.tsx` |
| `DailyInningGame` | `archive/[dailyNumber]/page.tsx`, `archive/original/[puzzleDate]/[puzzleId]/page.tsx`, `components/CompetitiveDailyGame.tsx`, `components/DailyModePage.tsx`, `daily/editions/[puzzleId]/page.tsx` |
| `DailyGameplayHeader` | `components/AccountCompletedDailyGame.tsx`, `components/CompetitiveDailyGame.tsx`, `components/DailyInningGame.tsx`, `custom/CustomLineupGame.tsx` |
| `RefinedGameFooter` | `components/DailyGameplayFooter.tsx`, `custom/CustomLineupGame.tsx` |
| `CustomLineupLeaderboard` | `custom/CustomLineupCompletedResults.tsx`, `custom/CustomLineupGame.tsx` |
| `LastPlace` | `results/AccountGameResultsView.tsx`, `results/MyGames.tsx`, `results/ResultsView.tsx` |
| `BackToMyGames` | `results/AccountGameResultsView.tsx`, `results/ResultsView.tsx` |
| `AccountResultCard` | `components/AccountLineupGate.tsx`, `results/AccountGameResultsView.tsx` |
| `CustomNineCreatorView` | `admin/custom-lineup/page.tsx`, `admin/custom-nine/page.tsx`, `create/AccountCustomLineupBuilder.tsx`, `create/page.tsx` |
| `CommunityVisibility` | `components/CreatorReport.tsx`, `create/AccountCustomLineupBuilder.tsx` |
| `CreatorAttributionEditor` | `account/creations/MyCreationsClient.tsx`, `components/CreatorReport.tsx` |
| `DailyNineLeaderboard` | `components/AccountLineupGate.tsx`, `components/DailyNineLeaderboard.tsx`, `components/GameCompleteView.tsx` |
| `InningScoreboard` | `components/DailyInningGame.tsx`, `components/GameCompleteView.tsx` |
| `CountIndicator` | `components/AtBatCard.tsx`, `components/DailyNineYourNine.tsx`, `components/DailyScorebug.tsx` |
| `PrivatePlayerLookup` | `admin/daily/editions/players/page.tsx`, `admin/daily/editions/review/PrivatePlayerReplacement.tsx` |
| `ActiveLeaderboardDisclosure` | `components/DailyNineLeaderboard.tsx`, `custom/CustomLineupGame.tsx` |
| `DailyBannerHelp` | `components/AccountCompletedDailyGame.tsx`, `components/CompetitiveDailyGame.tsx`, `components/DailyInningGame.tsx` |
| `PlayerNavigation` | `layout.tsx` |
| `FeaturedLineupDropdown` | `components/PlayerNavigation.tsx` |
| `DiscoverStatus` | `archive/CommunityDiscover.tsx`, `archive/DiscoverSearchControls.tsx` |
| `ProgressNote` | `archive/AllLineups.tsx`, `archive/CommunityDiscover.tsx` |
| `CommunityLineupRow` | `archive/AllLineups.tsx`, `archive/CommunityDiscover.tsx` |
| `DiscoverHighlights` | `archive/page.tsx`, `components/PostgameHighlights.tsx` |
| `LineupReport` | `archive/CommunityDiscover.tsx`, `archive/DiscoverHighlights.tsx` |
| `LineupRow` | `archive/DiscoverHighlights.tsx`, `archive/AllLineups.tsx`, `archive/CommunityDiscover.tsx`, `archive/DiscoverScoreTable.tsx` |
| `SearchInput` | `components/AtBatCard.tsx` |
| `ResultsDropdown` | `components/AtBatCard.tsx` |
| `CustomLineupShareLink` | `admin/custom-nine/CustomNineCreatorView.tsx` |

## Shared style consumers

Definitions live in `styles.css`. The list tracks direct CSS references. Follow the selectors into markup, including CSS loaded on individual routes. A token change reaches a matching property only if the cascade allows it.

| Variable | Referencing sheets |
| --- | --- |
| `--ib-gutter` | `player-surfaces.css` |
| `--ib-title` | `archive/discover.css`, `daily-refined-gameplay.css`, `player-surfaces.css` |
| `--ib-section` | `player-surfaces.css` |
| `--ib-control-radius` | `account/creator-account.css`, `archive/discover.css`, `player-surfaces.css`, `results/games-search.css`, `results/my-games.css` |
| `--ib-table-head` | `account/creator-account.css`, `daily-responsive.css`, `results/results.css` |
| `--ib-row-tint` | `account/creator-account.css`, `daily-responsive.css`, `daily-score-distributions.css`, `results/results.css` |
| `--ib-band-padding` | `daily-refined-gameplay.css`, `player-surfaces.css` |
| `--surface-sage` | `account/creator-account.css`, `admin/custom-nine/custom-nine-creator.css`, `daily-refined-gameplay.css`, `player-surfaces.css`, `results/my-games.css`, `results/results.css` |

- **Widths and type.** The 960px page shell and navigation frame a 760px refined game, 480px account content and 640px creations area. Keep widths appropriate to the task. Compare title and section weights, baseline alignment, wrapping, gutters and padding. Inspect the last global sheet `player-surfaces.css` plus route CSS. Test Help, menu icons and disclosure position at 320px.
- **Tables and tiles.** Check native tables below the same visual family as list grids. Archive fallbacks use `.scorebook-list` in daily-responsive. My Games has its own list in my-games and detailed tables in results. A table header change need not change a ranked list, tile, game chart or editable roster. Inspect header color, outline contrast, radii, expanded and striped rows, tabular numbers, arrow location, chart labels and tap target. Compare overrides in daily-score-distributions and daily-refined-gameplay. Use a common variable for identical intent and keep row expansion and data with the existing owners.
- **Forms and actions.** The 46px search treatment in player-surfaces covers Discover, the creator library form and public Create fields. My Games uses its own 44px controls. Gameplay search and the inline lineup picker have different query contracts. Align labels, pending and retry feedback, clear versus reset, focus return and touch access. Keep sorting, debounce, submission and pagination with their current data owners. For decisions about confirmation, compare account discard, browser copy, unsaved conflict recovery, Give up and reporting.

## Visual and interaction standards

Use [the Daily blueprint](../product/daily-inning-blueprint.md#visual-system) and the ranked Daily mobile game as the baseline. Keep a shared primitive when behavior is the same and keep data, permission checks and mode-specific state in their existing owners.

- **Shell.** Forest `--clubhouse-deep` (#153b2d), large IB mark, Lineups / Discover / Create / My Account and a reserved 44px help slot. Keep available controls stable. Center the title on sage `--surface-sage` (#e8ece1), flush under navigation. Initials sit on paper `--paper` (#f7f5ee). Preserve the inherited `--refined-tile` gameplay override. Check route styles after the global imports in `layout.tsx`.
- **Type and spacing.** Georgia display type, system body. `--ib-title` scales 18–26px, `--ib-section` 17–20px, `--ib-band-padding` 12px, `--ib-gutter` 14–24px, `--ib-control-radius` 8px. Use tabular numbers. Keep one-off spacing local. Maintain the blueprint targets of 7:1 for muted text against paper and cards, 3:1 for meaningful outlines and boundaries.
- **Actions.** Forest primary, quieter secondary, gold Hint, destructive treatment for Give up. Target at least 44px for interactive controls and 16px for text input. Verify readable disabled and pending states, focus visibility, tab order, keyboard activation, cancel and focus return. Never rely on color alone.
- **Score review.** Keep the at-bat trigger during play and a single collapsed **Your results** row at completion. No routine save confirmation there. Keep pending, retry, private-score and conflict feedback separate. Show only authorized, resolved names when Reveal players is on. Keep upcoming identities hidden. Keep completion count in the accessible trigger. The active panel shows points, resolved rows and the current batter when applicable. Omit a second identifier, future range and whole-game average. Offer Reveal only when a resolved row has a name. Use Top 10 across dates, omit the Daily label for editions and wait for a successful read before showing entry counts.
- **Drill-down.** One expanded at-bat at a time. The row takes a tap, the button supports Enter and Space, and detail spans the table. Keep point buckets, frequency and sample size aligned. Gold and You mark the personal score without adding it to the sample. Preserve live loading, empty and unavailable feedback. Finished rows without usable data stay static. No fetch on row expansion.
- **Metrics.** Distinguish points from percent of the maximum and percentile among peers. My Stats normalizes average score to nine at-bats and indicates percentile coverage. A creator's average uses eligible finishes. Compare equal scores, zero, half points, no sample, short games and long games. Never substitute zero for unavailable data. Compare points with the unrounded average, leave ties and percentiles neutral, and show no competitive colors in practice. Player distributions label other results and creator reports count all eligible plays. Custom uses the final tiles without a second percentage of maximum.
- **Player lookup.** `usePlayerSearch.ts` drives both AtBatCard (Daily, themed, Custom and legacy guesses, 120ms, five suggestions) and CustomLineupSlotPicker (including admin, two characters, 80ms, ten suggestions, lineup context). Start pending, clear stale rows synchronously, show empty only on a successful zero response and allow manual retry after failure or ten seconds. Changing or clearing input cancels the old request. Keep selection, duplicate handling, hints and ordering in the callers. The shared player search endpoint prepares normalized names, aliases, duplicate counts and a compact set of characters for each player once per immutable roster per warm instance. Only skip a player when a required character cannot occur in any searchable field. The existing matcher still decides all results. Daily, themed, Custom and lineup editing reuse that data. For unique canonical IDs keep only the strongest ten matches. Repeated IDs and legacy name groups require full deduplication before limiting. Keep ranking options per request. The app must never log user input or keep a user search history. [Short public lookups](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8190686354) affect the shared picker across all of these journeys. Load just the matching prebuilt result for one or two ASCII letters after the existing delay. Retry returns to the live search route for the mounted picker. Keep the public API available for older and standalone search clients. Private editorial lookup, Discover and library text filters are separate.
- **Library rows.** Official and Community share LineupRow and lineupIdentity.ts. Generate initials from the title or show the primary day. For recommendations show rank or recent initials on a neutral badge. The compact read includes no difficulty data. Use discoverDifficulty, normalize Community to nine at-bats and keep text next to badge color (sage Easy, gold Medium, coral Hard, gray Unrated). Preserve original record identity and exact destinations. Official date navigation covers the collection. Other official orderings still apply to one page and announce that scope. Community applies its controls to the complete capped snapshot. Keep the report button independently focusable. Verify no overlap at 320px. Preserve the legacy scorebook fallback, dedicated statistical comparisons, draft recovery and menu behavior.
- **Search.** Official debounces navigation and supports Enter. Community filters one snapshot locally. My Games filters by lineup, creator or date with type and sort. Clear search restores focus and preserves filters. Reset all restores type and sort too. My Creations submits a title query on Enter or Search. Emptying it or using Clear search removes the query, preserving the tab. Check feedback, case, no matches, pagination and return behavior separately. Preserve bounded reads and private scope.
- **Create.** Use a short centered subtitle, then Choose players, Choose hints and Name your lineup. Keep 40px between groups and 13px below the save action (Save & share or Save & publish). Search inline in the first empty or replaced slot. Wrap career years, label the compact Players selector and keep four stacked sage rows with numbered native hint controls. No redundant progress count. Tap a player to replace. Use the ellipsis for the tray, Move to, arrow keys or thresholded drag. Preserve scrolling.
- **Save and share.** Distinguish guest copies, acknowledged account drafts, issued lineups and a public listing. Display pending, conflict and recovery honestly. Confirm destructive discards, including reload after a conflict. When a save is blocked by capacity, a failure or a conflict, manage drafts in a separate tab and keep the unsaved editor open. Retry the original save or the same copy attempt. Check the username, visibility and friend link on every entry path. A playable link can be forwarded. Keep unlisted metadata protections and private reports out of share output.

## Operator boundaries

Keep admin and authentication callbacks outside player navigation. Treat operator-only workflows as intentional variants and use isolated fixtures. Changes to the public creator can still affect admin via the shared picker and stylesheet.

| Area | Entry points and helpers | Check |
| --- | --- | --- |
| Daily operations | `admin/daily/page.tsx`, `admin/daily/DailyLifecycleControls.tsx`, `admin/daily/PrimaryPlayerEditor.tsx`, `admin/daily/ArchiveBetaIssuanceForm.tsx`, `admin/daily/attempts/page.tsx` | Current lineup identity, review, edit and inspection are distinct from play. |
| Secondary editing | `admin/daily/editions/players/page.tsx`, `admin/daily/editions/players/PrivatePlayerLookup.tsx`, `admin/daily/editions/review/page.tsx`, `admin/daily/editions/review/PrivatePlayerReplacement.tsx` | Private lookup and review. No player-facing roster access. |
| Moderation | `admin/daily/community/page.tsx` | Review reports and listing status separately from link playability. |
| Other builders | `admin/custom-lineup/page.tsx`, `admin/custom-nine/page.tsx`, `admin/daily-five/page.tsx`, `admin/daily-five/DailyFiveDraftWorkbench.tsx` | Check affected shared creator controls. Keep operator authority separate. |

## Review by state

1. Use the design decision assessment above. Identify the page, the surrounding controls and every sibling above. Trace current imports, route conditions and CSS overrides. Decide what propagates, what stays different and why.
2. Use synthetic fixtures. Compare the complete screen before and after, including adjacent rows, content below the fold and the return path. Cover narrow phone (320 and 390px) and desktop (1280px), long content, zoom, keyboard, focus, tap and scroll. Include mobile WebKit for focus or gesture changes.
3. Follow affected journeys across transitions, including zero results → first resolved → next active → last resolved → finished → reopened. Try masked, partial and full hints, loading, empty, offline, retry, lost acknowledgement, leave/return, account switch and applicable rollover. Test guest vs signed-in, owner vs visitor, competitive vs practice. Keep production data out of fixtures.
4. Run relevant component and interaction tests and the existing browser checks under `apps/web/scripts`. Start with `qa-default-off-browser.mjs` for gameplay, `qa-featured-navigation-browser.mjs` for menus, `qa-custom-creator-browser.mjs` for creation and `qa-custom-completion-display-browser.mjs` for Custom results. State what each run covered. Targeted captures complement behavioral assertions.
5. Update this map in the same change whenever a pattern, caller, state or exception changes. Put evidence, unresolved drift and next action in [#815](https://github.com/kastnerjon/initial-baseball/issues/815). Use Outstanding, Awaiting product decision, Approved, In development, Implemented and tested, Released and verified, Intentional difference or Deferred. Record evidence, reason, remaining checks and next action. Reconcile all IDs in an independent final audit. State which routes and devices were actually exercised in the PR.

### Keeping the map current

`webVisualSystem.test.js` checks non-test TSX, JSX and CSS paths in the tables above, one row per native table in **Table families**, and the direct JSX uses named in **Shared controls**. Use backticked app-relative paths. List every capitalized JSX tag rendered in two or more files and key single-caller controls. List direct CSS var() users of --ib-* and --surface-sage. Review new aliases, literal colors, CSS specificity and unrelated tags with the same name manually. Run `pnpm --filter @initial-baseball/web test app/webVisualSystem.test.js`. File coverage does not establish that a feature is enabled. Aliased or dynamic rendering, visual changes, surrounding text and interactions still need the review above.
