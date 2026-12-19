# Daily Inning end-to-end blueprint

## December 8, 2026 — owner-approved schedule-time preservation

For dates on or after the configured cutoff while prepared mode is active, every prospective original primary Daily is a single puzzle throughout its lifetime. Dates before the cutoff retain legacy behavior and are not frozen by scheduling. Scheduling or an approved future edit for a covered date atomically stores the complete ordered roster, exact initials and clues, puzzle identity and ruleset. The final prepared revision is editable until Pacific midnight; from then onward immutable. Today's game and Discover replay read that same content and use the same score population, without any midnight publication/preservation job or dependence on a visit. A missing approved prepared puzzle fails closed; the operator maintains a scheduled horizon. Later baseball-data updates do not silently change approved clues. Earlier unverified originals are not reconstructed; existing beta copies, results and direct links remain unchanged. Named editions retain their own issuance and competition gates. This supersedes the scheduler-based December 6 mechanism, not the product roadmap or production approval gates. [Decision](https://github.com/kastnerjon/initial-baseball/issues/657#issuecomment-7538369886).

Status: Living product source of truth  
Last updated: 2026-12-06

## December 16 — curated featured lineups

Owner-approved December 18 refinement supersedes the separate strip: one green main navigation row with IB home, **Lineups** native disclosure (today's curated selection), **Discover**, and **My Account** (existing results destination, no new authentication). The dropdown overlays rather than shifting gameplay; shows complete titles, dates, Practice and exact admitted selection, vertical scrolling, keyboard/touch access and Escape/outside dismissal. Only existing availability gates govern other destinations. Daily Nine permanently links to today's primary at `/`. Optional ordered featured tiles use canonical links to released named official editions or verified historical original primaries; show honest Practice labels. Selected indication uses admitted exact game identity, not URL alone. The metadata-only `/api/featured-lineups` reader is independently bounded and cancellable; loading or failure never blocks gameplay. No answer, score, result or player history data in the projection. The read-only slice defaults OFF until the separate private singleton/CAS editor, one-time initialization, isolated hosted acceptance and production activation are approved. No automatic rotation of extras; no public or private Custom exposure. Preserve #657 genuine ranked acceptance. [Revised #783 specification](https://github.com/kastnerjon/initial-baseball/issues/783).

## December 16 — first-visit Daily Nine instructions

Open the existing Daily Nine How to play dialog automatically on the first browser visit for that tutorial/ruleset family. Points-v4 primary, named and historical replay share one versioned browser-local marker, independent of puzzle identity or date. Manual access remains available; no new account, server write, progress or scoring contract. If browser storage is unavailable, suppress repeated automatic display within the same document after a successful display; persistence across document reloads is best effort. Preserve legacy Classic behavior. [Featured lineup product contract #783](https://github.com/kastnerjon/initial-baseball/issues/783).

## December 16 — compact ranked Discover table

Owner-approved presentation: date, lineup, completed plays, average score, difficulty, personal result and percentile; compact centered single-line rows in the existing cream/forest palette. Completed plays and average use the exact points-v4 edition cohort (including all completed results, not just named leaderboard entries); a single completion is sufficient. No scores or unavailable aggregates show N/A for the average/difficulty. Hard is below 12, Medium is 12 to below 25, Easy is 25 or higher. Personal score and Resume are exact browser-history/save hints, not gameplay or score authority; percentile reuses the existing peer comparison and is unavailable without verified comparison data. Hide practice-only editions from the enabled ranked Discover list, preserving their publications, history and direct URLs. Date sort and search remain global, while other clickable headers sort the current page with explicit scope when pagination applies; global non-date sorting is a follow-up if needed. On narrow screens, scroll the table within its own region rather than shrinking the text further. No gameplay, issuance, score or permission change.

## December 6 — one official Discover library

Owner decision: the root/IB opens today's main lineup immediately. Discover → Official includes current and past official lineups; a date passing never creates a new game type. The original exact content and leaderboard follow each issued occurrence for life. Retire the separate Archive beta browsing experience in enabled Discover; preserve existing beta identities, direct URLs and saved history as compatibility, and keep the gated-off rollback path. Never relabel beta copies or admit a legacy primary without proof of original clues and identity. Unverified older lineups are not playable; retain original scores. Future primary issuance must use the immutable sealing workflow before release. Historical recovery must establish contemporaneous provenance; later snapshots alone are insufficient (see #589). Keep exact edition/ruleset populations and admission gates unchanged.

The approved future Discover filters are Official, Public Custom, Shared with me; search names and date, sort Official newest/oldest and public Custom by popularity. Do not expose private games or unavailable Custom creation/public publishing. Featured navigation and Discover own lineup selection; gameplay headings display the exact lineup title and its date. Custom defaults private with explicit public publication. Leagues are a future competition overlay on immutable lineup results, not a distinct gameplay engine. No change to the release order or production safeguards.

## December 5 — approved unified lineup experience

The owner approved a game-first, single-screen design direction after reviewing the live Daily Nine UI ([decision and conceptual layouts](https://github.com/kastnerjon/initial-baseball/issues/478#issuecomment-7443648191)). This supersedes earlier exploratory presentation and separate community-gallery navigation proposals where they conflict. **One game, many lineups:** a lineup is a content unit. Primary and additional official editions, prior official editions and private or published Custom Lineups share one gameplay and result experience wherever their rules match. Different origins, immutable identities, length, strike rules, visibility, eligibility and cohort boundaries remain explicit. Classic/H2H rules are not changed.

**Single-screen normal play; scroll for exploration.** Prioritize lineup context, progress, score/strikes, initials, four locally available hints as revealed, name input, submit/hint/give-up actions and status/feedback. Keep the resolved player's identity, outcome, concise career summary, backed score/average/percentile and Next At Bat visible or readily accessible without routine vertical scrolling. Move full season/career tables, distributions, Your Nine and per-lineup leaderboard into accessible expandable sections or panels. Preserve complete functionality, not a reduced game. Keep cream, forest green, restrained serif typography, existing contrast requirements, 44px controls and 16px inputs; do not clip content or lock viewport height. Natural scrolling is allowed with virtual keyboard, zoom/larger text, long hints, smaller displays and expanded content. Do not obscure focus or suggestions; panels preserve gameplay state and restore focus.

**Navigation direction (working labels, not pixel-final):**
- Today: primary Daily prominently plus each published named edition for the current Pacific date, with independent play/resume/completed states.
- Discover: one public playable-lineup library. Official/Archive and Community filters, safe title/date search and already approved ranking/facet policies; distinguish official source and exact edition. Archive remains a first-class date filter; retain its existing routes, old links, original identities and score populations. Preserve legacy beta links without misrepresenting copies as original play. Private/unlisted Custom Lineups must never appear here; no public Custom publishing or ranking until its own authorization, privacy, moderation and abuse gates pass.
- Create: guest unsaved drafts, verified account to issue/save/share/manage, independent guest friend play as already approved.
- My Account (formerly My Baseball): My Results, personal statistics and owned creations; eventual social capabilities remain deferred. Preserve existing history routes and exact-scorecard reopen behavior.

**Acceptance for the eventual coherent presentation slice:** compare normal initial, all-hints, autocomplete, incorrect/strikeout, resolved/advance, complete, refresh/resume and optional expanded-detail states for primary, named, exact archived and variable-length Custom lineups. Target no mandatory vertical scrolling during routine guessing or advancement on representative usable CSS viewports (e.g. 390×700 mobile and 1280×720 desktop); exercise 360×640 and 320px width as compact stress cases, landscape/tablet, real Safari/Chrome with keyboard open, long hints/names, text enlargement and 200% zoom. Never trade reachable controls or accessible text for fitting the screen. Verify focus order, escape/dismiss and return focus, readable stats, spoiler boundaries, per-lineup score isolation, comparison empty states and permanent URLs. No UI-only score/eligibility rules. The exact pixel layout and labels remain design decisions.

**Sequence:** finish Multiple Dailies including verified original-primary Archive, #657 integrity, hosted QA and separate production approval; then private Custom release with gameplay parity. At a safe integration boundary, undertake one shared gameplay/navigation UX slice rather than Daily/Archive/Custom forks. Official Archive can continue as the initial library surface before community publication is approved; unify presentation later without delaying the current release. Do not open a competing implementation stream or infer authorization to activate a feature.

## December 6, 2026 — owner-approved product decisions and sequential release roadmap

This is the durable decision record from the December 6 product discussion. It supersedes conflicting earlier proposals (Today navigation, separate Archive/beta browsing, numbered Daily display, 1–10 Custom slots, fixed hint configuration, post-game recommendations, and legacy difficulty tiers as the future generator model). These are approved product requirements, not assertions of implementation or production activation. No historical data deletion, score migration, new production schema, or flag activation is authorized by this record.

**Latest owner decision (December 6):** Begin Discover with today's main and build forward. Retrospective replay of pre-December 6 original Dailies is indefinitely deferred, not a Phase 1 release gate. Keep past scores, exact identities and old direct links intact; no historical deletion, relabeling or fabricated receipts. Today's main is available today; the first guaranteed permanent original replay is the first correctly sealed future primary because the existing seal boundary is future-only. [Decision #589](https://github.com/kastnerjon/initial-baseball/issues/589#issuecomment-7462637294).

### Release sequence (strictly sequential)
1. Finish existing gameplay and Official Dailies: polish the shared playing experience, unified Discover and title-first date labels, complete first real named edition and prospective original-primary sealing/replay, verify results, comparisons, identity, saved progress and sharing on hosted/mobile. Preserve original scores and links; never substitute beta copies for originals or invent historical clue provenance. Retrospective historical recovery is deferred; preserve existing history. Resolve genuine release blockers before Custom.
2. Launch manual private Custom Lineups with the same gameplay experience. Account-gated issuance, guest play, 3–9 selectable players, selectable uniform hint categories, immutable publication, raw score plus percentage, exact-puzzle results and creator exclusion. Complete source, independent review, isolated hosted QA, physical/mobile acceptance and separate production approval. Public discovery remains a separately gated extension of Custom, not a prerequisite for the first private launch.
3. Enrich existing canonical baseball-data pipeline (not a parallel dataset). Import approved Lahman AllstarFull, AwardsPlayers and AwardsSharePlayers tables, season-first with career summaries, provenance, canonical ID joins and coverage checks. Investigate a licensed WAR source separately. Add objective filters and administrator-expandable, source-backed hint categories. Distinguish missing from zero; handle multiple All-Star games in one season and historical award voting coverage. Preserve issued content. No new data provider necessary for the three Lahman files. Retire/redesign legacy core/extended/none as difficulty classification; retain data-quality eligibility and existing live selection behavior until replacement is tested. Do not fabricate a global difficulty rating.
4. Build criteria-based generator using validated deterministic database filtering/selection. Manual selection and generate-and-edit show answers; blind generation must not expose them to creator. Support team/league and overlapping season/era filters, objective achievement/stat thresholds, positions, length and hint choices; ensure same-season team/era matching, candidate availability and no duplicate players. User can generate a theme (e.g. 1980s Mets, NL 1990s–2000s) and text a challenge to a friend; blind creator may compete only if answers were never exposed. Immutable issuance, no answer leakage, and same gameplay/result model. Natural-language-to-criteria via an optional low/no-cost model is exploratory, not a dependency or guaranteed free service. Programmatic foundation first; empirical difficulty calibration may follow sufficient data and must account for available hints and selection bias. Exact ranking/difficulty algorithm TBD.
5. Only after the preceding experiences are stable and accepted, build private leagues/tournaments. No parallel league implementation. See approved rules below.

### Shared gameplay and navigation
- Home immediately opens today's main official lineup, displayed as **Daily Nine** in gameplay and the Lineups dropdown (the canonical catalog title and identity remain unchanged); IB logo returns home. No Today navigation. The centered gameplay heading shows the display title and its own full Pacific puzzle date (e.g. 12/18/2026) in the same serif treatment, wrapping naturally when necessary; no date dropdown. Named titles remain complete and practice remains explicit. Featured navigation and Discover own lineup selection, with the current main as default. Existing dated links, exact immutable puzzle IDs, URLs and result cohorts remain unchanged.
- Eventual nav: IB, Discover, Create, Leagues, My Baseball. Expose Create/Leagues only when released. No distinct Archive product or beta library in normal navigation. Discover Official contains original present and past official lineups, not duplicate beta editions. Preserve legacy deep links/data and do not conflate score populations.
- Discover eventual tabs: Official, Public Custom, Shared with me. Official supports date sorting newest/oldest and title/date search; the December 6 mobile polish uses a single search field with debounced global server navigation, compact sort and M/D date labels (short numeric dates use the current Pacific year; explicit YYYY-MM-DD or M/D/YYYY selects another year). Keep existing query links, exact cursor and release gates; compact Play/Resume/Results reflect only exact browser-local evidence, with a Play action when state is unknown; practice remains labeled. Do not infer a current primary identity from a date or a server-owned score from browser state.  Public Custom supports title/creator search, most popular/newest, play counts and play/resume/completed status. Private unlisted puzzles never appear in public discovery. Shared with me is a future account-scoped surface for link-shared puzzles; exact saving/receipt mechanism TBD. Do not imply link possession grants account ownership. No ratings/reviews initially; popularity formula TBD (completions and/or resolved at-bat engagement relative to opportunities).
- Compact green/cream game, large serif initials, consistent action heights, two-step Give Up, accessible controls and expandable details. Remove the yellow legacy footer/utility clutter (Archive, My Results, daily tagline, schedule note, reset); no public reset of recorded results. Keep game card, Your Nine and leaderboard. Avoid mandatory scrolling in ordinary play without sacrificing accessibility or information. Completion stays on original scorecard and leaderboard; no recommended-next-lineup block for now.
- One first completed result per player per exact lineup/ruleset. Reopening displays original scorecard with current backed comparisons/leaderboard, not replay. Reuse existing results across eligible leagues; do not duplicate or merge score populations. Full gameplay parity means same shared engine, instant hints, actions, save/resume, reveals, comparison, scorecard and spoiler-safe sharing, with explicitly approved configurable length and hint set.

### Accounts, My Baseball and sharing
- Anonymous ordinary play (Official and issued Custom). Accounts required for cross-device sync, issuing/saving/sharing/managing a created lineup, and league membership. Guests can build unsaved drafts. No forced sign-in for ordinary gameplay. Preserve first-attempt results and reconcile account/device identity without double submissions; exact account-linking implementation remains subject to review.
- No standalone friends system, friend requests, in-app messaging or social feeds. Text/WhatsApp/etc. links are the sharing mechanism.
- My Baseball: History across sources with filters; Stats segmented by Official and Custom (Official default; do not combine fundamentally unequal custom difficulty into one performance benchmark); My Lineups for owned creations. Individual lineup percentiles remain tied to the actual comparison cohort. Raw points and percentage of issued maximum for variable lengths.

### Manual Custom
- Creator chooses title, ordered 3–9 distinct canonical players, and a uniform set of supported hint categories across the lineup. Admins expand the supported categories by enriching canonical source facts; no per-player hint configuration. Use existing name search/identity resolution. Validate selected categories and required facts before issuance. Preserve selected hint configuration and actual clue values as part of immutable publication.
- Drafts editable, published roster/hints immutable; duplicate to make a new version with separate ID/results. Default private/unlisted, anyone with link may play (not confidential or explicit per-person ACL). Public listing is explicit opt-in later, subject to separate release gates; display creator username on issued Custom. Creator knows manual/generated-and-edited answers and must not contribute to the competitive population. Blind creator eligibility follows independently verified answer boundaries. Exact allowed hint counts/scoring for configurations differing from current four hints require a reviewed rules contract, not an improvised client rule.

### Leagues (deferred)
- Permanent private invite-only groups, recurring weekly competitions and optional custom-date one-off tournaments. Prior standings preserved; public leagues possible later.
- All members face the same designated challenge(s). Commissioner settings: automatic today's main Official by default, manually scheduled official/custom lineups, or rotating member creators; cumulative raw game points or daily placement-based (rotisserie-style) points; daily deadlines or catch-up until competition ends.
- Existing first-attempt result automatically counts if it belongs to designated exact lineup and falls within competition window, including result completed before joining if otherwise eligible. One result may count in multiple eligible competitions. No repeated games or separate game engine. Tie allocation, missing-game treatment, mixed lengths/maxima in cumulative contests, membership change, creator-known-answer eligibility, deadlines/timezone and schedule locking are implementation decisions to resolve before league launch. No invented scoring behavior.
- Scope is private friend/family competition, not a social network.

### Open implementation decisions (do not reopen settled product choices)
Popularity metric, empirical difficulty calibration, exact optional natural-language provider/cost, source-approved WAR, exact hint-count/score contract for configurable hints, account-linking and Shared-with-me capture, and the detailed league edge cases above. Do not build these ahead of their release phase. Product decisions are not permission to bypass final-head independent reviews, CI/Preview, security/provenance gates or production approvals.

## November 12 — approved one-game parity decision

Primary Daily Nine, additional official Daily editions and playable Custom Lineups share the same player experience wherever their actual rules match. Different puzzles, issuance permissions and competitive eligibility must not create different hint latency, controls, guess flow, save/refresh, reveal, scorecard or share behavior.

**Instant hints are a product requirement.** The server supplies all four hints for only the active batter, with signed reveal-depth checkpoints, at bootstrap, verified resume and next-at-bat resolution. Tapping Hint reveals its local authorized value with no new network request. The owner accepts that a technically inclined casual player can inspect the active batter's clue values. Canonical answers, future-batter hints, secrets, identity boundaries and edition-bound competitive scoring integrity are not waived. Maintain #657 as a hard scoring release gate; #656 is separate.

PR #588 now stages the production four-hint current-batter bundle and local signed-checkpoint behavior for secondary practice, replacing the slower per-hint request path. This is source implementation, not a released feature. The HTTP route fixture now validates a nine-pitch answer-free response against the strict browser contract. Before merge, add mounted no-per-hint-request coverage, verify exact-edition isolation and answer boundaries, obtain final-head independent review, and complete hosted full-game and physical iPhone/Android acceptance. Keep production flags and secondary competitive scoring disabled. Do not introduce a different Custom gameplay transport when its rules match the existing game without a separate approved tradeoff. No new production activation is approved here.

## November 5 approved official editions (pending implementation)

Every Pacific game date can have one or more independently curated official Daily Nines. The editor controls names, order, rosters and primary selection. Default to Puzzle 1, Puzzle 2, etc. One archive lists Date – Puzzle title. All editions share Daily gameplay and completion; each has independent progress, scores and links. Visitors may play every edition without signing in. [Delivery plan](../../tasks/plans/multiple-official-dailies.md).

**Current Custom creation and play access contract — October 26, 2026 (supersedes earlier no-account creation text):** A visitor may select, name, reorder and locally preview an **unsaved draft** without signing in. **Saving/issuing and sharing a new Custom Lineup requires a verified account** (Google, Apple or email one-time code), at which point the immutable private/unlisted challenge is owned by a stable account ID. The pre-authentication draft must survive a legitimate authentication redirect without becoming an issued playable challenge. Guest recipients may **play issued Custom challenges without an account at initial launch**. Official editor-published Daily Nine remains free to play permanently. A later, independently approved per-game guest-play policy may gate other modes without changing scoring, puzzle records or private ownership. Publishing, unpublishing and creator metrics require authenticated owner authorization; old anonymous challenges remain valid and may be claimed only with the separate original owner capability. Production Custom flags stay OFF until authenticated creation, hosted QA, mobile and enabled-feature rollback pass. The current anonymous creator API is a default-off staging artifact **not eligible for production activation unchanged**. See #477, #441 and #478.

**Custom creator UX (October 20, agreed; implementation staged, public flags OFF):**
The ordinary-user Custom v2 creator starts with **nine vertically numbered empty slots**,
and a selector can set the exact length to any **1–10**. Each spot uses the existing
canonical player name-search API and shows display name, MLB first/last playing years,
and career teams to disambiguate identities. A selected player can be replaced directly.
Creators can **Swap** a chosen spot then tap another spot to exchange their complete
canonical selections, rather than drag and drop. No duplicate canonical identities;
only a completely filled active lineup can be issued. Shortening the length discards
trailing slot selections. Each new public challenge requires a name and has a separate
one-time private owner capability. The public `/create` page and legacy no-sign-in issuer are
staged behind default-off server flags; the issuer requires replacement or authenticated enforcement before production launch. Hosted creator QA, WAF verification,
physical-device acceptance and rollback remain release gates. Scope:
tasks/plans/custom-lineup-slot-creator.md.

## Shared Custom gameplay and completion product milestone (October 26 owner direction)

Saving/issuing/sharing requires a verified account; guest drafts and guest **playing** issued Custom Lineups remain supported. Private/unlisted and eventual publicly discoverable puzzles use the **same core game and completion view**; visibility controls discovery and attribution/contextual actions, not scoring rules or puzzle identity. Review the journey in four contexts: anonymous friend, authenticated nonowner, creator preview (noncompetitive), and future Discover entrant. Completion should display a factual score out of issued maximum, player-by-player recap, comparison only when a backed cohort exists, and next actions such as share, play another, or creator management where authorized. Creator analytics is a separate owner view; creator previews never increase competitive completion counts. Treat an unlisted URL as bearer-like discoverability, not confidentiality. The December 5 unified single-screen direction is approved; exact wireframes and responsive mobile acceptance for the eventual shared UX milestone still require review. Creator identity exclusion is a release correctness gate; leagues, team rounds and asynchronous H2H are not in current implementation scope.

## Product decision

Initial Baseball currently exposes **Daily Nine** as the normal/default browser game. **Classic Inning** remains a distinct implemented beta game over the same daily baseball puzzle, but it is hidden by default through a server-only web availability setting. This is a reversible presentation/route decision, not deletion: Classic rules, saves, results, comparison infrastructure, and data remain intact. Shared lineup content is a current product choice, not a permanent identity constraint.

Current Daily numbering is beta and is not the permanent historical sequence. At a later explicit launch decision, permanent numbering restarts at **Daily #1** and prior beta history is not imported into the public archive. Detailed settled direction: `docs/product/beta-launch-results-archive.md`.

The approved **Custom Lineups** phase follows the existing Daily game: a visitor drafts and previews an ordered 1–10-player lineup anonymously, **signs in before issuance**, then saves an immutable, privately shareable challenge owned by their account. A friend opens that share link and plays **without signing in** under the initial play-access policy. Signed server-authoritative gameplay, exact-length scoring and creator-preview exclusion remain required. The staged public `/create` page and existing anonymous POST implementation remain default-OFF and require authenticated-issuance changes, provider security, hosted QA, physical-mobile and rollback gates before activation. Creator previews do not contribute competitively. **Specific Lineup** remains paused and head-to-head remains future Classic-engine work.

**Approved Custom Nine future hint customization (not yet implemented):** A creator may optionally choose one ordered four-hint sequence shared by all nine batters, with existing defaults preserved. The candidate catalog includes independent **batting side** and **throwing arm** clues (not an inferred combined handedness hint), and configurable career or explicit-season statistics with separate hitter/pitcher field choices. Only backed, sufficiently covered facts may be issued: missing stats and ambiguous two-way player stats must produce a private creator validation error rather than an invented or silent fallback. Preview all 36 actual clues before issuing a challenge. Once issued, ordered labels and all clues must be immutable and backward-compatible with legacy Custom puzzles; points-v4 scoring and Daily/Archive clues stay unchanged. Neither this direction nor the roadmap authorizes public creation or competitive result activation. Implementation gates: `tasks/plans/custom-nine-configurable-hints.md`. Native and other themed modes remain deferred.

**Historical October 17 direction (superseded by October 26 on account requirements; still supersedes fixed-five):** Prioritize usable, unlisted **Custom Lineups**: ordinary users choose and order 1–10 real players, issue an immutable named challenge, retain a separate private owner capability, and share a friend-play link for the existing signed hints/scoring/reveal flow. The public creator UI and issuer are staged behind default-off flags. Hosted creator/friend acceptance, route-scoped abuse protection, physical-device acceptance and rollback remain release blockers. Private-link sharing is the launch target; public Discover, publishing and leaderboards are separate future features.

The future daily product is **Daily Lineup**, with an administrator-selected supported length stored in each immutable issued puzzle contract. It is not a separate Daily Five or Daily Nine product. Reuse portable variable-length rules while preserving every historical nine-player puzzle, Archive result, attempt, scoring record and Classic behavior. Do not change a global nine-player constant or infer historical length from a new default. Existing five-only draft code and contract-2 calendar staging are not an approved variable-length implementation; keep `DAILY_FIVE_DRAFT_WRITES_ENABLED` OFF pending reassessment. See `tasks/plans/custom-first-variable-daily-direction.md`. Current public gameplay remains unchanged until its own verified migration.

The admin-only v2 creator presents a copyable same-origin link and creator preview only when the server gameplay gate is enabled. The default OFF state retains ID-only staging. This is a sharing UI seam, not ordinary-user creation or public activation.

### Community Lineups — approved future publishing and discovery (October 13, not live)

Creators will be able to intentionally publish eligible Custom Lineups (1–10 players) into the community filter of the unified public **Discover** library (December 5 refinement) while retaining private-link-only sharing when unpublished. Discovery will show **This Week**, **All Time** and **New Today**; ranking is based on eligible noncreator accepted completed attempts, not raw page views, and new listings sort by publication time. Every public lineup gets a spoiler-safe detail/play page and exact-challenge results, distribution and optional privacy-reviewed leaderboard. Ranking/card data must not disclose selected player identities or unrevealed clues; zero-result lineups show honest empty states. The default-off public creator and unlisted share flow are staged; creation flags remain OFF until separate launch gates pass. Public publishing, creator ownership management, moderation, discovery, rate limits and competitive flags require later rollout decisions. The complete sequenced product contract is `tasks/plans/community-custom-lineups.md`, which supersedes prior assumptions that Custom Lineup will remain admin-only or cannot have user-supplied titles. No public Custom gallery, publishing flow or leaderboard is shipped.

## Core promise

A player should understand the game quickly, complete a session in a few minutes, learn from canonical reveals, compare the result, and share spoiler-safe output. Baseball knowledge should matter more than luck. The game should feel immediate, accurate, clean, and recognizably baseball.

### Recognizability

Standard Daily should not create difficulty through arbitrary obscurity. Except for a possible final deep-challenge slot, a reveal should normally prompt: **“I could have gotten that.”** Challenge should come from recall, initials, hint timing, and uncertainty.

Detailed content direction: `docs/product/lineup-content-system.md`.

## Implemented gameplay loop

1. Everyone receives the same nine-player puzzle for the Pacific Daily date.
2. Each at-bat starts with initials.
   The owner-approved December 19 active points-v4 presentation groups cumulative points and current strikes in the existing status bar above the clue; no separate hint count. Smaller centered initials sit above four permanent boxed hint categories inside the existing clue panel. Generic masked placeholders contain no actual hidden values; each existing Reveal hint action replaces only the corresponding earned placeholder. Reserve space for ordinary team histories and stat tiles at every reveal depth; unusually long values and zoom may expand naturally rather than clip. All four placeholders return on advancement. Guess the player is the accessible input label and placeholder; the existing Submit action is inline to its right. Reveal hint and Give up are adjacent, lower-emphasis text actions with existing limits, disabled/pending states and two-step confirmation. The sole numbered progress row is the collapsed scorecard control below the actions, with a chevron; no separate visible Your Nine title or large spacer. Expanding reveals all existing authorized scorecard data below the row. Earned Stats hints use compact wrapping label/value tiles derived only from the frozen authorized clue text, with verbatim fallback for nonstandard or unavailable values. The active Leaderboard uses a matching collapsed disclosure row with centered label and right chevron; completed Leaderboard and its eligibility remain unchanged. Ordinary active and completed gameplay have no local reset control; retain saved-game failure recovery. How to play remains available at the bottom, including first-visit behavior. Consistent vertical spacing is distributed around the title, status, clue and input, not between actions and scorecard. No fixed viewport height or clipping; retain natural scroll under keyboard, zoom and long clues. Resolved/complete views retain the player, next action, all scoring/peer stats and share functionality. Legacy rulesets retain their gameplay semantics.
3. All four hints for the active batter are already authorized and local before the at-bat appears.
4. Pressing Hint reveals the next local value immediately and adopts its signed reveal-depth checkpoint; it does not call the network.
5. Under the current `points-v4` Daily Nine policy, a correct guess scores 4 points on initials, then 3, 2, 1, or 0.5 after hints 1–4; wrong guesses one and two do not deduct.
6. Three wrong guesses—or Give Up—produces K and 0 points.
   Give Up requires a brief inline confirmation before it can end the current at-bat in Daily Nine, Classic Inning, or Custom Lineups. The first tap reveals “Are you sure?” and converts the original button to Cancel; a separate “Yes, give up” button submits the original terminal action. Cancel or Escape resumes play without a server request. This adds no blocking modal and does not change strike counts, scoring, or server authorization.
7. The resolved at-bat shows the canonical player reveal before its score comparison (including a compact single-season highs summary when those already-validated career data fields are available; never a pre-resolution hint): for points-v4, the three-tile YOUR SCORE / AVG / Percentile strip and then a default-collapsed, keyboard-accessible “How everyone scored on this at-bat” disclosure for the existing peer histogram when available; the score tiles stay visible while the chart is collapsed. Percentile means the percentage of other results scoring at or below yours, including ties; the rank is displayed as an ordinal (such as 91st, 92nd, or 100th); with no comparison results, it is withheld rather than shown as zero. The outcome remains accessible to screen readers; older rulesets retain their native outcome/points callouts.
8. Resolution reveals the canonical current player and supplies the next batter’s authorized hint bundle.
9. `points-v4` continues through all nine scheduled at-bats.
10. Completion produces a score out of 36, in 0.5-point steps, and spoiler-safe initials/outcome sharing. Current points-v4 Your Nine rows and the final-score comparison show inclusive ordinal percentile (for example, 100th Percentile) from their respective peer populations; shared result text uses the full word Percentile rather than PCTL or BEAT. Ties count as at-or-below, including perfect-score ties; percentile remains unavailable for zero peers, missing histograms or unfinished totals. Historical points-v3 retains strict-lower BEAT. AVG and above/below-AVG coloring remain independent of percentile.

Player-facing Daily Nine explanation: “Correct on initials is worth 4 points. Hints 1–4 are worth 3, 2, 1, then 0.5. Wrong guesses one and two do not reduce your score. A third wrong guess—or Give Up—scores 0. Play all 9 at-bats for up to 36 points.”

Compatible `points-v1` sessions retain `5/4/3/2/1/0` and a 45-point maximum. Compatible pre-ruleset sessions remain `legacy-inning-v1` and retain their prior three-out behavior.

## Alternate beta game: Classic Inning

Daily Nine remains the default points-v4 game at `/`. Classic Inning uses `classic-inning-v1`: the same ordered daily nine, runner advancement and run scoring, ending at three outs or nine at-bats. Its implementation is retained, but normal web availability defaults OFF. While `CLASSIC_INNING_ENABLED` is absent or not exactly `true`, no Daily/Classic mode navigation is rendered and `/classic` redirects to `/` before Classic bootstrap composition. Setting it to `true` restores the existing route and navigation without changing Classic code or stored data. Classic browser saves/reset remain isolated from the existing default Daily storage key, and its results/shares remain game/ruleset-specific.

Daily Nine and Classic remain independently modeled games, not two score views of one completion. Their result/comparison populations never mix. Hiding Classic does not delete or reinterpret prior Classic saves, results, comparison infrastructure, or rules. The owner may later re-enable Classic, remove it separately, or separate the lineups; current infrastructure preserves those seams without building a generic mode framework.


The shared points-v4 six-outcome score distribution presents both the percentage and actual number of peer answers above each bar; its legend explains "% of answers / # answers". The player's scored bucket remains dark, outlined and marked YOU even if no other peer achieved that bucket. Omit the visible "ties aren't counted as beaten" copy in the expanded chart, terminal at-bat fallback and final-score peer note, without changing the strict-lower BEAT calculation. This is a display-only refinement shared by terminal comparison and expanded Your Nine rows.

For current points-v4 gameplay, the owner-approved "Your Nine" performance board supersedes both scoreboards visually: the top horizontal inning scoreboard is not rendered, and the bottom five-column Scoreboard is replaced with a single compact list under gameplay (and on the final results screen). It emphasizes completed outcomes and awarded points, shows at-bat AVG and strict-lower BEAT % plus a 0–4-point visual bar, includes running total, progress and the pregame authoritative completed-game average, and adds a default-OFF "Reveal players" switch for authorized resolved names beside initials. A current-at-bat marker is shown without future names; unrevealed/unplayed names never enter markup. Old scoreboards, CSS, and their presentation code are retained behind one reversible points-v4-only presentation switch; Classic and historical points-v3 stay unchanged. Copied shares are unaffected. Each completed Your Nine row can be expanded by keyboard/tap to show the already-implemented six-category exact-slot peer score distribution inline, with only one row expanded at a time. The completed-row chart reuses the same source histogram and strict-lower semantics as the terminal at-bat display, makes no new API calls, and shows a loading/empty/unavailable message rather than inferring distributions when peer data cannot supply one. Current and upcoming at-bats remain non-interactive. During active play the connected 1–9 progress row itself is the accessible, default-collapsed scorecard button; the Daily number, completed count, total, game average, Reveal players control and result rows appear only when expanded. On the completed result screen the existing Your Nine summary and default-expanded results remain. No duplicate progress or scorecard heading during play. Collapsing retains the existing reveal/row expansion state and does not change gameplay or answer authorization.

The retained legacy Daily Nine's bottom detailed Scoreboard presents AB number, initials (with optional session-local Reveal answers for already resolved names), combined OUTCOME-SCORE, per-AB AVG and strict-lower BEAT %, and a TOTAL row with personal accumulated points, authoritative completed-game AVG, and final-only completed-game BEAT %. Missing comparisons show —. The original top nine-column Scoreboard remains until the separate approved nine-circle progress-tracker PR. Owner visual feedback on the first bottom Scoreboard release selected a restrained bordered light card, prominent serif heading, same-line answer toggle, compact ruled rows and rounded pale-green TOTAL strip; the during-play disclosure remains native and keyboard accessible. On phones all five bottom columns must be visible without horizontal scrolling: compact AB, adequate Player, moderate Result (desktop Outcome-Score), compact AVG and BEAT %. Reveal answers defaults OFF with initials only; ON renders `BH - Bryce Harper`, with the resolved canonical name beginning beside initials and long names wrapping only within the answer subcolumn. Column and TOTAL metric alignment remain consistent. Copied/share text deliberately omits player names and is unchanged.

The canonical hitter reveal uses the supported career and season column order `AB, R, H, HR, RBI, SB, BA, OBP, SLG, OPS`. Two-way players retain a separate pitching table, whose current column order is unchanged. Hint 4 is generated from structured career stats rather than the legacy preformatted stat line. Its compact hitter subset is `HR, RBI, SB, BA, OBP`; its pitcher subset is `W, L, SV, ERA, WHIP, K`, with `SV` omitted when unavailable. Both subsets preserve the corresponding reveal's relative order.

The completed Daily Nine summary uses a small `Daily #N` heading and three equal-width cards: `FINAL SCORE` (personal points), `AVERAGE` (other completed results), and `BEAT` (strict-lower percentage). The existing comparison note and above/below-average indication remain; missing or pending comparisons show dashes. There is no large Game Complete heading or checkmark on Daily Nine. Classic completion, scorecard, and sharing are unchanged.

The Daily Nine copied share text reports completed-game points, average, and strict-lower BEAT % when comparison data exist. Its compact per-at-bat initials-only table has SCORE, AVG, and BEAT % columns; unavailable individual values display —, and unavailable overall metrics are omitted. Sharing continues to exclude player names, and no comparison or scoring calculations are added to UI.

The resolved Daily Nine points-v4 at-bat comparison replaces the redundant YOU/AVG/BEAT metric block with a compact, accessible six-bar score distribution (K 0, BB 0.5, 1B 1, 2B 2, 3B 3, HR 4) with the player's exact outcome highlighted. Percentages and sample size come only from the existing exact-puzzle, exact-ruleset, first-result-excluded peer histogram. The BEAT figure retains strictly-lower semantics (ties not beaten); a missing, incompatible or historical points-v3 histogram does not create a fabricated six-outcome chart. Its subtitle holds the average points and other-result count; the existing below-chart strict-lower BEAT summary remains, without duplicating figures above. When the histogram is unavailable or incompatible (including points-v3), the prior textual YOU/AVG/BEAT comparison remains visible so no information is lost. The histogram remains hidden until the active at-bat resolves, and comparison reads/scoring/results are unchanged.

## Hint and answer boundary

Current-batter hints are gameplay inputs, not answers, and may be present in browser memory/initial props. The browser must not receive:

- canonical answer IDs or names before terminal resolution;
- canonical reveal records before terminal resolution;
- unrelated future-batter hints;
- credentials or service-role data.

Bootstrap contains only batter one’s bundle. Incorrect guesses refresh the same-pitch bundle with updated signed strike claims. Correct/K/Give Up responses may provide only the next pitch’s bundle. Saved progression hydrates only its verified current pitch.

A technical user can inspect current-batter hints before clicking them. The owner reaffirmed this as an accepted casual-gameplay tradeoff for primary, secondary and applicable Custom modes on November 12. It does not authorize answers, future-batter clues, or unverifiable competitive results.

## Scoring and result facts

Historical `points-v3` awards max(0, 7 - hints revealed - wrong guesses) for correct resolutions and 0 for a third wrong guess or Give Up. `points-v2` and `points-v1` remain compatibility-only for already-started signed or saved sessions. Stable raw at-bat facts preserve slot, initials, outcome, hints revealed, wrong guesses, and correct/strikeout/Give Up resolution. Ruleset version flows through token, browser state, result, and share contracts. Future scoring changes require a new version rather than rewriting completed results.

The public Daily Nine now uses `points-v4`: HR 4, 3B 3, 2B 2, 1B 1, BB 0.5, K/Give Up 0; wrong guesses one and two do not deduct, while the third wrong guess is K. Its How to Play dialog uses a five-row, labeled outcome/points table by hint count, separately calls incorrect guesses strikes (first two free, third K), and explains nine ABs and the 36-point perfect game; historical v3 and Classic instructions remain distinct. Nine at-bats span 0 through 36 in 0.5-point steps. Exact-version save/result/comparison infrastructure and the ruleset-aware How-to modal preserve historical v3 sessions while new public sessions use v4. The September 27 Pacific activation was explicitly allowed mid-puzzle, so that date may contain both v3 and v4 populations without merging them.

`points-v4` is the current beta scoring contract but is not automatically the permanent broad-launch contract; that decision still follows beta game selection. Completed-result persistence therefore retains exact ruleset identity and raw facts.

## Daily puzzle lifecycle

Editorial records move through `draft`, `scheduled`, `published`, and `archived`. The final puzzle is the exact ordered nine canonical IDs. Ordinary editing cannot change published/archived answers.

During the disposable Daily Nine beta, an explicitly owner-authorized **live fallback reset** may replace the current Pacific day's automatically generated puzzle using authenticated ChatOps. The operation must create or use an editable current-day editorial draft, save the exact nine canonical IDs through the editorial workflow, and explicitly schedule before the new lineup becomes publicly authoritative; it may not overwrite a published or archived editorial puzzle. The date and Daily number stay the same, but the ordered lineup produces a new puzzle identity. Existing signed progression tokens cannot continue and players must refresh; points-v4 browser progress, comparisons, and new result submissions are puzzle-identity scoped, while previously recorded results retain their original identity and are not deleted or merged. This is a disruptive beta-only exception for express owner intervention, not a promise of seamless in-progress migration or a policy for immutable broad-launch Daily puzzles.

For the disposable archive-beta test series beginning October 4, 2026, authenticated publication also issues and verifies the immutable archive copy. Publication commits first; a failed archive write/read-back remains retryable through Verify archive copy without republishing. Scheduling does not freeze content. Archiving verifies the beta copy before retiring the published retry path; failure keeps the lineup published. Immutable-content conflicts require editorial review and return sanitized 409. This adds no public archive availability or permanent launch epoch.

Current beta puzzle numbers are disposable. At an explicitly chosen broad-launch epoch, permanent numbering restarts at Daily #1. From that point, every issued Daily is frozen and remains replayable/shareable in the archive; later generator/profile changes cannot silently change historical lineups. The archive begins at permanent Daily #1 rather than importing current beta history.

## Lineup content model

Lineups are recipe-driven. A recipe combines slot groups, sourced factual filters, gameplay-profile filters, repeat protection, duplicate prevention, reveal readiness, and optional diversity constraints. Standard Daily is one recipe. The generator proposes; the editor reviews, replaces, validates, and schedules the exact nine.

Statistical accomplishment is not recognizability. The current weighted-stat ranking is not an acceptable final Standard Daily content system.

## Current surfaces

- Daily Nine at `/` as the normal/default game; Classic implementation retained behind server-only availability, with `/classic` redirecting to `/` and no mode navigation while disabled;
- isolated Classic/default browser saves and game-safe reset/refresh restoration retained for reversible Classic restoration;
- point-focused Daily Nine scorebug and all-nine game;
- Classic runs/hits/bases/outs scorebug and three-out-or-nine-batter completion;
- resolved outcome plus awarded-point display;
- local, immediate active-batter Hint actions;
- canonical search/guess flow;
- post-at-bat career and season reveal;
- private scorecard rows with initials, resolved canonical answer, and outcome;
- separate spoiler-safe share card with an upper-right Copy button;
- local refresh recovery with token-authorized hint hydration;
- authorized seven-day editorial administration.

## Private admin score grid

The authorized owner can open Attempt scores from the existing lineup dashboard to inspect anonymous attempts as rows and AB 1–9 scores as columns. Date, exact lineup edition and scoring version are selectable; each edition is inspected separately. Partial games, missing scores, completion-only facts and known October 6 beta seeds are distinguished. Received-AB points, completed points and receipt times are separate. Optional CSV exports the displayed bounded page. This read-only feature does not modify gameplay, averages or result delivery; named rows/cross-device ownership still require accounts, and deletion/moderation is not part of this screen.

## Visual system
Sitewide readability guardrail: muted body/utility text should meet at least a 7:1 contrast ratio against the main paper and card surfaces; primary UI outlines, inputs, and progress/scoreboard boundaries should meet a 3:1 non-text contrast target where they convey structure or state. The green/cream palette remains, but use darker ink and stronger separators so meaning does not depend on subtle pale-on-pale distinctions. These are styling-token changes, not new game rules.


For active points-v4 Daily Nine gameplay, the sole nine-stage progress tracker doubles as the scorecard disclosure directly below Reveal hint and Give up. Completed at-bats use checkmarks, the current at-bat uses a filled numbered circle, and upcoming at-bats use outlined numbered circles. The scorecard begins collapsed, opens in normal flow beneath the numbered row, and preserves authorized results and comparisons. The status strip above the clue shows cumulative points and strikes; permanent hint slots indicate reveal state. Resolved at-bats retain the existing cumulative score including pending-advance points. Neither presentation calculates points or changes scoring, identity or persistence.



The public Daily surface uses a **compact baseball scorebook**: warm off-white paper, forest green, muted red, and restrained serif typography for the masthead, initials and player name. This refines the heritage baseline after screenshot review; readability and the main guessing interaction take priority over decoration.

Presentation rules:

- compact centered title and full date for active points-v4; help remains accessible below the game. Preserve legacy mastheads and completed scorecard edition numbers; no full-width instruction row, double borders, ruled textures, gradients or nested decorative cards;
- a fluid content rail aligns the game and scorecard; active points-v4 uses a maximum 760px rail, other existing surfaces retain the 960px maximum;
- the non-sticky active points-v4 status row shows points earned, strikes and hints revealed; accumulated points omit the overall denominator. Historical points and Classic retain their existing ruleset-specific scorebugs and semantics;
- terminal status renders existing pending-advance totals immediately, without recomputing rules in React;
- incorrect feedback presents the Incorrect status and remaining-strikes message without a separate call label;
- current strikes appear once beside the guessing interaction with an accessible numeric label;
- regular-weight system sans serif for body text, controls and data; display serif is reserved for a few focal points;
- the initials, hints and guess input remain close together; Submit Guess is the primary action, Hint is secondary, and Give Up is quiet; controls keep at least 44px tap targets and text inputs remain 16px;
- completed-at-bat history is accessible from the playing surface; scorecard rows use compact left-aligned columns for initials, canonical answer, and outcome; optional history never pushes the current interaction down. In active points-v4 the numbered progress disclosure opens this panel; other existing result views retain their scorecards;
- terminal outcome/awarded points and Next At Bat precede the reveal and expandable season tables, preserving continuation when tables are long;
- autocomplete requires a name fragment beyond separated initials: `a r` and `o a` return no suggestions; surnames, normal partial names, aliases and names such as `A. J. Reed` remain searchable;
- search suggestions overlay the flow and selecting a player suppresses the empty-results dropdown; unique names remain names only and genuine duplicates retain years, without position/team clues;
- no placeholder distributions or unsourced award/leader emphasis; future percentile/comparison UI follows the same restrained hierarchy;
- presentation never changes scoring, server answer authority, canonical facts, persistence, publication, or progression.

Statistics use compact right-aligned tabular numerals, regular-weight season values, a distinguished career total row, subtle row rules, and expandable season details. Season and Team are separate columns; all teams in a multi-team season remain visible. Tables scroll within keyboard-focusable labeled regions, with sticky headers and Season/Team identifiers. Column abbreviations provide definitions. Missing values remain distinct from known zero; rendering does not infer facts or add unsourced statistics.

Browser verification must cover common phone/tablet/desktop widths, local table overflow, search overlays and pending states, terminal/reveal/continuation, refresh and completion. Emulated browser checks do not substitute for physical iPhone timing/touch QA.

## Completed results and comparison direction

Whole-game aggregation uses one compact idempotent completed-game submission from native raw facts, stable puzzle identity, and ruleset identity. The server validates puzzle identity/internal consistency and derives summaries rather than trusting client-submitted totals. The approved AB extension adds terminal observations, not per-hint/per-guess writes.

Daily Nine v1 preloads all nine exact-slot at-bat comparison averages after saved-game hydration through bounded nonblocking reads, so displayable AVGs may appear in the inning scoreboard before their at-bats are played. Terminal YOU / AVG reuses the same cached slot rather than restarting the read. Loading is shown as `…`; genuinely unavailable or sample-withheld values remain `—`. AB populations include received resolved-AB observations from partial games; whole-game averages use completed results only, and TOTAL AVG is always the separate authoritative completed-game comparison rather than per-AB arithmetic. After browser save hydration it begins loading during play and can show from AB 1; personal TOTAL remains points earned so far. Zero-other results remain withheld and BEAT/above-below judgment awaits personal completion. The bottom Scoreboard combines these independent populations and shows the percentage of finishers scoring strictly lower, subject to minimum samples. Comparisons may be briefly cached and refresh independently of immutable personal results. Classic remains separate and baseball-native; no overall Classic ranking is approved. Details: `docs/product/beta-launch-results-archive.md` and `tasks/plans/resolved-at-bat-comparison.md`.

"Reset today’s results" is beta-only and must leave the public UI before broad launch. Any retained admin/test mechanism must not contribute to comparisons.

## Archive and personal history direction

October 7 owner requirement: each completed Daily automatically acquires its archive copy after the Pacific day ends. Stored scheduled lineups are first published to lock their final order; the archive preserves exact issued players/clues and never regenerates an existing copy. Original Daily records remain published for delayed result delivery. Today/future lineups remain outside public archive play. Missing historical authority fails explicitly rather than inventing a past lineup. The app operation and private scheduler are deployed in separately reviewed releases. The active private job runs at 07:00/08:00 UTC to cover Pacific midnight in either DST state and retries completed-date catch-up; no site visit or owner click is required. Scope: `tasks/plans/automatic-archive-rollover.md`.

The disposable beta archive exposes only actually issued schema-2 puzzles through `/archive` and `/archive/N`, restricted to completed dates before the current Pacific date. It uses frozen batting order, initials and hints with current Daily Nine scoring. Each beta puzzle/ruleset has isolated browser progress, ownership and reset; completion is device-local and shares its exact archive URL with an explicit Archive beta label. Archive-beta result delivery uses its exact puzzle + points-v4 population. Comparison GET APIs and browser reads use explicit authoritative archive puzzle identity, exact played ruleset and durable first-result exclusion. Shared per-AB/final AVG and strict-lower BEAT need one other submitted result; zero stays unavailable and reads never block gameplay. Scope: `tasks/plans/archive-beta-comparison-browser.md`. The catalog lists the 60 most recent issued puzzles; older issued numbered URLs remain addressable. This is not permanent launch or a cross-device history feature. Scope: `tasks/plans/playable-archive-beta.md`.

The permanent archive begins only after the explicit launch reset to Daily #1. Each prior permanent Daily remains playable/shareable. While both games remain supported, an archived Daily can offer each independently and track completion separately.

The initial no-account product remembers played Dailies and the user's recorded result on that browser/device. Archive saves/history are keyed by stable Daily identity plus game/ruleset and must not overwrite the current Daily save. Cross-device history remains deferred until accounts.

Archive beta can also show **Saved local progress · Resume** when its existing points-v4 gameplay save has the exact issued puzzle/date/number, a compatible uncompleted state, and meaningful play (a hint, a wrong guess or a completed at-bat). The game page still validates progression on reopen; the Archive label is advisory browser-local data, not proof of a valid token or server admission. Initial auto-saves, text-only queries, corrupt or mismatched saves and unavailable storage never establish progress; those rows retain neutral **Play / resume**. A completed-result record takes precedence over any gameplay save.

The Archive beta catalog may display a same-browser completed score next to an issued row **only** when the saved first-completion record matches the exact Archive puzzle ID, date, number and mode. It displays the original score and ruleset-specific maximum, and links to that exact puzzle's saved at-bat detail in My Results. Missing or unreadable saved completion is not a zero or proof that the player never began; show a neutral Play / resume link instead. This is an untrusted local display convenience, not authenticated result admission, a cross-device history guarantee or a new competition record.

## Required before broad launch

- full authenticated admin/public-runtime production QA;
- real-browser gameplay and refresh QA on common iPhone/iPad sizes;
- compact completed-result persistence plus same-Daily/same-ruleset comparison;
- permanent archive/history infrastructure beginning from the eventual launch Daily #1;
- explicit choice of launch game, final launch rules, and launch date/numbering epoch;
- calibrated recognizable lineups;
- analytics/error monitoring;
- privacy/terms, canonical domain, and social metadata.

## Approved next: optional Daily Nine leaderboard

October 8 owner decision supersedes the earlier deferred-leaderboard status. Daily Nine — Universal Lineup gets an opt-in public Top 10 of **named completed results**, with all submitters ranked even outside the Top 10 and equal scores sharing a rank. Use existing immutable engine-derived first-attempt result points, exact puzzle/ruleset identity, and server-only persistence. No sign-in initially; names are voluntary and public, not verified identities. Do not alter the separate anonymous AVG/BEAT comparison population. Stage the database, web API and completed-game UI in separate bounded PRs. Canonical detail: `docs/product/daily-nine-leaderboard.md`.

## Deferred

Accounts/cross-device history, user-created or exposed theme libraries, native clients, head-to-head/social features, and payments. Classic-specific advanced analytics should also wait until beta feedback justifies retaining Classic.

## State and persistence

Anonymous visible state remains client-driven. Local storage restores puzzle/ruleset, at-bat state, raw facts, score, and opaque token. Current points-v4 Daily Nine saves use date, ruleset, and exact public puzzle identity. Matching older date/ruleset saves remain readable; known different-puzzle saves are ignored, while unclassifiable values remain present/unusable to preserve contribution safeguards. Historical pre-v4 saves retain their existing namespace; Classic uses a distinct game namespace for the same puzzle date, so switching or resetting one game does not overwrite the other. The hint bundle is not required as durable state; a verified saved token may hydrate the exact current bundle before interaction.

Aggregate results use a compact idempotent completed-game write plus the approved immutable terminal-AB observations; no per-hint/per-guess writes. Future archive history is local/browser-device history unless/until accounts are introduced.

## Scorecard and sharing

The scorecard uses canonical display names already delivered at terminal resolution, including correct guesses, third strikes, and Give Up. It shows only faced/resolved players. Browser-local names survive refresh, including the pending Next At Bat screen, and reset with that local session. Older saves without retained names show “Answer unavailable”; no missing-answer fetch is introduced.

The separate share card and copied text remain spoiler-free: initials, outcomes, score, puzzle metadata, and URL only. Copy provides success feedback or a manual-selection fallback when clipboard permission is unavailable. Daily Nine shares point to `/`; Classic shares point to `/classic`, and the share formatter labels the ruleset’s game.

Permanent archived Dailies remain shareable and identify the stable Daily number/game without exposing answers.

## Statistics and reveal

Career summary remains separate from chronological regular-season rows. Multi-team seasons retain every team. Known zero and unavailable remain distinct. Rate statistics are not inferred from partial components. WAR, All-Star selections, awards, voting, and leaders require reproducible approved sources; approved Baseball Reference WAR is labeled `bWAR`.

## Architecture constraints

Rules stay outside React/routes; facts stay in baseball-data; scoring stays in engine/shared; recipes stay in Daily; web owns transport, authorization, browser state, and adapters; Supabase is a provider, not a rule owner. No microservices, queues, replay caches, or per-hint/per-guess persistence for launch. Results and archive infrastructure are game-aware but must not introduce a generic plugin framework or force permanent support for both beta games.

## Launch-ready definition

The winning beta game is explicitly chosen; permanent numbering/launch epoch is explicit; lineups are recognizable and editorially reviewable; Hint feels instantaneous; scoring/versioning is coherent; refresh is reliable; search/reveals are accurate; results and sharing are spoiler-safe; comparison works with one immutable observation per resolved AB and no per-hint/per-guess writes; the permanent archive/history works from Daily #1; answer boundaries hold; mobile layouts are polished; deployment/legal/domain/monitoring basics are complete.

## Change rule

Implementation and canonical docs change together. Approved future behavior must be labeled rather than presented as live.

## At-bat detail alignment

Hint content, the Reveal Next Hint button, and terminal YOU/AVG plus BEAT/status/sample-note rows use the established left-aligned presentation. The Hints/count header, player reveal and guess/action layout retain their existing alignment. This is CSS presentation only; scoring, comparison semantics and gameplay remain unchanged. The October 7 centered iteration in PR #324 was rejected after production review and reversed. Scope: `tasks/plans/restore-left-at-bat-details.md`.

## Current-at-bat wrong-guess history

In points-v4 Daily (not Classic), after a server-confirmed incorrect guess, the active at-bat shows the submitted player's display name below search under “Already guessed.” This history is browser-local display data, survives a valid same-puzzle save/restore, and resets at the next at-bat or local-game reset. It does not add guess events to public results, change server authority, alter strikes or scoring, reveal the mystery player, or affect historical completed records.
