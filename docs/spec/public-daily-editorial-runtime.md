# Public Daily editorial runtime

## Prepared original-primary release (December 8 owner decision, staged)

This supersedes the scheduler/first-play release design below for the next forward cutover. Store complete private clue content, identity and ruleset atomically on the scheduled editorial tuple with its approved revision; the database stamps preparation time. Before the Pacific release date, future revisions may replace the payload; on and after that date the prepared tuple is immutable. An explicit owner-controlled prepared policy mode shares the existing prospective cutoff and date fence; the old release receipt insertion is rejected for prepared-mode dates. A coherent released read includes the tuple and policy; no release write occurs on the player path. Existing advance/release receipts stay immutable and separately interpretable. For covered scheduled rows, missing/mismatched prepared content is unavailable, not deterministic fallback. Catalog reads metadata only and admits exact prepared IDs only after date eligibility. Exact replay uses the same signed gameplay and points-v4 cohorts. No retroactive preparation or fabricated history. See [decision](https://github.com/kastnerjon/initial-baseball/issues/657#issuecomment-7538369886); the editor, batch approval and authoritative gameplay paths are integrated in source; protected QA and production activation remain pending. Existing inactive release mode remains supported until a separately reviewed prospective cutover.

For cutover, install both migrations with the policy inactive first. A build configured for a future prepared cutoff may serve the existing primary and marked replays while the migrated reader explicitly reports an inactive policy and both the app and database Pacific dates precede the cutoff. This lets the prepared build take traffic before the database switches. Verify the current primary and Discover on that build before pairing the database mode and cutoff. Keep editorial preparation paused until the settings match. Once paired, schedule the approved horizon and verify the private prepared revisions before the first covered day. At the cutoff or later both readers require an exact match. Recover on the same public domain with a prepared-aware build using the same active policy and existing signing configuration.

Status: Implemented contract
Last updated: 2026-11-05

## Purpose

This document describes the legacy primary reader. For new official editions the approved [multi-Daily plan](../../tasks/plans/multiple-official-dailies.md) requires explicit puzzle-ID lookup and private single-hint delivery.

Define how the public Daily game chooses its nine answers when editorial records coexist with deterministic generation. This policy is portable Daily behavior; persistence and HTTP composition remain adapters.

## Ownership

`packages/daily` owns public eligibility and editorial selection identity. `apps/web` reads the provider-neutral `DailyPuzzleRepository`, joins approved canonical IDs to reviewed baseball data, constructs the existing `DailyPuzzle`, and transports only spoiler-safe public state. Supabase stores records but does not decide which lifecycle states are public.

## Selection rules

1. Dates before the lineup-quality launch date `2026-07-22` always use the legacy deterministic selector and historical override path. Editorial rows cannot rewrite those answers.
2. On or after launch, a `scheduled` or `published` record supplies the public canonical player IDs in slot order. Scheduled is already editorially approved; published remains the explicit immutable publication milestone.
3. A missing record, a date-mismatched record, or a `draft` record uses the deterministic quality-selector fallback.
4. An `archived` record does not fall back to a newly generated answer. Public replay fails closed until an explicit archived-history or versioning policy is adopted.
5. An approved record referencing an unavailable canonical player fails closed. The adapter does not substitute another player.

## Puzzle identity and active tokens

Deterministic fallback retains the established `daily-{date}` ID. An editorial puzzle receives an opaque stable ID derived from the date and the ordered canonical selection.

This prevents a progression token issued for fallback from silently switching to a later approved editorial lineup. The same ordered lineup keeps the same identity when it moves from scheduled to published. Any ordered selection change produces a different identity, so an old token is rejected instead of being graded against different answers. This also isolates a bounded same-day correction of an already scheduled lineup: the corrected ordered selection receives a new puzzle ID, while results already recorded against the mistaken lineup remain attached to its old ID instead of being mixed into the corrected population. Browser state tied to the old puzzle ID is intentionally incompatible after refresh. The fingerprint exposes no canonical IDs or answer data.

## Security and transport

The repository client and service-role credentials are server-only. The public puzzle projection contains identity, initials and hint configuration. Current bootstrap and progression responses additionally send active-pitch hint values and signed checkpoints to allow instant local reveals. Removing unrevealed hint values from those responses is an explicit multi-edition release gate.

Hint and resolution requests verify the progression token, reload the same date through the server puzzle source, and check puzzle identity. The singular hint action returns one hint; the bulk hints endpoint and successor-pitch responses can carry the active batter’s bundle. The move to an asynchronous repository-backed source does not change scoring, runner advancement, browser persistence, or progression claims.

## Configuration behavior

When both `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are absent, the public runtime retains deterministic fallback so local development and non-hosted builds continue to work. Partial Supabase configuration fails through the existing strict server-client validation rather than silently disabling editorial reads.

## Explicit exclusions

This contract does not add automatic publication, cron jobs, published-puzzle correction/versioning, archived replay, legacy-table migration, public UI changes, or browser access to Supabase. Same-day correction is limited to an explicit editorial action while the current record is still `scheduled`; `published` and `archived` records remain immutable.


## Opt-in authoritative original-primary reader (source candidate)

After the original-primary sealing migration (#728), the additive synchronization migration introduces a date-scoped transaction fence over every editorial insert, update and delete, including absent rows and both keys of a date move. A VOLATILE service-only READ COMMITTED RPC waits for a shared date lock, observes Pacific wall-clock time after acquiring it, and uses a separate fresh snapshot to join the editorial tuple to its **marked** receipt. It rejects future dates and bounds lock waits. Writers use a nonblocking exclusive transaction lock to avoid tuple/advisory lock inversion; contention is a retryable conflict. The guard rejects released date deletion/movement and stale future-write intent. Existing explicit same-day draft reset/schedule and scheduled correction remain supported on unsealed rows; the trusted action date and statement date must be current. Legacy publish/archive transitions with unchanged content remain available. The fence does not replace editorial authorization.

The server-only exact-true `ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED` flag is OFF by default and requires both reviewed migrations. When enabled, the primary runtime bypasses date-only materialization caching and the shared Today page enters request-time rendering before bootstrap, opting `/` and `/classic` out of the Full Route Cache. Flag-off ISR remains unchanged; each existing server-side gameplay operation reads the coherent state once, with no new browser call or hint interaction. An unmarked row still uses the existing selection policy. A marked released scheduled/published row requires canonical receipt identity, exact ordered roster, ruleset/number, issuance date and revision relation; malformed/missing marked content or a provider failure fails closed rather than regenerating or falling back. Archived rows remain unavailable on this legacy path pending separately reviewed exact-ID replay. Today's bootstrap checks the date again after the read and retries once if it crossed Pacific midnight. Historical signed requests keep their original date.

No new seal caller or historical admission is introduced. Natural hosted rollover, measured server response latency, protected browser acceptance and separately approved production activation remain release gates.

## Explicit editor seal

After the two reviewed database migrations, the separate default-OFF editor
seal command requires the authoritative-reader flag and explicit digest-bound
approval of a future scheduled primary. It reuses the same canonical builder
as the current primary and atomically marks its immutable receipt; ordinary
scheduling remains unsealed unless explicitly approved. The command returns
metadata only, never clues. Existing marked receipts support exact retry without
rematerialization. No new browser gameplay call, latency-path change, hint policy,
scoring, or historical admission is introduced. The Archive replay path and
natural Pacific rollover acceptance remain separate gates. See [API](api.md#explicit-original-primary-sealing-private-default-off).

## Exact original-primary Archive replay (default OFF)

The independent `ORIGINAL_PRIMARY_ARCHIVE_REPLAY_ENABLED=true` flag requires
all existing Archive flags and the authoritative original-primary reader. The
past-date catalog selects only metadata through the explicit editorial marker
FK, never clues or selections. Marked scheduled primaries enter the historical
catalog after Pacific release rollover; published unmarked primaries remain
metadata-only. Archived editorial rows retain the existing unavailable policy.
The exact `/archive/original/{date}/{puzzleId}` route validates both Pacific
clocks, the coherent marked receipt, original identity, roster, revision and
points-v4 ruleset before creating the shared gameplay bootstrap. It does not
use the staged receipt or deterministic fallback. Existing primary storage,
progression, result and comparison cohorts remain unchanged, and replay shares
its permanent exact path. Beta and secondary editions keep their identities.
Historical backfill, Today's permanent share link and physical/hosted replay
acceptance are not implied by this source slice. No production activation.

## Forward permanent release (default-inactive draft candidate)

December 6 is the library policy boundary. Never synthesize a receipt for an elapsed, unverified date. The inclusive deployment setting `ORIGINAL_PRIMARY_REQUIRED_FROM` stays absent until reviewed rollout is authorized and requires the authoritative reader. The database cutoff must agree with the application cutoff; reject any mismatch rather than weakening admission.

Scheduling prepares an approved lineup that remains editable until its Pacific release date. No separate manual lock or digest confirmation is required. At release the existing scheduled job must materialize the approved exact roster, clues, rules and identity, and commit the immutable receipt and marker atomically. First-play recovery uses the same idempotent release service if the job has not completed. Only the database may authorize the boundary: under the date fence, reject future issuance and post-midnight content changes, including a transaction held across the boundary, new inserts, deletes and date moves. Preserve legacy behavior outside the configured boundary and retain explicit earlier seals. A missing or draft source is not permission to fabricate a receipt. A stale or ambiguous operation must reconcile the immutable readback; never serve an unverified materialization. Do not expose clues or new credentials.

From the configured date, the player path requires a verified exact receipt and must not fall back or create a second beta population. No extra browser hint calls or score-cohort changes. The scheduler and first-play path must converge under concurrency, fail closed on a missing or corrupt receipt, and avoid mutation after an already verified receipt. Earlier links and scores retain their identity. Named editions keep their existing independent publication path.

The draft migration adds an owner-only singleton policy (NULL disables it), an explicit receipt issuance mode, a service-only current-date CAS RPC and immediate plus deferred editorial content guards. The date-scoped advisory lock serializes first-play, rollover and editorial writes; receipt and marker commit together. The deferred check revalidates the date at commit for ordinary PostgREST transactions, not arbitrary trusted SQL clients that can force constraints early. The server verifies the database cutoff against the deployment setting, materializes only today's approved scheduled row, reconciles the marked receipt after an ambiguous response, and never regenerates a covered elapsed day. Advance seals remain readable but cannot be newly created for governed dates. Never configure the policy until a compatible enforcing build is deployed and the future boundary is coordinated; no new release-mode receipt is created after its own Pacific day. Verify before marking ready: held writer across Pacific midnight, before/after date and DST boundaries, stale CAS, concurrent scheduler and first play, response loss, invalid and missing sources, ACL/RLS, exact replay and score isolation, legacy behavior, and rollback in disposable PostgreSQL then protected isolated QA. Obtain separate production migration and activation authorization; never pre-lock December 7–12 or modify past results.

### Activation and rollback gate

The active policy is supported ONLY with an authoritative-reader deployment. The legacy cached/ISR reader cannot detect a policy change on every request, and pre-migration deployments cannot understand release receipts. Before setting a future cutoff, verify every production-serving domain, rollback candidate and background caller is on an exact reviewed compatible build with authoritative reads and the same cutoff; retire or protect older deployment URLs, disable automatic promotion of stale builds, and prove direct access to obsolete serving deployments is denied. No activation if any legacy serving path remains. Verify the future horizon is scheduled and unmarked, and that no covered beta or staged advance receipts exist, under the owner-controlled policy transaction. While active, never roll back to a flag-off or older build or clear/move the cutoff; rollback only to an enforcing compatible build. The beta insert trigger independently denies covered issuance even from older callers. Application beta operations verify cutoff before materialization; a missing RPC is tolerated only with an absent application cutoff for the prior schema. Governed unmarked rows cannot be manually published. Marked publication/archive audit transitions do not issue a beta. The metadata-only catalog admits explicit same-day release receipts.

The edit linearization point is the last deferred clock check under the transaction date lock, not WAL visibility. A transaction passing the final check just before midnight can become visible just after; the reader waits for commit/rollback and seals the resulting coherent revision. A transaction reaching the final check after midnight is rejected. This is not a strict physical commit-time cutoff. Actual held-writer midnight and scheduler/first-play proof in protected QA remain blocking; no production activation until independently accepted. The release transaction locks the policy row through commit.
