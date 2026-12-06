# Public Daily editorial runtime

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

## Forward permanent release

December 6 is the library policy boundary. An elapsed date without an authentic receipt stays unverified. Never synthesize one. The deployment setting ORIGINAL_PRIMARY_REQUIRED_FROM is the first provisioned Pacific release date, inclusive. Leave it absent until approved. It requires ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED=true. Use ORIGINAL_PRIMARY_EDITOR_SEAL_ENABLED=true for authenticated approval.

Scheduling prepares an editable lineup. Review its roster in the editor and confirm permanent release once. The existing endpoint checks the displayed revision, exact identity and snapshot digest against fresh materialization. The atomic RPC locks the receipt and marker. Reload review to verify after interruption. A sealed scheduled row opens automatically on its date. No publish job or copy is needed. Bulk scheduling alone does not authorize locking. Check every scheduled date before rollout and after batch changes.

From the configured date, an absent, invalid or unmarked primary is unavailable, including deterministic fallback. This can take Home offline if an editor misses approval. Never deploy enforcement until the upcoming horizon is verified. Earlier links and results retain their own identities. Automatic beta rollover skips covered dates. Named editions retain their existing independent publication path.

In isolated QA verify authenticated stale rejection, interrupted retry, exact clues, shared scoring and rollover. Before production obtain approval for locks and enforcement separately. For incidents keep authoritative reads and the cutoff in place, disable editor writes and revert to a compatible enforcing build. Never delete receipts, shift the date past a missing lock or serve regenerated content. Before enforcement starts an unused rollout can be withdrawn while retaining authoritative reads for all existing locks.
