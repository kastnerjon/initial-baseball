# Data Model Spec

## Creator deletion

[Owner decision](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8160956480) and [implementation scope](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8272281006). Deletion permanently closes an issued Custom v2 lineup to new players, including friend links. Unlist alone leaves those links playable. Neither operation erases a player's work.

- The server verifies the current account and origin before any mutation. The service inserts only the puzzle ID and that account's ID into `custom_lineup_retirements` with `ON CONFLICT (puzzle_id) DO NOTHING`. Validate the immutable points-v4 issuer and exact owner on every attempt, including retries. Map missing, legacy, unowned and wrong-owner targets to the same `PT404`. Account removal clears the marker’s owner reference while keeping the marker. Browser roles have no access. The service can read only puzzle IDs and has no marker update or deletion grant.
- The first successful insertion unlists public and pending entries with a revision and audit event in the same transaction. Preserve hidden moderation state and previous reports. No new pending or public listing, including a stale approval or older publication writer, can bypass the marker. Existing Discover eligibility still checks current visibility.
- The boundary is the first durable reservation, including revision zero. Run at READ COMMITTED. Retirement takes the Community owner lock then the exclusive per-lineup transaction lock. A first account or browser reservation takes the shared lock and checks the marker after acquisition. A writer that cannot safely use a fresh snapshot, or a listing holding a row that would have to wait for the exclusive lock, fails with `40001`. Retry the complete operation. A committed retirement rejects new reservations and publication with `PT410`. A rollback admits the waiting writer. No new per-guess read is required.
- Retain issued challenges, draft issuance receipts, prior attempts, links, results and scoring evidence. Zero completed games cannot establish that the lineup has no dependents. Existing account selection and presentation of an existing browser credential keep their normal authorization rules. A lost guest credential confers no recovery rights. Completion, scorecards, statistics and eligibility use their existing authorities.
- Read My Creations through the service-only security-invoker view `custom_lineup_creations_v1`. The caller still supplies the verified account filter, search and keyset order. Retired IDs are excluded before paging. The private report uses the same membership rule. Never filter a player's history through this view.

The [private creator route](api.md#private-saved-lineup-management) uses these limited service grants. Test the combined flow on isolated hosting. Obtain explicit authorization for production installation and activation. If a rollout must stop, suspend new retirement requests and preserve all committed markers and admission checks. Repair forward without reopening links or deleting history.

## Discover highlights

[Approved scope](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8196648154). The replaceable, RLS-protected `discover_lineup_activity` snapshot holds only lineup ID, eligible finish count, position and UTC cutoff. Its owner refreshes atomically for the preceding 24 hours ending at the last whole hour. Include the lower boundary and exclude the cutoff. Use the existing noncreator Custom eligibility function only for publicly listed IDs with recent submissions. For themed games join the exact published ID, date, number and ruleset from the completed population. Exclude beta, unissued and unproven games. The original v1 reader excludes primary games. Break ties by newest issuance or first publication, then ID. Personal progress stays outside this snapshot.

Only the service role reads the projection. `discover_highlights_v1` rechecks current Community eligibility, creator key and the server's official date and ranked selection on every read. Pass the Discover start and last admitted date, with null IDs for issuance-bound ranked publications, explicit IDs for legacy selection or an empty array for no themed access. The server must independently enforce existing route gates. Keep current titles, creator and official metadata uncached. Take up to three surviving entries. With fewer than two, no snapshot or an age of 65 minutes or more, return up to three newest public entries with no activity counts. A failed request must not prevent play or display stale metadata.

### Full ranked feed

[Option B](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8296072220) extends the same scheduled refresh after installation. A primary requires an exact, released prepared record or a marked sealed receipt. Match edition ID, Pacific game date, daily number and points-v4. On and after the configured signed cutoff, also match the entire result to an eligible ranked signed completion. Before that boundary, exclude signed submissions. Use Pacific midnight as the primary publication time for ordering. The read-only proof helper projects no answers and cannot release a game.

The service-only `discover_lineups_v2` applies the same named and Community gates and admits today's primary only by its exact server-verified identity. Historical primary access is separate. A primary policy mismatch returns null. Recheck current visibility before assigning contiguous positions. Keep those ranks when narrowing by search and personal status. The same freshness and two-lineup minimum apply before filters. Recent includes no ranks or counts. Both variants allow 545 items plus a sentinel. On overflow or null show an unavailable state, never a partial ranking, false empty or narrower random selection. No new browser grants, scoring, authenticated history or cron tasks.

## Custom canonical account attempt selection (draft, Dec24)
The existing private `custom_nine_attempt_states` row remains the only progress authority. Proposed `canonical_account_attempt` marker and partial unique index scope one selected verified account to the immutable v2 challenge. A service-only selection RPC serializes exact scope, selects a sole existing account row without changing its signed facts/revision/ID, creates one on an actual bootstrap if none, and returns ambiguity for multiple preexisting rows. No history merge or guest claim. Existing provenance guard remains authoritative; subsequent guard blocks conflicting account creation/binding and unverified revision advances that would tombstone selected rows. Account deletion still tombstones identity; no reassignment. The app must supply only verified server scope and exact signed opening, keep digest private, and reuse all existing CAS and completion admission paths. Rollback-only isolated fixture passed, not installed. Actual races, protected browser acceptance and independent final review pending.

## Primary account active checkpoints (WIP draft, Dec24)
`public.primary_daily_account_checkpoints` is a proposed private service-only row per verified account + exact original Primary ID + points-v4 + purpose. An immutable server-minted attempt ID and bounded revision (1–27 resolved actions, no hint taps) identify the latest acknowledged signed progression. A terminal row retains exact terminal facts and the final action's browser digest only for server-side completion recovery; it is immutable through the RPC. The existing completion/at-bat receipt remains the sole score authority. Account deletion tombstones the account FK; no reassignment. RLS enabled, browser denied, service SELECT and one explicitly granted writer RPC. Scope advisory lock serializes first admission against legacy receipt insertion; exact predecessor token/revision CAS rejects concurrent losers. Existing completion INSERT trigger fences both competing attempt IDs and alternate terminal transcripts, retaining old receipt retries and uncheckpointed guest/legacy receipt behavior when no canonical scope exists. Draft tested only within rolled-back isolated QA transaction; not installed or activated. No duplicate event ledger, no per-hint HTTP, no change to secondary edition gates. Prospective release and explicit legacy collision UX required.

## Private mutable account Custom drafts (candidate)
account_custom_lineup_drafts: stable UUIDv4, verified account FK cascade, optimistic integer revision, bounded editable JSON payload, updated_at, mutually exclusive active/issued/discarded state. Service-role-only RLS table/RPCs, fixed owner predicate, 100 active per account serialized on creation. Active payload contains only chosen public player metadata, title and clue-type settings, no frozen hints/credentials. Exact lost-ack saves return committed revision; stale edits conflict. Issuance under draft row lock validates expected revision and payload, canonical ordered IDs and existing immutable issued schema, inserts existing challenge with draft UUID and clears draft payload in same transaction. Receipt keeps identity only, prevents duplicate issuance. Explicit discard under same lock clears payload and leaves nonresurrectable tombstone. No scores touched, no historical migration. Account deletion cascades drafts; issued history retains established behavior. No compaction until retry/retention policy reviewed.

New Custom v2 completion inserts require non-tombstoned verified account provenance when previously bound. An admission-time row lock serializes with account deletion/legacy invalidation; deletion-first rejects the new completion atomically instead of admitting it as a guest, while admission-first preserves the existing anonymized result. Genuine unbound guest attempts and exact existing retries are unchanged. No additional resolve or hint access. Additive migration follows the signed account-results migration; no historical rewrite.

## Device-only guest history (draft #836)

Signed Primary guest terminal outbox retains local exact lineup ID/date/number for display, validated against guest-kind token payload. History uses normalized engine facts and confirmed receipt admission only; never displays account-owned token facts, treats token decoding as proof, creates a legacy submission, or transfers local guest results into account totals. Pending records remain retryable; acknowledged proof compaction is deferred. Custom guest history is a separate device-only presentation record keyed by exact challenge, written only after successful guest terminal admission, with normalized facts and issued length/strike cap, validated title, and completion date for display (no calendar puzzle number or Daily comparison). Canonical server scores and ownership unchanged. Exact signed account selection reuses verified account lineup context and checks date/number/session; links open exact lineup, not a particular duplicate receipt. No schema change.


## Custom account-partitioned browser credentials (draft #836)

With shared account history enabled, existing Custom v2 attempt rows remain keyed by exact challenge and immutable browser-key digest. Server-derived per-lineup/per-verified-account (or guest) cookie name and scope-bound outer MAC wrap the existing signed browser nonce. Legacy nonce adoption at bootstrap only requires existing account provenance match (or unbound guest) and valid revision; no reassignment or guest-to-account retroclaim. A different identity receives a new nonce, never overwrites the old credential. Existing repository and creator-exclusion checks remain authoritative. Scoped credential decoding on ordinary requests adds no database query; bootstrap-only adoption checks owner metadata. Every scoped API call compares expected account from the mounted client context to verified current session; header is a stale-view fence, not an account selector. Separate local hint depth markers prevent cross-account restoration; uncommitted pre-scope markers are not migrated. Keep scoped reader and account links during rollback, do not revert to legacy unscoped access. Hosted shared-browser and cookie limits/retention tests remain mandatory before activation.


## Prospective Custom competitive admission (draft #836)

New verified Custom result links trigger a private competition decision within the existing atomic admission transaction; partial unique index enforces one new admitted account per exact challenge/ruleset. Previously linked scores are not rewritten and prevent another admission; newly completed duplicates retain canonical result and at-bat facts and immutable account link, but existing v2 eligible-scores function excludes them from all competitive readers. Shared history exposes populationAdmitted=false and exact lineup lookup prefers the admitted score. Account deletion anonymizes decision owner and keeps duplicate exclusion. Guests and creator exclusion are unchanged. Decision is distinct from ownership or hidden-answer authority. All new SQL is draft-only. Rehearsal load order: signed completion, signed leaderboard, Custom name projection, Custom competition admission, shared history, combined regression. No production application authorized.


## Custom profile name parity (draft #836)

Private security-invoker display projection joins admitted Custom result facts to the exact terminal noncreator ledger, immutable verified result link and current account profile. Account-bound (including deleted or invalidated owners) results never fall back to immutable per-game guest names; missing/anonymous profiles display Anonymous. Unbound results keep the existing optional immutable display. Existing active/completed comparison and display-readback RPCs preserve signatures, eligibility and ranking populations, but read this projection. Existing display writer rejects bound attempts under its established row lock. No score rewrite, historical owner backfill or public grants. Combined isolated rollback regression covers owner edits, anonymity, guest and wrong-browser boundaries, deletion and unchanged ranks. Custom same-account competitive deduplication and private-practice completion support remain separate release blockers. The draft is not applied.


## Exact lineup-owned completion lookup (#836, draft)

The common verified owner history RPC accepts a fifth optional exact lineup ID. Filter ownership and lineup before totals; return at most one row (admitted winner preferred, otherwise latest verified private result). This never derives ownership from a submitted result ID, date or roster. Exact lookup cannot be combined with a cursor. `GET /api/account/game-context?lineupId=...` returns a verified own scorecard and opaque server-derived local display scope, or no result; no guest Auth/DB work. Account display partition is not a game credential. Signed gameplay local saves use disjoint guest/account namespaces, no legacy fallback; verified identity must agree with the expected-account header before resolving a signed guess. Separate terminal outbox retains immutable proof independent of local display and captures terminal responses even after stale UI callbacks are invalidated. Completed lookup does not mint or reconstruct game progression. Flag remains off; production migration must use final RPC signature.


## Verified account scorecards and lifetime totals (#836, draft)

The existing service-only history RPC now includes immutable display title (historical untitled Custom fallback), optional Daily number, terminal facts and issued strike policy, plus whole-owner totals calculated before cursor filtering. Server reuses the engine to validate and whitelist terminal facts, recomputes per-batter points and verifies summary consistency. No answer IDs, browser digests or owner IDs returned. Stats use total earned / possible points across all verified results, with exact 1–10 lineup lengths and private signed noncompetitive receipts; no legacy device score import. Custom admitted v2 remains the currently supported Custom source. Bounded 50-row pages, same owner on each request; empty older page does not replace known aggregate totals. Client account history is in-memory and reverified after visibility restoration, separate from device-only history. This is read-only cross-device history, not yet authoritative in-game completed-state restore. SQL rehearsal expanded and rolled back successfully.


## Signed leaderboard HTTP read boundary (#836, draft)

The existing /api/daily/leaderboard dispatches exact protected original points-v4 cohorts to the signed service-only reader. Public scope supplies no account or browser selector; own scope uses freshly verified account (priority) or existing validated signed browser credential. Guest name submission contains exact lineup identity and name only; server finds the matching eligible guest receipt after verifying own rank, then calls the immutable browser-scoped name RPC. Account-bound/deleted-account scores are never nameable by this endpoint. Current account profile determines displayed alias/Anonymous without copying names into scores. Legacy bearer-by-ID rank/name rejects signed namespace and protected cohort. Explicit signed reads fail closed on missing cutover; signed read rollback pauses rather than falling back to legacy. Completion acknowledgement triggers read refresh without legacy ingestion. SQL draft and prior isolated rehearsal unchanged; final review and hosted acceptance required.


## Unified verified account game history (draft, #477)

`read_account_game_results_v1` is the common service-only read projection, not another score store. It selects existing Custom v2 account-linked canonical completions and account-bound signed Primary receipts through trusted owner predicates; private Primary practice/duplicate receipts are included even when not admitted to aggregate populations. Each result is namespaced by storage source plus immutable result ID, with exact lineup ID, nullable lineup date, ruleset, recorded time, points, maximum points, lineup length, strikeouts and `population_admitted` (not a public ranking guarantee). No raw Auth UUID, browser digest, hidden answers or private scorecard payload crosses the projection. Service-only SECURITY INVOKER; 51-row bounded descending compound keyset page (50 returned plus lookahead), timestamp precision preserved. Server verifies account, validates cursor and row shape, projects one result contract; public GET is default-off, host/origin constrained and stale-account fenced. Guest results and unproven legacy rows are not claimed. Future modes must add verified adapters to the common contract rather than separate history APIs. Existing Custom private practice capture and named official provenance are not supplied by this draft.

Rollback rehearsal order: `primary_daily_signed_completion.sql`, `primary_daily_signed_leaderboard.sql`, `account_game_results.sql`, `primary_daily_signed_completion_regression.sql`; all inside one isolated BEGIN/ROLLBACK. Shared history and named/guest projection are independent from competition activation. No migration or production flag change authorized.


## Proposed signed Primary leaderboard projection (#477, draft only)

The signed cohort uses a separate service-only reader `daily_nine_primary_signed_leaderboard` selecting exact eligible ranked terminal receipts and identical result rows. It does not reinterpret old UUID or named edition cohorts. Account-bound winners display their current profile alias or Anonymous; deletion retains score and removes alias/own rank. Guests have an immutable name in a separate RLS-protected table and only a server-validated matching browser credential may name their eligible guest receipt. Account identity takes priority for own rank; guest scope is not an account claim. No submission ID or private identifier is returned in public rows. The legacy name writer is fenced against signed namespace, including app rollback. Load draft completion, then draft leaderboard, then combined regression in a rollback-only QA transaction. Production cutoff, actual routes, readers and migrations remain unactivated. The legacy automatic naming cutoff must remain an additional constraint; no signed cohort can activate earlier. Actual authorized caller/reader compatibility and rollback remain release gates.


## Proposed Primary Daily signed terminal storage (#477; draft only)

Owner approved prospective guest/account proof and first eligible committed result rather than first-ever play; preserve the separate #656 stronger competition and #657 edition gates. The draft `supabase/drafts/primary_daily_signed_completion.sql` has no migration or public callers. A private RLS-protected terminal receipt stores exact puzzle/ruleset, server-generated submission identity, engine-derived result and nine AB facts, immutable purpose, verified account association (FK ON DELETE SET NULL with bound tombstone), scoped browser digest and eligibility. No active state, start reservation, raw signed token or per-guess write. One service-only RPC accepts verified server-derived facts, serializes same-attempt retry, atomically chooses the first eligible account/puzzle/ruleset or guest browser/puzzle/ruleset through unique indexes, and writes the eligible completion and nine observations into existing comparison tables in the same transaction. Duplicate/practice completions remain private, not a second competitive result. A guest and signed-in account on the same browser are distinct identities; guest cookies/multiple accounts cannot prove unique humans. The initial NULL policy is OFF; only a separately authorized prospective cutover may fence all legacy Primary points-v4 writers for new cohorts, including random legacy IDs. Old cohorts remain unchanged; never reset/move the activated cutoff to bypass admission. No profile/rank/guest naming changes or secondary scoring enabled. Browser-visible history, account isolation, real two-connection races, old-client/retry behavior, matching leaderboard and comparison readers, privacy/deletion, and physical latency parity are release gates. Candidate 30-day new receipt window and completed-only eligible per-batter population need final rollout review; exact retries after a successful commit retain idempotence. No persistent schema or production activation authorized.


Status: Current persistence contract and approved next entities  
Last updated: 2026-11-05

## Ownership

**Prospective private Custom v2 account result provenance (#477, default-off candidate).** Existing challenge-scoped browser credential, exact signed progression and revision CAS remain gameplay authority. The server may bind a new attempt at reservation or an unbound active attempt at its first winning authenticated transition to the verified Auth UUID; no attachment on submit, existing completion, replay or history import. Private attempt columns `result_account_bound`, `result_account_id` (Auth FK ON DELETE SET NULL), `result_account_verified_revision` make the verified revision explicit. A bound non-null owner must match the verified request identity before further active progression. Creator recognition still previews and excludes the creator's own/unbound attempt, but a row-lock trigger suppresses sticky marks on a different verified player's bound attempt, including old/default-off marker callers; binding and marking cannot race past that boundary. An unverified legacy/default-off advance or account deletion permanently tombstones a previously bound attempt without changing score facts or assigning a different owner. The invoker trigger on the existing append-only Custom completion INSERT links only an exact completed v2 attempt with matching facts, verified final revision and noncreator provenance into `public.custom_result_account_links(submission_id PK/FK, account_id FK, linked_at)`, in the existing atomic result transaction; retry does not claim an old row. Account deletion removes links, not original scores. Links are RLS enabled, browser-denied, service SELECT/INSERT only; no email or public identity, no new public endpoints, ranking eligibility or dedup change. `CUSTOM_RESULT_ACCOUNT_LINKS_ENABLED` gates app reads/writes; migration must precede activation. Rollback retains migration, completed links and immutable facts, and unverified active continuation may lose private linkage rather than risk false attribution. Exact isolated rollback SQL and real credential-restricted QA required before explicit production approval. Primary Daily's current anonymous outbox is not ownership proof; use separate exact-attempt binding before enabling Daily account-linked results.

**Curated featured selection (#783; additive source candidate, default inactive).** One row per environment in `public.featured_lineup_selection`, initially absent, stores at most 12 ordered immutable named/historical-primary references, positive revision, database actor and timestamp. Daily Nine is implicit. Present empty is intentional. Existing private operator uses whole-list revision CAS and exact application-admission preflight on already released canonical pages; SQL provenance checks are defense in depth, not a substitute for full application decoding or deployment verification. Service role can select only singleton and targets; no public or service-role write, no public auto-initialization, no puzzle/score mutation. Read-only ticker is independent and fails closed on ineligible targets. See [private operator runbook](../operations/daily-lineup-chatops.md#curated-featured-lineups--private-operator-candidate-783). Hosted QA and separate production migration/activation approval remain required.

**Official edition editorial drafts (staged, not publicly enabled).** A separate service-only `official_daily_editorial_drafts` table reserves a stable UUID and unique `(Pacific date, edition key/number)` for each additional edition (number 2 or later while legacy primary remains authoritative). It holds nine ordered selections, draft/scheduled/issued state and optimistic revision. A private database function locks the draft, verifies the caller's expected revision and ordered snapshot, writes the existing append-only `official_daily_publications` record and marks the draft issued in one transaction. Identical retries return its original ID; conflicts do not overwrite. No public access, hosted migration, or new primary cutover is implied by this source change.

**Pacific future-date write guard (#664; source-staged, not deployed).** A separate additive `BEFORE INSERT OR UPDATE` row trigger checks the **database wall clock** using `(clock_timestamp() AT TIME ZONE 'America/Los_Angeles')::date` when inserting a secondary editorial draft or editing/scheduling/unscheduling a nonissued draft. An elapsed Pacific date fails closed under SQLSTATE 23514, even if the application sampled its cutoff before a row-lock wait. The existing service-role RLS boundary, original immutable identity/revision trigger and transactional issued-publication path remain unchanged; scheduled-to-issued remains admissible under its existing atomic issuer even when the scheduled date has elapsed. This branch provides source and isolated-QA rollback verification only: a real hosted lock-wait across midnight, matching Preview, independent review, production migration rehearsal and explicit authorization are not yet complete.

**Approved addition, pending persistence implementation.** Each new official occurrence owns a stable ID and frozen ordered content, clues and rules. Enforce uniqueness on (Pacific date, edition key) and separately on the globally unique puzzle ID. Identical rosters across occurrences are valid. Existing editorial, result and numbered archive records keep their stored identities.

| Concern | Authority |
|---|---|
| Canonical identity, aliases, teams, seasons, career facts, enrichment, hints, and reveals | Versioned artifacts and source pipeline in `packages/baseball-data` |
| Outcomes, scoring, completion, runner rules, and completed-result validation/derivation | `packages/engine` |
| Lineup profiles/recipes, generation, validation, lifecycle, completed-result orchestration, and provider-neutral repository contracts | `packages/daily` |
| Anonymous in-progress visible state | Browser state plus opaque signed progression authorization |
| Editorial future/past puzzle records | `public.daily_editorial_puzzles` through `DailyPuzzleRepository` |
| Current completed-result provider storage | `public.daily_completed_results` through the web Supabase adapter behind `DailyCompletedResultRepository` |
| Current resolved-AB provider storage | `public.daily_at_bat_results` through the web Supabase adapter behind `DailyAtBatResultRepository` |
| Future permanent archive identity and personal archive history | Separate migrations/adapters/local schemas described below |
| Future gameplay profiles and saved recipes | Separate provider-neutral contracts and migrations, not legacy tables |

Names are never database join keys.

Supabase is the current relational provider for operational records. It is not a second factual baseball database and does not own product rules.

## Canonical player-season team evidence — reviewed 2025 gaps

Regular-season statistics and team affiliations are joined by the exact canonical/Lahman player identity and season. The committed Lahman `Batting.csv` and `Pitching.csv` source subsets contain statistics but not team IDs; `Appearances.csv` supplies source team/position records. The canonical season-facts generator must not infer an unsourced season club from a player's career history or fill unknown positional games with zero.

The reviewed source set has five 2025 batting player-seasons lacking an original appearance row (David Bañuelos, Kris Bryant, Luis Campusano, David Fry, and Marcell Ozuna). To preserve the original Lahman files, `packages/baseball-data/data/canonical/verified-appearance-gaps.csv` holds a separate, checksum-tracked MLB-sourced season/team/total-games record for each. Each record cites its MLB player source URL; it supplements only a season absent from the original appearances file. Positional appearance counts remain `null` if not sourced. The generator rejects overlapping or unknown supplements, malformed totals and years, and any batting or pitching player-season that still lacks appearance/team evidence; strict runtime validation also checks the five specific team/game regressions.

This is a source-provenance and canonical reveal data correction, not a change to immutable issued Daily puzzle identities, player lookup, outcomes, scoring, or Supabase persistence. The web UI consumes the generated season/team display identities without its own override.

## `daily_editorial_puzzles`

One row represents one editorial puzzle date and current puzzle version.

Fields include:

- stable editorial puzzle ID;
- unique puzzle date and deterministic puzzle number;
- version and optimistic revision;
- `draft`, `scheduled`, `published`, or `archived` status;
- ordered `{slot, canonicalPlayerId, source}` selections in one JSONB value (nine for the current/default lineup contract 1; five only under future explicit contract 2);
- creation, update, schedule, publication, and archive audit metadata.

The ordered selections (currently nine) are stored atomically so one revision guard protects the complete lineup.

The table does not duplicate:

- player names or aliases;
- teams, positions, years, statistics, hints, or reveals;
- canonical factual enrichment;
- scoring rules;
- lineup recipe semantics;
- browser per-action state.

Approved scheduled or published IDs are joined to canonical runtime data on the server.

Current editorial puzzle numbers/dates are beta operational identity. They must not be assumed to be the eventual permanent public Daily sequence. Broad launch will explicitly establish a new permanent Daily #1 epoch; beta history is not migrated into that archive merely because it exists in this table.

## Daily Five database predecessor — schema-only, no activation (October 13)

The additive migration `20261013160000_prepare_daily_five_length_constraints.sql` prepares the existing service-role-only Daily editorial and immutable issued-puzzle tables for **future** five-player issuance without enabling it.

- `daily_editorial_puzzles.lineup_contract_version` is an explicit smallint: **1 (default) = nine players**, **2 = five players**. This is distinct from the existing editorial `version` (content edition) and `revision` (optimistic concurrency). The JSON `selections` constraint enforces exactly the version's length. Existing inserts and rows remain version 1 and nine players.
- `permanent_daily_issued_puzzles.schema_version` keeps existing schema **1/2 = nine immutable IDs** and permits future schema **3 = exactly five IDs plus a frozen clue snapshot**. The inner clue snapshot format remains version 1; schema 3 must contain five pitches. Existing series identifiers (`permanent-v1` and `archive-beta-v1`), primary/unique keys, grants, RLS, and append-only behavior are unchanged.
- There is **no new issuer or data migration** in this SQL-only predecessor. New schema/length rows must not be written until a separately reviewed version-aware service issues and validates them. The prior nine-player archive and already-published records must remain unchanged.
- Transaction-rolled-back acceptance fixtures are provided in `supabase/tests/daily_five_length_constraints.sql`; run them on hosted DB only after the migration has passed its review and been merged/applied. Check the actual hosted constraints and the existing version/count distribution first and afterward.

**Hosted milestone (October 13):** Daily Five predecessor #396 installed via hosted migration `20261013223640_prepare_daily_five_length_constraints`. The post-migration rollback fixture passed and all original 35 editorial/nine-player rows and 9 immutable issued archive-beta v2/nine-player rows remain. No five-player records, altered privileges or public gameplay activation resulted.

**Future community publication metadata (not yet implemented):** Public Custom Lineup listing state, creator publishing authority, moderation, aliases and timestamps must live separately from immutable issued challenges. Discovery counts and results must be derived from exact-challenge eligible accepted noncreator attempts, never page views or client-supplied scores, and must not expose answer-bearing issued fields. See `tasks/plans/community-custom-lineups.md`.

## Custom Nine peer comparison buckets — private database stage (October 11)

This bounded Supabase-only stage adds two **service-role-only** stable score-bucket functions, `custom_nine_at_bat_score_buckets_v1(challenge_id, pitch_number, excluded_submission_id)` and `custom_nine_completed_score_buckets_v1(challenge_id, excluded_submission_id)`. Both read exclusively the isolated Custom Nine points-v4 result tables and filter to the **exact issued challenge**; neither reads current Daily Nine or Archive populations or emits player identities, clues, outcomes, raw per-attempt facts or timestamps. The per-AB reader joins a matching **accepted completed result** so a stray/orphan legacy AB cannot inflate the denominator. Each row contains only `{points, result_count}`.

The optional excluded ID is the **server-issued attempt UUID** shared by the completed result and all nine AB rows; a later authenticated/validated server caller must derive it from the challenge-scoped signed attempt credential and persisted ledger, never trust a browser-selected excluded ID. Existing pure Daily points-v4 histogram/strictly-lower BEAT and inclusive percentile semantics can be reused in a separate Web provider stage: ties are not BEAT; one other result suffices; no peers means AVG/BEAT unavailable. No UI/HTTP reader/feature-flag activation is added here.

Migration grants function execution to `service_role` only (`PUBLIC`/anon/authenticated revoked), uses `SECURITY INVOKER` and empty search path, reuses existing indexes/RLS, and makes **no changes to result admission, gameplay, public grants or existing population schema**. `supabase/tests/custom_nine_comparison_buckets.sql` provides transaction-rolled-back regression fixtures for challenge/slot isolation, histogram grouping, half-point values, own-result exclusion, one-other/zero-other behavior, incomplete/orphan AB exclusion and execution privileges. Run the fixture only after installing and inspecting the reviewed migration.

Next PR: provider decoder and server-only read composition, followed by separately reviewed gated comparison HTTP transport and Custom game presentation. Production `CUSTOM_NINE_RESULT_SUBMISSION_ENABLED` remains untouched/off pending abuse and creator safeguards.

## Staged Custom Nine server-monotonic attempt ledger (ADR 0002)

Custom Nine's current stateless signed terminal receipts and nine-at-bat verifier do not prove genuine first play. ADR 0002 introduces an **isolated operational** Supabase table `custom_nine_attempt_states` for the first eligible attempt per permanent `challenge_id` and per challenge-scoped random browser credential digest. The browser credential is not an account or global fingerprint. `attempt_id` is server-generated UUID, not browser-chosen. The table holds the current signed Custom progression token, nonnegative `revision`, server-normalized ordered terminal facts, status (active/completed), and timestamps. A unique `(challenge_id, browser_key_digest)` blocks a second attempt from the same retained browser credential. The immutable issued-challenge FK blocks orphan attempts.

RLS is enabled with no anon/authenticated grants or policies. The service role may SELECT, INSERT and UPDATE this **operational state** only; there is no delete or browser write. Later adapters MUST atomically update conditional on expected revision **and** current token, reject stale/replayed branches, and exclude creating browsers before competitive contribution. Neither the schema alone nor the #367 verifier enforces these runtime checks. Completed results and AB results remain separate first-write-wins populations and have no new public grants. The opt-in Custom attempt bootstrap, hint and combined scored-action POSTs now use this table, but no competitive result submission route is connected. Anonymous cookie deletion and cross-device behavior cannot be prevented.

### Server-only Custom Nine completed-result admission caller (staged)

The next `apps/web` service requires an existing, valid challenge-scoped signed attempt cookie and excludes a verified creator or invalid/duplicate creator marker. It reads the completed immutable private ledger row and frozen issued challenge, verifies the signed completed Custom-only progression claims and each exact frozen initials slot, and derives the full nine-at-bat points-v4 score and per-AB awards with `packages/engine`. Only engine-derived summary and awards, plus the server-resolved challenge/browser key, are passed to the #374 atomic database function. That RPC returns only the immutable server-generated attempt UUID as the contribution ID and whether this was a first insert or exact retry.

The transaction is already deployed (hosted migration `20261011153434` versus committed file version `20261011152000`) with service-role-only execute permissions. The service stage adds no new table or public HTTP route and cannot admit old stateless-only play. Creator identity cannot be proven across cookie deletion or alternate devices.

### Private atomic Custom Nine completed-result admission (staged)

The database-only `public.admit_custom_nine_completed_attempt` function requires a completed private ledger row for the exact challenge and browser digest, locks that row to serialize races, and uses its globally unique server-generated `attempt_id` as both the completed-result `submission_id` and nine per-AB `attempt_id` values. The function copies the terminal facts **from the ledger**, not the submitted payload, checks the server-supplied engine summary and nine bounded half-point awards, then inserts one completion plus nine AB observations in a single transaction. Exact retries reread the immutable winner; mismatched scores, incomplete attempts, or partial prior results fail closed, with rollback rather than partial contribution. No new result table or column is required; existing uniqueness constraints suffice for the deterministic attempt UUID.

The function uses `SECURITY INVOKER` and grants `EXECUTE` only to `service_role`; no anonymous/authenticated Data API access, comparisons or HTTP caller is enabled. Creator-cookie validity, signed challenge and credential scope, and engine derivation still belong to the **subsequent Web service**, not this database primitive. Existing stateless Custom hints/receipts remain ineligible.

### Combined stateful Custom Nine scored guess and terminal CAS

The private wrong-guess repository path from #372 is now composed with a separate terminal-only server path through one cookie-bound POST. Each first/second wrong guess commits the current signed token and revision with no terminal fact. Correct/third-strike/Give Up transitions verify HMAC receipts, issued-challenge scope, signed predecessor and successor, expected strike/out/pitch transitions and engine-normalized server facts; they CAS-append exactly one fact at the next pitch. Ninth terminal transitions complete the existing private attempt row. Losing concurrent requests return conflict and no reveal. The result tables are **not** written. No database schema/RLS/grant/migration changes.

### Private Custom Nine incorrect-guess CAS (staged)

A server-only Custom wrong-guess adapter validates the challenge, creator/attempt credential, signed predecessor and existing private active row, asks the current frozen Custom resolver for a guess outcome, and only commits a valid **nonterminal incorrect** signed strike increment using the existing exact revision/old-token CAS. A correct guess, third strike or Give Up requires the separately scoped terminal stage and does **not** update the ledger through this adapter. No new table/column/index/policy or results write is introduced. No HTTP route is exposed yet, to avoid an answer-testing oracle.

### Private monotonic Custom Nine hint transitions

A new stateful attempt hint service conditionally updates the existing private attempt row only when the browser's signed predecessor token equals the currently persisted active token and the server-derived one-hint successor is signed and valid for that challenge/date/ruleset. `advance` still atomically filters the exact attempt UUID, browser digest, revision, old signed token and active status. A zero-row result is a conflict (never another hint or result). Reserved attempt bootstrap includes only hint slots with `slot <= revealedCount` and strips all local pre-signed reveal checkpoints; the legacy stateless Custom routes continue to exist but do not authorize competitive admission. No table, RLS, permission, migration or result write changes.

### Staged challenge-scoped browser attempt reservation

The opt-in Custom POST bootstrap can create the first private attempt row after inspecting the separate creator marker and HMAC-signed random challenge-specific browser cookie. The raw 256-bit nonce + HMAC remains HttpOnly in that browser; the ledger stores only a domain-separated SHA-256 digest of the nonce alongside the immutable challenge ID. The server, not the browser, chooses attempt UUIDs. Returning valid cookies read/resume persisted state, completed attempts cannot reset, and missing-row cookies are invalid. Verified creators receive stateless previews without row contributions. No schema, RLS or role-grant changes; existing stateless Custom hint/resolve routes still bypass this ledger and are **not** competitive admission paths. Browser cookie loss/new-device identity remains out of reach without authentication.

### Private Custom Nine attempt repository (staged)

`apps/web/app/supabaseCustomNineAttemptRepository.ts` provides only server-side `getByKey`, `getOrCreate`, and `advance` operations on `custom_nine_attempt_states`. A strict row codec enforces challenge-specific credential digests, server UUID format, safe monotonically increasing revisions, signed-token text bounds, ordered engine-consistent terminal facts and nine-batter completion. `getOrCreate` uses INSERT then winner SELECT on the composite PK conflict; `advance` uses one UPDATE filtered by exact challenge/digest/attempt UUID, expected revision, expected current token, and active status. No returned row means **conflict**, never success. A returned row is validated against the intended new revision/token/facts; errors are sanitized. No DELETE, upsert or blind overwrite is used.

This code is **not connected to any HTTP route** and does not sign or cryptographically verify progression tokens; a later trusted server gameplay boundary must verify identity, creator marker, HMACs, scoring facts and immutable issued puzzle before calling the adapter. No schema changes or hosted writes occur at this stage. The hosted ledger migration is `20261010235238` even though source is `20261010235500`; preserve/reconcile both identifiers.

## Repository and security

### Supabase DDL auto-RLS helper privilege boundary (issue #481)

Production Supabase has a `postgres`-owned SECURITY DEFINER
`public.rls_auto_enable()` event-trigger function, called by the enabled
`ensure_rls` DDL hook to enable RLS on new public tables. Historically,
PostgreSQL's implicit PUBLIC EXECUTE also gave `anon` and `authenticated`
EXECUTE privileges, despite this not being a normal HTTP-callable RPC.
The scoped privilege-hardening migration
`20261023004439_restrict_rls_auto_enable_execute.sql` conditionally revokes
those default grants after verifying the reviewed helper/trigger identity.
It must not disable or recreate the event trigger, change existing table RLS,
or imply Supabase projects without this helper should acquire one.

This migration is **staged in source, not evidence of a live grant change**.
A matching hosted Supabase staging test, independent review and post-apply
security/DDL verification are required before declaring remediation complete.
See `tasks/plans/rls-event-trigger-execute-hardening.md`.

**Isolated hosted QA rehearsal (November 11):** Recreated the exact current production helper and its enabled event trigger in one rollback-only QA transaction, ran the migration twice, verified `anon`/`authenticated` EXECUTE denied and automatic RLS still enabled for a postgres-owned test table. Separate postflight proved no helper, trigger, table or grant persisted. A deliberately granted, non-owner `authenticated` CREATE case did **not** auto-enable RLS either before or after the migration; that was a preexisting helper limitation, not a revocation regression. Both production and QA currently deny these browser roles CREATE on `public`. This is **not production DDL approval**.

`apps/web/app/supabaseDailyPuzzleRepository.ts` implements the provider-neutral editorial puzzle port.

- Reads support one date and inclusive date ranges.
- Inserts require a revision-zero record.
- Updates filter by date and expected revision.
- No returned row is a conflict.
- Persisted rows are decoded before entering domain logic.
- RLS is enabled with no browser CRUD policy.
- The server service role is constructed only after editor/server authorization.
- Current editor authentication is per-request HTTP Basic over HTTPS through `/admin/auth`.
- Credentials and service-role keys remain server-only.

Completed-result persistence uses a separate provider-neutral port in `packages/daily` plus a server-only Supabase adapter in `apps/web`. The result port deliberately has different semantics from the editorial repository: one atomic first-write-wins insert keyed by `submissionId`, with no overwrite/update path. The provider inserts first and reads the existing winner only after a unique-key conflict; 4B remains responsible for deciding whether that winner is an idempotent retry or an `idempotency_conflict`.

## `daily_completed_results`

One row represents one engine-normalized completed beta game submission.

Fields are:

- `submission_id`: immutable primary/idempotency key supplied by the browser transport contract;
- `schema_version`: currently exactly schema 1;
- stable `puzzle_id`, `puzzle_date`, and `puzzle_number`;
- exact `ruleset_version` / game identity: `points-v3`, `points-v4`, or `classic-inning-v1`;
- ordered `completed_at_bats` JSONB containing the normalized native facts;
- engine-derived `summary` JSONB;
- provider-owned `created_at` receipt timestamp.

The table intentionally stores no account/user identity, answer names, client-trusted total, per-action event stream, or mutable gameplay state. The population index is `(puzzle_date, ruleset_version, puzzle_id)` for later same-puzzle/same-game aggregates.

Persistence/security contract:

- the production creation migration `20260917132147_create_daily_completed_results` is reconciled into source control;
- RLS is enabled and there are no `anon` or `authenticated` policies;
- `service_role` has direct `SELECT` and `INSERT` only after migration `20260918004822_harden_daily_completed_results_privileges`;
- G3A migration `20260925184454_widen_points_v4_result_persistence` first widened exact-version v4 storage under the original inactive integer/signed draft; migration `20260926220726_redefine_points_v4_fractional_scoring` supersedes those v4 bounds before activation by storing at-bat points as exact `numeric(4,1)`, enforcing v3 integer `0..7` and v4 half-step `0..4`, and enforcing completed v4 totals `0..36` in 0.5-point steps;
- G3B migration `20260925193811_widen_points_v4_comparison_reads` first widened the existing service-role comparison functions to v3/v4; migration `20260926220726_redefine_points_v4_fractional_scoring` changes only their point-valued return columns to exact numeric values so v4 half-points survive aggregation, retaining SECURITY INVOKER and explicit function grants;
- there is no provider update, delete, truncate, or upsert path;
- the server-only row codec fails closed on malformed persisted contract rows;
- the Supabase adapter implements the existing atomic `DailyCompletedResultRepository.insertIfAbsent` port and does not validate gameplay or derive summaries.

Writes to this table/adapter use the server completed-game POST boundary. The private admin attempt report also reads persisted results through its server-only adapter. The browser submission/retry client is separate from gameplay persistence and creates a completed-result record only from an eligible genuine completion, reusing the active fresh exact-version points-v3 or points-v4 attempt ID when resolved-AB contribution is active.

## Private admin attempt projection

The admin score grid adds no persisted entity. It reads `daily_at_bat_results` and `daily_completed_results` for one exact date/puzzle/ruleset. Matching attempt/submission IDs join; unrelated IDs are never assumed to identify one person. AB cells carry stored points and receipt times. Missing cells may be derived through the engine from a matching completed record but are marked completion-only, with no invented AB receipt time and no new result write. Received AB point sum and stored completed points are separate fields; disagreements are visible rather than silently repaired. Missing is null, not zero. The corrected October 6 v4 population may show a seed ID pattern label for `legacy_20261006_...` IDs. This is an untrusted client-ID convention, not proof of seeded provenance or a bot detector. Separate database-ordered cursors and bounded joins allow all recorded attempts to be browsed without relying on JavaScript/Postgres collation equivalence. CSV is a private live page export, not durable storage or a snapshot transaction.

The October 6 owner-requested all-HR completion deletion is documented in #309 with restorable facts. It removed only that completed record because no corresponding AB rows existed. The application retains SELECT/INSERT result permissions; no user-facing deletion, exclusion marker or changed immutability contract is introduced.

## Anonymous gameplay state

At launch, ordinary gameplay is client-driven.

The browser persists compatible public state and an opaque signed token. The token authorizes progression but does not own or store the visible point total, baseball display state, answers, or reveal data.

Current browser state includes:

- puzzle identity and public initials;
- ruleset version;
- current at-bat and local UI state;
- point total, maximum, at-bats completed, and completion state;
- baseball runs/hits/outs/bases retained for legacy compatibility and possible alternate display;
- ordered spoiler-safe raw completed-at-bat facts: pitch number, initials, outcome, hints revealed, wrong guesses, and correct/strikeout/Give Up resolution;
- opaque signed progression token.

New public games now use `points-v4`: 4/3/2/1/0.5/0 by reveal depth, no deduction for wrong guesses one and two, third wrong guess/Give Up = 0, and a `0..36` nine-at-bat range in 0.5-point steps. Historical `points-v3` remains 7-minus-hints/wrong-guesses with a 63-point maximum. H2 preserves the historical `initial-baseball:daily:<date>` key for legacy/v1/v2/v3 compatibility but now stores current v4 under `initial-baseball:daily:ruleset:points-v4:<date>:puzzle:<encoded-puzzle-id>`, with the prior date/ruleset key readable for matching puzzle identity. Known other-puzzle fallback values are ignored; unclassifiable values remain present/unusable and cannot create a fresh contributing attempt. Reset clears the scoped value and matching/unidentified fallback while preserving known other-puzzle state, so the mid-puzzle cutover does not consume or overwrite an in-progress v3 save. Journals, locks, completed-result records and comparison populations remain exact-ruleset keyed. V3 uses a 64-slot 0..63 histogram; v4 uses a 73-slot 0..36 histogram in 0.5-point steps. Legacy/v1/v2 remain non-contributing for resolved-AB collection. Compatible `points-v2` saves retain their historical scoring; `points-v1` and legacy sessions likewise remain unchanged.

No Redis, replay cache, durable anonymous server session, or database write per hint/guess is part of the accepted launch model.

## Beta versus permanent Daily identity

The current numbered Dailies are beta sessions. Their puzzle IDs, dates, and numbers remain valid for current beta gameplay and compatibility, but they are not the permanent archive sequence.

Before broad launch, the owner will explicitly choose a launch date. That Pacific date becomes permanent Daily #1 and establishes a new epoch; subsequent Pacific dates increment from it. The launch epoch must be configuration/data owned by the Daily domain rather than inferred from the current beta epoch or scattered through routes/React.

Once issued, a permanent Daily is a frozen historical puzzle identity with an exact ordered lineup. Later generator/profile changes must not mutate that historical lineup. Result and personal-history keys must use stable puzzle identity plus game/ruleset identity; display number or player names are not join keys.

Daily Nine and Classic Inning are distinct games that currently share a lineup. Their saves, completed results, comparison populations, and personal history remain separate. The data model must not require both games to remain enabled or to share a lineup forever.

## Browser-local scorecard answers

Schema 3 accepts an optional `scorecardAnswers` map of pitch number to terminal canonical display name alongside the game state. Missing/malformed values normalize to an empty map; only resolved/pending-terminal slots are retained. Names are not part of shared raw facts, share results, tokens, or future aggregate submissions. Existing saves remain readable with an unavailable-answer placeholder. Reset removes the map with its saved session.

## Future browser-local archive history

The first no-account archive keeps personal completion history on the browser/device. This is user convenience state, not server identity and not the source for global aggregates.

The local history contract should retain, per stable permanent Daily identity plus game/ruleset:

- completion state;
- the user's recorded completed result/summary needed to render archive history;
- enough version information to migrate or reject incompatible local schemas safely;
- no assumption that Daily Nine and Classic completion are interchangeable.

Archive gameplay must use a storage key distinct from the current Daily save so opening an old puzzle cannot overwrite today's in-progress game. A completed archived game should continue to show the user's recorded result on that browser. Replay policy beyond preserving the first recorded completion is intentionally unsettled.

Cross-device history, accounts, and server-side personal profiles are deferred. Anonymous server result rows used for aggregate comparison must not be treated as an account history system.

## Future gameplay profiles

Gameplay profiles are approved future operational data, separate from factual player records.

A profile may store:

- canonical player ID;
- Standard Daily eligibility;
- recognizability/difficulty tier;
- preferred/allowed slots;
- expert-only status;
- manual promotion/exclusion;
- editor reason/notes;
- observed solve summaries or references;
- revision and audit metadata.

The portable contract must be defined before a Supabase migration. A factual data refresh must not overwrite profiles.

## Future saved lineup recipes

A saved recipe may store:

- stable recipe ID, name, and version;
- slot groups;
- factual and gameplay-profile filters;
- repeat and diversity constraints;
- generation method;
- editor/audit metadata;
- active/inactive status.

Recipe evaluation belongs in `packages/daily`. Storage preserves structured inputs; it does not independently interpret them.

A puzzle stores its exact final nine even when a recipe generated the proposal.

## Approved Classic result identity

`classic-inning-v1` is a separate ruleset/game population using the same current beta puzzle lineup identity. Its result contains only faced at-bats, with runs/hits/outs derived from existing runner rules. Default `points-v4` is Daily Nine; `points-v3` and `points-v2` remain isolated compatibility populations. Both beta games may be played; submissions and aggregates must isolate rulesets/games. Shared lineup identity is not a requirement of the future permanent model.

## Completed-game result contract and persistence boundary

Aggregate comparison will add at most one compact idempotent submission per completed game.

The implemented schema-1 `DailyCompletedResultSubmission` preserves:

- stable puzzle identity;
- ruleset/game identity;
- ordered native at-bat facts for every faced slot (nine for Daily Nine; only reached slots for Classic);
- outcome;
- hints revealed;
- wrong guesses;
- correct, K, or Give Up resolution;
- anonymous client-generated idempotency ID (`submissionId`, 1–128 ASCII letters, digits, underscores, or hyphens, preserved exactly; a UUID is accepted).

Exact transport fields are `schemaVersion`, `submissionId`, `puzzleId`, `puzzleDate`, `puzzleNumber`, `rulesetVersion`, and `completedAtBats`. Portable schema-1 validation accepts `points-v3`, `points-v4`, and `classic-inning-v1`. The ruleset identifies the game independently of the puzzle ID; neither game requires the other game or its lineup to exist. Server-only Supabase storage, server result-write preflights and comparison-provider reads support exact-version v4, including the finalized half-point contract. The completed-result server boundary accepts v3/v4/Classic and the resolved-AB boundary accepts v3/v4; ordinary browser submission creation/delivery and public comparison HTTP/browser acceptance support exact-version points-v3/points-v4 after H3-H4; Classic completed-result delivery remains separate.

`DailyCompletedResult` adds the engine-derived, ruleset-specific `summary`. Both v3 and v4 Daily Nine results have points/maximum, completed/total at-bats, completion, and strikeouts, with their exact ruleset retained; Classic has runs/hits/outs/strikeouts, completion, and completed/total at-bats. Client totals and unknown fields are discarded, not persisted as authority. No completion/receipt timestamp is created by the engine; server receipt metadata belongs to the provider boundary.

`validateDailyCompletedResult` owns portable validation/summary derivation; its requirements and consistency-only threat boundary are in `docs/spec/engine.md`. The repository/service consumes only this normalized validated/derived record; it does not re-run scoring, completion, or puzzle validation.

`DailyCompletedResultRepository` and `createDailyCompletedResultService` implement step 4B in `packages/daily`:

- `insertIfAbsent(result)` is the sole repository write primitive;
- `submissionId` is the atomic first-write-wins key;
- provider implementations must never overwrite an existing record for that ID;
- a new ID returns the inserted complete normalized result;
- an existing ID returns the already-stored complete normalized result;
- the service compares every normalized contract field, including ordered raw at-bat facts and the derived summary;
- same ID plus the same normalized result returns the existing result as an idempotent retry;
- same ID plus any different normalized result returns `idempotency_conflict` and leaves the stored record unchanged.

The repository contract is intentionally one atomic operation rather than `get` followed by `save`, so a later provider can make concurrent retries race-safe. The service retains the full result/raw facts rather than reducing persistence input to display totals. Exact implementation scope: `tasks/plans/completed-result-repository.md`.

The relational `daily_completed_results` table plus server-only Supabase row codec/repository adapter are implemented as the provider portion of 4C. The completed-game POST API validates against the authoritative public puzzle through engine 4A and stores through 4B/provider. The browser submission client stores a separate local record keyed by stable puzzle identity plus exact ruleset/game. The record contains the exact schema-1 submission payload, one stable client-generated ID, and local `pending`/`submitted`/`conflict`/`rejected` status. It is written before network I/O; every retry reuses the exact stored payload so replay changes cannot reuse an ID with different facts. The client can retry an existing pending record without creating a new one. Native activation uses hydration-only provenance without changing the persisted gameplay-save schema. A current compatible session with explicit native facts may create one delivery record when it genuinely completes. An already-completed restored save with no delivery record does not create one retroactively. Existing pending delivery records can retry after hydration. Legacy facts reconstructed from old local pitch lines remain compatibility display data and are never used to create a new aggregate submission. There are no per-action writes.

Comparison populations are always scoped to stable puzzle identity plus exact ruleset/game identity. Daily Nine and Classic never share an aggregate population. `points-v1`, `points-v2`, `points-v3`, and any persisted `points-v4` results remain separate populations. Raw facts are retained so aggregates can be recalculated as presentation evolves.

Implemented provider entity: `daily_at_bat_results`, one immutable observation per attempt + stable puzzle + exact ruleset + slot. It stores normalized native terminal facts, server/engine-derived awarded points and receipt time; the browser does not supply authoritative points. First-write-wins identical retries return existing and differing facts conflict. Server-only `SELECT`/`INSERT`, RLS, schema/index details and hosted atomicity verification are recorded below. Browser collection is active and production-proven for eligible fresh points-v3 runs.

AB comparisons aggregate these independent observations, including partial games, using `resolvedAtBatCount`. Portable Daily comparison normalization is exact-version for `points-v3` and `points-v4`: it validates AB count/sum pairs against the engine-owned per-AB range and score step, derives null-or-average points, converts completed score/count buckets into a ruleset-step histogram, and owns strict-lower finishers semantics. V3 remains a 64-entry 0–63 histogram; v4 is a 73-entry histogram where index 0 represents 0, index 1 represents 0.5, and index 72 represents 36. Ties remain in the denominator and are not counted as beaten. The comparison repository/service read port and two server-only aggregate RPCs support exact-version points-v3/points-v4 populations. The RPCs remain SECURITY INVOKER and executable only by service_role; the September 26 migration changes their point-valued returns to exact numeric values without adding public function access or returning raw anonymous population rows to Node. The provider decoder accepts safe half-point sums/scores while counts remain safe integers, and Daily still validates values against the engine-owned exact-version ranges and steps. The shared HTTP/browser comparison contract accepts exact-version points-v3 and points-v4 after H4. Freshness/cache metadata remains web/API-owned. No equality or monotonic-slot-count invariant is valid across AB slots or completed games. SQL may aggregate persisted engine-derived points but must not implement scoring. Do not backfill completed records into AB observations. Classic remains a separate population with baseball-native measures.

New contributing runs establish anonymous identity before the first AB and should reuse it for completion without changing existing pending schema-1 payloads. Old saves without new provenance remain completion-only under existing eligibility; no synthetic historical ABs. Delivery acknowledgments are independent of optional comparison reads. Comparison contract: `tasks/plans/resolved-at-bat-comparison.md`; full identity/reset/multiple-tab architecture: `tasks/plans/resolved-at-bat-browser-lifecycle.md`.

Do not reuse inactive legacy attempt/result tables by default and do not introduce per-hint/per-guess writes.

## Inactive legacy scaffold

The original migration's database-player, original Daily, attempt/result, social, and head-to-head tables remain inactive and non-authoritative. Cleanup or migration requires a separate dependency-aware decision.

## Portable resolved-at-bat observations (4D foundation)

`DailyAtBatResultSubmission` schema 1 carries attemptId, exact puzzle ID/date/number, an exact accepted Daily Nine ruleset (`points-v3` or `points-v4`), and one native `atBat`. `validateDailyAtBatResult` binds that observation to caller-supplied authoritative puzzle/ruleset context, validates terminal facts through the same engine normalizer used for completed games, and derives `awardedPoints` using the exact version's `getDailyAtBatPoints` rule. It accepts any isolated slot 1–9 without requiring earlier delivery or game completion. Classic and compatibility points rulesets are not accepted by this contract. The G3A Supabase provider/constraints and H1 server write preflight accept points-v3 and points-v4 exact-version observations; the browser journal/outbox producer accepts exact-version points-v3 and points-v4 after H3.

Normalization copies only approved fields and discards client scores, answers and timestamps. This validates internal consistency, not honest play, unique people or coherent multi-tab attempts. Idempotency and browser identity enforcement belong to subsequent layers. No repository, table, endpoint or collection activation is added here. Scope: `tasks/plans/resolved-at-bat-contract.md`; the replacement comparison roadmap is PR #175.

## Portable resolved-AB repository/service

`DailyAtBatResultRepository.insertIfAbsent` and `createDailyAtBatResultService` in `packages/daily` consume already engine-normalized AB results. The provider must atomically insert or return the first stored record, never overwrite. The unique key is `(attemptId, puzzleId, rulesetVersion, pitchNumber)`; stable puzzle ID includes version. Date, number and schema version are compared payload metadata, not additional uniqueness dimensions that could permit double counting.

Same key and all equal normalized fields return `existing`; changed native facts, derived points or metadata return `idempotency_conflict` containing only the incoming key. A provider returning a different key or claiming insertion of a different result throws a contract error. Provider failures propagate for the future transport's retry mapping. Different slots and populations are independent; neither AB order nor completion records are required. This is not a multi-tab run-coherence guarantee.

Scope: `tasks/plans/resolved-at-bat-repository.md`. This portable layer itself has no Supabase dependency. Receipt metadata and comparison-read status are not immutable AB facts.

## Resolved-AB Supabase provider

`public.daily_at_bat_results` stores one flat engine-normalized points-v3 or points-v4 terminal observation per row. It includes attempt and puzzle identity, schema/ruleset, pitch number/initials, outcome, hints, wrong guesses, resolution, engine-derived awarded points, and provider-owned `created_at`. It stores no answer name, search text, wrong-answer identity, IP/account identity, client score, or per-action event stream.

Persistence/security contract:

- migration `20260918185110_create_daily_at_bat_results` is applied and reconciled with source;
- G3A migration `20260925184454_widen_points_v4_result_persistence` widens the exact-version ruleset/awarded-point checks while preserving the same table/key/index/privilege shape;
- composite primary key `(attempt_id, puzzle_id, ruleset_version, pitch_number)` makes the observation first-write-wins without letting date, number or schema version create duplicates;
- population index `(puzzle_id, ruleset_version, pitch_number) INCLUDE (awarded_points)` supports later exact count/average reads without defining comparison semantics here;
- RLS is enabled with no policies; `anon` and `authenticated` have no direct access; `service_role` has `SELECT, INSERT` only;
- the server-only row codec fails closed on malformed persisted rows;
- the adapter inserts first, reads the existing winner by the complete key only after PostgreSQL `23505`, and has no update/upsert path;
- SQL constrains contract shape and value ranges but does not duplicate engine outcome consistency or scoring formulas.

Hosted verification used two simultaneous disposable same-key inserts with differing normalized payloads. Exactly one row won; cleanup returned the table to zero rows. This proves the database uniqueness primitive, not coherent browser attempt ownership. `POST /api/daily/at-bats` composes authoritative puzzle lookup, engine normalization/point derivation, Daily idempotency and this provider; browser 6D now invokes it asynchronously after successful owner gameplay persistence and immutable journal freeze. Scope: `tasks/plans/resolved-at-bat-supabase-provider.md` and `tasks/plans/resolved-at-bat-submission-api.md`.

The approved browser lifecycle adds no server table. Browser 6A defines the version-1 local attempt journal/outbox; 6B defines ephemeral exclusive-lock authority and generation fencing; 6C defines gameplay contribution eligibility; 6D activates delivery without changing that persisted schema. A successful owner gameplay save is the prerequisite for freezing native terminal facts into immutable schema-1 AB submissions. Newly frozen slots may then POST asynchronously, and pending exact payloads retry after ownership/hydration. Conflict/rejection retires the journal under 6A semantics; stale/unavailable delivery also disables the current local contribution session. The browser never backfills observations from saved gameplay after an interrupted save-before-freeze edge. For new exact-version points-v3 or points-v4 completed-result records, the active journal `attemptId` is supplied as the completed-result `submissionId`; if a completed-result browser record already exists, its frozen ID/payload/status remains authoritative and ignores the preferred attempt ID. Legacy/completion-only and Classic creation keep independent IDs. Existing completed-result retry records remain unchanged. Classic, legacy/v1/v2 compatibility sessions, and unsupported browsers send no resolved ABs. Production collection is verified by the separate 6D deployment/browser/database proof: current-browser owner/follower/takeover, one nine-AB run with attempt/completion ID equality, physical Safari restore, exact cleanup and clean route runtime scans. Scope: `tasks/plans/resolved-at-bat-browser-outbox.md`, `tasks/plans/resolved-at-bat-browser-ownership.md`, `tasks/plans/resolved-at-bat-browser-gameplay-lifecycle.md`, `tasks/plans/resolved-at-bat-browser-6d.md`, and `tasks/plans/resolved-at-bat-browser-lifecycle.md`.

## Custom v2 completion display identity (additive source stage, #528)

A separate append-only `public.custom_lineup_v2_completion_displays` row may exist only for a previously admitted Custom v2 completed result. Its primary key `submission_id` references `custom_nine_completed_results.submission_id` and therefore inherits the exact immutable challenge/result identity; it does not duplicate or accept a caller-controlled `challenge_id`. Fields are `display_mode` (`named` or `anonymous`), nullable `display_name`, and `created_at`. Anonymous rows must store a null name. The name is unverified presentation text, not account identity, ownership proof or scoring authority. Public leaderboard readers must join accepted results and avoid selecting/displaying names for Anonymous rows.

The service-role-only, `SECURITY DEFINER` function `record_custom_lineup_v2_completion_display(challenge_id, browser_key_digest, mode, name)` derives submission identity from the exact, challenge-scoped private first-attempt ledger row. It locks that row, denies creator-seen/unfinished attempts, and requires a matching atomic completion, **all N matching per-batter score rows**, and a summary point total equal to the sum of their awarded points before inserting a display. Exact retries return `created=false`; a different name or mode cannot overwrite the first choice. This shares the creator-marker/admission lock for race safety. The table has RLS on, no policies, no browser privileges and **no service-role direct INSERT/UPDATE/DELETE grant**. The `SECURITY DEFINER` function is executable only by `service_role`; its narrowly scoped, fully qualified SQL enforces attempt-lock/score eligibility before any write. This closes a direct service-role INSERT path that would otherwise bypass that eligibility contract. There is no public HTTP route or activation in this source stage.

SQL constrains trimmed plain-text names and refuses control characters, long text and disclosure of names in Anonymous mode. The future server caller must **also** apply the existing `parseCompletionDisplayName` JS 1–32 UTF-16-code-unit contract, verify the signed first-attempt browser cookie and never accept a client-selected submission ID. Authenticated nicknames require a separate authoritative account/profile binding; this table does not infer identity from OAuth claims. The rollback-only QA test is `supabase/tests/custom_v2_completion_displays.sql`. The migration remains **unapplied** until reviewed production-shaped isolated rehearsal and separately authorized release.

### Service-only exact-browser Custom completion display readback (#528)

A separate `SECURITY INVOKER` function `read_custom_lineup_v2_completion_display(challenge_id, browser_key_digest)` allows `service_role` only. It locks the same exact first-attempt row as completion admission, first-write display and creator exclusion, returning zero rows for unfinished, foreign, unadmitted, creator-excluded or missing choices. Named results return only plain text mode/name; Anonymous returns null name. It verifies all N exact terminal at-bat rows **and the completed summary-point total equal to their awarded-point sum**, mirroring the writer's stronger gate even after privileged score corruption. It never accepts or returns a client-chosen submission ID, score, hint, player identity or credential. This is source-only, not a browser endpoint, public read, or production migration. The rollback-only SQL fixture covers cross-browser isolation, creator exclusion, Anonymous nullness and mismatched-score readback denial.

### Internal signed Custom completion display readback service (#528)

`createServerCustomV2CompletionDisplayReadService` checks the exact-true `CUSTOM_V2_COMPLETION_DISPLAY_ENABLED` switch and independently verifies challenge-scoped signed first-attempt browser credentials plus sticky creator marker before invoking the private `read_custom_lineup_v2_completion_display` RPC. The service returns only `not_set` or a strictly decoded `named` string/`anonymous` null choice, with no score or result ID; missing/foreign/creator credentials fail closed, and all provider anomalies are redacted. The SQL reader remains authoritative for attempt-lock, complete N-row score, summary-point parity and creator exclusion. This module is not an HTTP endpoint, client identity authority, leaderboard reader or production release.

### Signed Custom v2 completion display write service (#528)

The server-only `createServerCustomV2CompletionDisplayService` accepts a named 1–32 UTF-16-character plain-text label or an explicit Anonymous choice only when `CUSTOM_V2_COMPLETION_DISPLAY_ENABLED` is exactly `true`. The browser credential must be a valid challenge-scoped signed first-attempt cookie with no sticky creator marker; malformed, duplicate, foreign and v1 credentials fail closed. The `createSupabaseCustomV2CompletionDisplayRepository` service-role port transmits only exact challenge ID, signed-browser digest and normalized display choice to `record_custom_lineup_v2_completion_display`. The SQL writer atomically establishes first-write-wins identity only for the server-admitted result. It returns created/existing status without exposing score, result ID, clues or private DB errors. No HTTP/UI, account nickname or production activation is added here.

### Private player profile settings (#477, default-off candidate)

**Dec 28 · staged #815 addition to the original profile below.** account_profiles.creator_key is a unique non-null random UUID generated independently per profile, including existing rows. Only the profile's current public listings may project this key. Never return account_id, use the key for authorization or resolve profiles by name. Normal preference upserts omit the key and preserve it. An account deletion cascades as before. No username history, lookup table, new profile grants or RLS changes. See [owner decision and boundaries](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8154410466).

The column default generates a value per row and can rewrite this small table. Check current size, browser denial and lock availability before production. Abort on contention. Use a single migration transaction. Roll back consumers to the existing snapshot first and retain assigned keys so shared URLs survive. Revoke the new function separately only with authorization.

`public.account_profiles` has one row per verified Auth UUID (primary key/FK to `auth.users`, cascade on account deletion), a nullable voluntary display alias, independent non-null Anonymous preference (default false), and update time. An absent row means no alias and default preference; reads do not create rows. The alias uses the existing 1–32 JS-code-unit display-name contract and a bounded SQL plain-text constraint. Nicknames need not be unique, are never identity/authorization, and are not inferred from provider email. RLS enabled; no PUBLIC/anon/authenticated grants or policy, trusted service role select/insert/update only. All application access derives the UUID from server-verified Auth and atomically upserts the two preferences. Full saves are last-write-wins; no score facts or result ownership change. No public profile/discoverability or history visibility setting is introduced. Future public leaderboard projection must independently respect Anonymous/no alias, exact result association and eligibility; no projection exists in this slice. Per-lineup Custom creator aliases remain independent. Migration and activation require isolated acceptance and explicit production approval.
