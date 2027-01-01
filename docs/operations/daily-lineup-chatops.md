# Daily lineup ChatOps

## Isolated QA readiness (#788)

At session startup and immediately before protected transfer, independently verify the protected QA branch commit, exact READY Preview deployment and isolated database binding. Use the existing QA operator, never production. Run `scripts/qa-official-readiness-capabilities.sql` first; stop if any capability is absent/unverified. Then run `scripts/qa-official-readiness-calendar.sql`; both probes emit only scalar observations.

Prepare private JSON with `capabilities` and `calendar` equal to the single SQL row objects (not the connector wrapper), and `binding` containing the actual observed `databaseProject`, `supabaseUrl`, `vercelProject`, `branch`, `target` (preview), `head` (actual deployment commit), `expectedHead` (independently verified protected branch commit), `deploymentId`, `deploymentState`, `observed_at` (ISO timestamp of binding check), `releaseMode`, `requiredFrom`, and `flags` (six required exact string values named in evaluator). Optionally include `expectedFeatured` and the corresponding exact ticker flag. Verify effective branch-only settings and actual serving deployment separately; never substitute current mutable settings for immutable deployment evidence or guess masked values. Unknown or stale evidence is HOLD. Do not export credentials or commit observations.

For masked boolean settings, an exact positive serving-behavior proof is acceptable only when the exact deployment source establishes the required value as a necessary condition, with no fallback. For the two original-primary read/replay flags, inspect `serverOfficialDailyArchiveSection.ts`, `originalPrimaryReadAvailability.ts`, `serverOriginalPrimaryReplay.ts` and the replay page at the serving commit. A fresh protected ordinary GET of a known past prepared QA replay must return HTTP 200 with its exact original-primary admission, puzzle ID/date and original play-mode markers on the actual main element. This implies both flags are exactly `true`; record the proof, not the secret value. Do not infer a flag from generic 200, stale content, unrelated behavior, or variable presence. For readable branch-only settings, confirm exact scope/value and that the observed settings predate the serving build. Confirm branch head, deployment and protected alias agree. A normal Vercel Git Preview may have null provider target; establish Preview from its protected nonproduction branch/deployment and normalize to `preview` in the observation.

Run `node scripts/qa-official-readiness.mjs < private-observation.json` within five minutes. READY (0) means at least 14 consecutive prepared dates including today. Target today plus 30 future dates. REPLENISH (2) means fewer than 14 contiguous days, but today is valid. Prepare prospective gaps through the established QA-only batch ticket operator; verify exact receipts, then rerun to 31 days. HOLD (1) means current date or verification is invalid/unverified; never backdate, overwrite valid fixtures, or bypass guards. Re-observe after Pacific midnight. Report first gap and repair in #788. This is a conservative readiness diagnostic, not proof of full admission or deployment authorization. No new scheduler, credential, production write, or hidden-answer check change.

### Protected trusted-main account gameplay acceptance
The already-approved Preview-only GitHub OIDC workflow `qa-hosted-account-candidate.yml` supports three bounded owner commands on #477: the existing draft regression `/qa-account-candidate SHA dpl_ID`; `/qa-account-candidate SHA dpl_ID readiness daily-YYYY-MM-DD-editorial-xxxxxxxx` (exact past prepared replay, no hydration or gameplay, actual main admission markers only); and `/qa-account-candidate SHA dpl_ID gameplay daily-YYYY-MM-DD-editorial-xxxxxxxx` (today's exact isolated Primary). No supplied URL or arbitrary command, candidate checkout, access-policy change, production credentials, or secret export. The same branch-restricted Environment, exact owner/workflow claims, fixed protected origin and database, same-origin routing, isolated QA concurrency queue and pre/post binding apply. The readiness probe must be reconciled with fresh SQL calendar/capabilities and independently observed alias/branch/config, then the readiness evaluator; it alone does not authorize transfer. Gameplay uses run-scoped synthetic QA accounts and one immutable issued Custom fixture only, leaving the isolated immutable receipts intact. Record actual results and OIDC-proxied click-to-reveal p50/p95; physical-device acceptance and a representative production-path latency comparison remain separate. Do not describe a failure or partial run as acceptance. No run against production. Require independently reviewed trusted-main runner and exact full CI before its first secret-bearing execution.

### Protected creator retirement

After independent review and full CI on trusted main, verify #788, the exact protected branch, alias, successful deployment status, isolated schema, and QA-only read and write switches for the serving build. On #477 use `/qa-account-candidate SHA dpl_ID retirement daily-YYYY-MM-DD-editorial-xxxxxxxx` with today's exact isolated primary ID. Keep the existing owner guard, OIDC, concurrency, protected origin, synthetic identities and fixed QA database. No supplied Custom target, credentials or candidate code in the runner.

The run issues and verifies its own new fixture, lists and unlists it, then retires it with a dropped response and a retry. Verify an account switch with the dialog open and a stale publish request are rejected. Check private and public lists, blocked links and creator preview, the existing guest credential, second-device Resume, completion and scorecard. Preserve the synthetic issuance and marker. On failure confirm the fixture is no longer public. Recheck the actual deployment and alias after the run. Record the outcome and any gaps in #815. Never run this against production.

## Prepared Daily coverage and gaps

The authenticated Today panel reads the same verified prepared puzzle as gameplay. In the next 30 days the first date without a scheduled row needs attention. Drafts do not cover a date. Check the private scheduling report and prepared record separately. This reminder does not monitor future uptime.

Only a confirmed absent row or unscheduled draft with no prepared snapshot or receipt on the current Pacific date yields the public waiting state. Retry reads Today again. When replay is enabled the page can link to the latest earlier frozen Daily under its own date and ID. Never synthesize a replacement or transfer scores. Invalid snapshots, mismatched policies and failed reads remain errors. Build verification requires a signed prior replay in both HTML and Flight when Today is missing. If no replay can be verified, deployment stays blocked.

## Dec 27 missing primary incident
Only on Pacific Dec 27, 2026, an absent primary may use the existing reviewed production first-schedule ticket. Verify no row, receipt or result, obtain explicit owner authorization, require the exact review and same-day approval, then check the database and both public routes. The worker and all database triggers still reject released edits. Preserve same-day prepared timestamp support for the Dec 27 replay. Legacy fallback reset below does not apply to prepared dates.

## Editing official lineups from chat

The owner's normal interface is chat. Primary scheduling and scheduled revision, and named creation, revision, scheduling and issuance use the established private operator and the appropriate ticket worker. The [production primary revision](https://github.com/kastnerjon/initial-baseball/issues/666#issuecomment-7612608040) and [Home Run Kings issuance](https://github.com/kastnerjon/initial-baseball/issues/657#issuecomment-7686409153) established that path. Browser admin remains a fallback with separate authentication. The named disposable-ticket path was approved and activated in production in [the December 11 rollout](https://github.com/kastnerjon/initial-baseball/issues/666#issuecomment-7636865672); use it only with the exact production database, production named and draft flags, and the separate issuance flag for issue. Isolated QA instead requires the exact QA binding and QA batch, named and draft flags, plus issuance enablement for issue. The older bearer endpoint and transport hold described below are not the approved ticket path.

1. Identify environment, Pacific date, and primary or exact named edition. Verify the worker's serving deployment, database binding and operation flag. For isolated QA, check that the fixture is prepared and eligible before deploying a build that renders Today.
2. Read the authoritative status, revision and existing command receipt. Resolve ambiguous player identities privately. Prepare the exact change through the established operator. Keep ordered player IDs, hidden clues and credentials out of GitHub and the shared HTTP queue.
3. Bind any required approval to the actual review digest, operation, revision and environment. Reuse existing approval for that exact review across chats. Present changes before asking again. A named schedule and immutable issuance have distinct approvals. The current issuer freezes a named lineup at issuance, even if its public date is in the future.
4. Dispatch the same command and reconcile private status and authoritative state. An HTTP acknowledgment alone cannot establish completion. For missing delivery or an expired lease, verify the environment, deadline, latest revision and receipt before retrying the original command. On a tool safety or approval denial, record the stated reason and follow the applicable restriction.
5. Distinguish hosting protection, database authentication, worker mismatch, missing prepared fixture, stale revision and completed command with a lost response. If a decision or access grant is still required, identify the exact blocked action and reason. A browser login failure alone cannot establish that the operator workflow is unavailable.

## Curated featured lineups — private operator candidate (#783)

The featured selection is separate from publication, gameplay and results. This additive source candidate uses the established private SQL operator, not public HTTP mutation, service-role mutation, a new credential, or a new ticket queue. Production migration and feature activation are **not** approved by this runbook. Independently review the exact source and prove isolated hosted QA first; retain #657 genuine acceptance.

1. Verify the exact serving Vercel deployment, commit, environment and Supabase binding before operating. Derive the policy object from that deployment's actual named-practice and ranked visibility predicates, original-replay visibility, and exact original release/prepared cutoffs; use only the issuance-bound ranked reader. The private functions take `namedVisible`, `rankedVisible`, `originalVisible`, `requiredFrom`, `preparedFrom`. These are trusted operator-verified deployment observations, **not** browser inputs or authorization. They cannot be inferred from publication alone.
2. Read `private.read_featured_lineup_selection()`. SQL NULL means absent/uninitialized; a present empty targets list means intentionally cleared. Revision 0 applies only to absence. For normal one-time default setup, `private.preview_featured_lineup_default(policy)` returns the latest SQL-eligible released named candidate (or an empty proposal) without writing. A lookup failure or failed application preflight is not empty. If the owner selected an exact alternative, resolve that target instead; do not automatically replace it with a later publication. Initial owner-selected extra: Appreciated Mets only after its genuine public admission.
3. Parse a supplied link, never fetch it directly: require the configured first-party origin (or explicitly supported old origin), no credentials/fragment, exactly `/daily/editions/{immutable-id}?date={YYYY-MM-DD}` or `/archive/original/{YYYY-MM-DD}/{immutable-id}`, exact canonical encoding; reject other query keys, external origins, current primary, private/future/draft targets, duplicates and ambiguous titles. Resolve exact title matches through established private catalog/editor read paths without leaking unpublished metadata. The permanent Daily Nine link is implicit, not stored. Check released date and immutable ID through private readback before any HTTP request.
4. **Actual application preflight is mandatory for every target in the complete proposed list**, including default initialization and unchanged references in a replacement. Reconstruct the canonical path from validated reference fields; fetch the existing public page on the verified serving origin using an ordinary GET without hydration, application credentials, extra query keys, or an explicit bootstrap/scoring API call. Use the authorized hosting access path for protected QA; do not disable protection or add a share parameter to the canonical application query. Verify an actual HTML response with status 200 and the exact expected destination (not a redirect/login/error page). The admitted server-rendered page's actual `<main>` must contain `data-featured-admission` (named or original-primary), `data-featured-puzzle-id` and `data-featured-puzzle-date` exactly matching the proposed reference, and `data-featured-play-mode` (ranked/practice for named according to stored mode and serving policy; original for past replay). Do not accept string matches in scripts, a shell, stale HTML, a generic 200, a successful redirect, or catalog membership. Named marker follows exact application catalog/play-mode checks and existing practice decoding; original marker follows the full coherent receipt/prepared decoder and existing replay admission. Reserved edition one, legacy named reader and current primary never produce qualifying markers. A normal page response may include an ordinary safe gameplay bootstrap; do not hydrate, start or complete games, persist raw HTML, log tokens/clues, or use bootstrap to populate ticker metadata. Retain only the exact public marker fields, deployment ID/commit, status and observation time in private operator evidence. If any proof is missing or unreadable, stop, not clear or substitute. The fixed public ticker independently resolves metadata without bootstrapping.
5. Bind the intended full list to the exact base revision observed before preparation and preflight. Re-read configured order and revision immediately before committing, confirm the serving deployment/binding/policy still matches and the captured Pacific date has not changed. If any differs, stop: never substitute a freshly read revision into an already prepared proposal. Initialization is permanently bound to expected revision 0; an initialized response or any intervening row (including intentional empty) ends the initialization operation, and replacement requires a new explicit editorial intent. For ordinary edits, reconsider the owner's intent against the new state and prepare/preflight the new complete list before any reattempt. Compute the entire explicit replacement array of at most 12 strict `{kind,puzzleId,puzzleDate}` references. Invoke only `private.replace_featured_lineup_selection(expectedRevision, targets, verifiedPolicy)` through the existing authorized private operator, not direct table writes. It atomically validates the full list's storage/provenance constraints and compare-and-sets the singleton. Pass `[]` explicitly to clear or initialize intentionally empty; never write from public read. Service role may read only singleton/targets, never write or see operator audit fields.
6. Read back the authoritative full list, revision and audit; compare with intended order. `updatedBy` is the invoking database role, not proof of a separate human identity; the owner request and operator evidence establish intent. Then verify public metadata on the actual target environment once enabled. On conflict/serialization failure, follow step 5: do not rebase initialization or blindly retry any proposal. On lost response, exact expected revision + 1 and complete intended array establish desired state, not necessarily authorship; if intervening revision or ambiguous result do not blindly repeat. An exact no-op preserves revision and audit. Removed/revoked tiles never change puzzle or results; report configured and visible positions separately. No automatic promotion, scheduler, publication or scoring changes.

The database checks are defense in depth, not full application decoding or atomic deployment attestation. A serving change between preflight and commit cannot make an unavailable tile public: the fixed GET independently revalidates live eligibility. If the operator cannot establish actual admission, no edit is authorized. The optional reader records bounded categories/counts and duration for unavailable/uninitialized selection, rejected/omitted targets, provider/capacity failure, timeout or Pacific rollover; no target IDs, raw errors, cookies or clues in logs. An intentional empty selection is not an error. The same-origin request may use existing hosting authentication; application output is fixed, identity-independent and no-store. Verify protected-browser behavior, negative admission, concurrency and recovery in isolated QA; production schema, settings and activation still require separate explicit approval.

## Durable isolated QA ticket delivery

The owner approved implementation of [durable QA editor recovery](https://github.com/kastnerjon/initial-baseball/issues/666#issuecomment-7717451983). Reuse the dedicated QA ticket worker with a fixed destination and exact QA database binding. Keep the full QA app and admin protected. Verify route inventory, ticket expiry and single use, exact approval, retry reconciliation and authoritative readback. Preserve the existing production operator path.

Review the ticket-only access policy and exact worker identity before opening the fixed destination. Never send reusable credentials or private roster inputs through the shared queue. If the endpoint requires machine authentication at the network boundary, use an approved narrow service identity. Verify rejection and rollback, then exercise create, revise, schedule and separate issue from fresh sessions on different days across a redeploy. This acceptance must require zero admin sign-ins or per-run protection exceptions. A temporary exception is valid only for its approved scope. Persistent access policy and production activation still require their applicable approvals.

Pre-release named swaps are a separate, not-yet-implemented lifecycle change. The proposed behavior is to keep the latest approved future revision editable until the agreed Pacific release boundary, then freeze exact identity, clues and results. Until that change is reviewed and activated, issuance freezes the named lineup immediately even if its public date is in the future; do not issue early expecting a later swap. Verify concurrent release and edit, stale approval, recovery and Discover readback before expanding to player-owned drafts.

## Ranked eligibility rollout candidate

New named publications record ranked eligibility in the same transaction that freezes their lineup. The existing approval and ticket workflow continues to issue the exact reviewed revision. After cutover, gameplay, comparisons, leaderboard, chooser and Discover read eligibility for the immutable puzzle ID. Publication needs no per-edition settings.

Install the additive migration first in isolated QA. Before activating, pause new named issuance and wait for all admitted issuance commands to finish before taking the final inventory. Reconcile an explicit classification for every existing publication by immutable ID. Apply the reviewed classifications without modifying clues, IDs or results. In production this preserves Mets Legends as practice and Home Run Kings as ranked, subject to the verified release inventory. Confirm there are no publications with a NULL competition mode before switching readers. Verify the compatible deployment with `OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED=true` and the global competitive settings. Apply the activation migration separately after the compatible readers are serving. It rejects incomplete classification and closes the legacy writer before granting access to the ranked writer. Resume issuance after readback and verify two newly issued editions without editing deployment settings.

For rollback, pause issuance and set `OFFICIAL_DAILY_COMPETITIVE_NEW_STARTS_ENABLED=false` to pause first starts in both production and isolated Preview. Retain a deployment that reads stored modes so existing games and results stay accessible. Any deployment that relies on the old per-edition list is unsuitable once a new ranked ID is published. Require separate production migration and activation approval.

## Named Daily production candidate

Use the same private operator and fixed-origin disposable ticket workflow as primary Dailies. A named command carries `namedAction` and its private inputs. Prepare it with `private.prepare_named_daily_command`, dispatch with `private.dispatch_named_daily_command_production`, and read with `private.read_named_daily_command`. Show the exact review and obtain owner approval for its digest before calling `private.approve_named_daily_command` and dispatching again. Check the authoritative command result and the editorial row before reporting success. On an uncertain response, read back before retrying the same operation.

- `create` accepts the future date, edition key and number, title, and ordered canonical player IDs.
- `revise` accepts the occurrence ID, expected revision, and a revised title, ordered canonical player IDs, or both. An approved revision of a future scheduled lineup returns it to draft for review.
- `schedule` and `issue` each bind an occurrence ID and expected revision. Each is its own review and approval. Issued editions keep their immutable lineup and clues.

Hosted QA uses the existing private dispatcher against the isolated batch ingress with `OFFICIAL_DAILY_NAMED_BATCH_QA_ENABLED=true`. The production named flag `OFFICIAL_DAILY_NAMED_BATCH_PRODUCTION_ENABLED` defaults off and requires the exact production database plus the existing draft flag. Issuance also requires the existing issuance flag. Keep this candidate off in production until independent review, CI, hosted QA and explicit production approval of the migration and activation. This candidate changes neither practice access nor competitive scoring.

## Future scheduled primary revision candidate

For an already scheduled future primary governed by the prepared cutoff, pass its current integer `expectedRevision` along with the existing complete ordered roster and `schedule: true` in the private primary batch. Preview and approve the exact current revision, proposed order, and warnings using the existing review digest. A stale revision requires a fresh review. The worker uses the existing primary editorial validator and commits only through `finish_primary_daily_revision`, which verifies the approved roster and expected revision. The scheduled lineup, prepared snapshot and completed batch receipt commit together. The existing no-revision request still schedules only a missing date. No draft window, released edits, new credential, or second transport.

This is a source candidate. Require independent review, CI and isolated hosted QA before separate production migration approval. Do not submit revision requests to an older worker.

## December 4 — primary-only production candidate

Do not use legacy shared-queue transport below for new rosters. The primary ticket worker passed
isolated hosted scheduling QA in #714. Production admission requires exact Vercel production,
exact production Supabase URL and exact-true `OFFICIAL_DAILY_PRIMARY_BATCH_PRODUCTION_ENABLED`.
It always uses `claim_primary_daily_batch_item` and cannot claim secondary work. The fixed
operator-only `private.dispatch_primary_daily_batch_production(batch)` sends only a disposable ticket
to the existing public production hostname. All three batch migrations must be reviewed and explicitly
authorized before production installation. After rollout, privately prepare the exact dates/IDs,
dispatch and read report, show reviewed roster and warnings, approve its displayed digest via
`private.approve_primary_daily_schedule`, dispatch again and verify every scheduled record. Never
recreate or overwrite existing dates. Production secondary, scoring and Archive flags remain OFF.
A rollback disables the production admission flag; do not delete previously scheduled editorial records.
Legacy credential retirement is separate and must not precede verified replacement.

## Historical additional official editions bearer route — not the approved ticket path

Issue #663 tracks the owner's request to manage multiple official Daily editions through ChatGPT. This historical section describes the older bearer endpoint, not the subsequently approved disposable-ticket transport documented above. Its server route and editorial service were source-staged without an approved assistant transport; that restriction remains for this older route.

`POST /admin/daily/editions/chatops` requires both edition-editor and edition-ChatOps flags and the existing server-only ChatOps bearer. Its bounded JSON envelopes are `create` with a dated named draft and nine ordered canonical IDs, `lookup` with an exact future date and edition key, `preview` with an exact occurrence UUID, `revise` with that UUID, expected revision and nine ordered canonical IDs, and `schedule` with that UUID, the reviewed revision and explicit confirmation, and **separate `issue`** with the scheduled occurrence UUID, its expected revision and `confirmed: true` after a second explicit owner approval. Create and revise never schedule; schedule never issues. The new `issue` action additionally requires exact-true `OFFICIAL_DAILY_EDITOR_ISSUANCE_ENABLED`; the other private draft actions remain independently gated. The new `issue` action uses the same previously reviewed atomic, server-only immutable issuance service as the restricted admin editor, including exact frozen-publication readback. It returns only the verified `puzzleId` and `created`/`existing` status, never frozen clues. Lookup and preview never write. Mutations return their verified result; only draft operations expose private roster readback. This older bearer route still has **no approved assistant transport**, and issuance does not authorize public play or scoring. The separately approved named ticket route above is unaffected by this hold. Verify the database-atomic Pacific-date gate in #664 before production release.

**Transport security hold (#666):** The earlier shared-queue `pg_net` proposal and a subsequently explored synchronous SQL HTTP prototype are removed from this PR's final source diff. Neither is approved to carry private future lineup identities or reusable credentials. Production primary Daily still uses the older `pg_net` path and requires a separate, reviewed remediation. Before activating this new endpoint, design a confidential assistant-to-application transport, secure the caller and responses, exercise protected hosted HTTP and lost-response recovery, and implement the database-atomic Pacific-date guard (#664). No future lineups should be sent via the currently unapproved SQL HTTP approaches; do not bypass the authenticated application service with direct table writes.

### Uncertain outcomes — manual recovery until tested

An HTTP or transport timeout does not prove the write failed. Never issue a different draft or advance to scheduling just because a response was lost. For an existing known occurrence, privately `preview` the exact occurrence and compare status, revision, title and ordered canonical IDs with the reviewed request. If a revision or scheduling response was lost and the readback shows the requested state at the expected next revision, it is consistent with success but does not by itself establish which concurrent actor made the change; review the authoritative state before proceeding. If an **issue** response was lost, privately preview the occurrence; when status is `issued`, verify the exact immutable publication identity and original ordered roster through the trusted server-side issuer/readback. Never repeat a write at a guessed revision or silently create a replacement edition. If publication status or exact roster cannot be reconciled, stop and investigate. If the revision is unchanged and the draft is still the expected draft, retry only the same intended operation with that same expected revision. Any other status, revision, roster, missing occurrence or unavailable readback is ambiguous: stop and investigate rather than blindly retrying or scheduling.

Create retries use the existing date/edition uniqueness and exact-draft recovery; do not change input or create a second edition after a timeout. If the occurrence ID is unknown, use private `lookup` with the exact future date and edition key and verify the full returned identity, revision, status and ordered roster. An existing matching draft is consistent with success but does not prove which concurrent request created it; review the state. A missing or conflicting result, unknown outcome, or failed read requires investigation, not a blind mutation. The lookup and this manual recovery sequence still require independent review and hosted timeout/concurrency acceptance.

Status: operational in production; smoke-tested September 16 and exercised for routine owner-supplied future lineups September 17, 2026.

## Primary transport remediation (December 4, source candidate)

Do not send new real rosters or reusable credentials through legacy pg_net. The reviewed secondary ticket transport passed hosted acceptance; the new primary branch reuses its private storage, claim, dispatch and report, with a separate scheduling approval and atomic insert of an exact domain-constructed scheduled record. It only supports missing future primary dates, not same-day corrections, replacement, publication or Archive. Use QA only until separately authorized production rollout and legacy credential retirement; do not write editorial tables directly. See the private batch plan.

## Goal

Allow the owner to provide a future Daily date and nine players in conversation and have an authorized assistant apply that exact lineup without manually editing nine slots in `/admin/daily`. The same private path also supports bounded same-day correction while an editorial record remains `scheduled`, plus an exceptional owner-authorized reset of today's live deterministic fallback via an explicit draft replacement and immediate scheduling.

This is an operational adapter only. It does not replace the existing admin UI, lineup generator, lifecycle, validation, repository, or publication model.

## Architecture

The authoritative mutation path remains:

`assistant request -> private Supabase transport -> authenticated server adapter -> Daily admin workflow -> packages/daily lifecycle -> Supabase repository`

`packages/daily` continues to own lifecycle and lineup-domain behavior. Supabase remains persistence only. The assistant must never write `daily_editorial_puzzles` directly.

The repository is public, so future lineup payloads must never be placed in GitHub issues, pull requests, commits, Actions inputs, or other public repository surfaces. GitHub is not the ChatOps transport.

The private transport is `private.dispatch_daily_lineup_chatops(...)`, installed by `supabase/migrations/20260916130000_enable_daily_chatops_transport.sql`. It uses `pg_net` to forward JSON to the production ChatOps route and reads the bearer token from Supabase Vault at request time. The function is `SECURITY INVOKER`, lives in the non-exposed `private` schema, and has execution revoked from `public`, `anon`, and `authenticated`. It contains no lineup or lifecycle rules.

## Server boundary

`POST /admin/daily/chatops` accepts a JSON object containing:

- `puzzleDate`: `YYYY-MM-DD`;
- `canonicalPlayerIds`: exactly nine unique canonical, reveal-ready Daily-compatible player IDs in batting order;
- `schedule`: explicit boolean.

Automatic generation remains restricted to ranked `dailyEligiblePlayers`. Authorized manual ChatOps replacement may select a canonical, reveal-ready player outside that automatic pool. Such a selection remains unranked for automatic generation and returns the advisory validation warning `outside-automatic-daily-pool`; it does not promote the player into `dailyEligiblePlayers` or change future generated lineups.

Authorization is a dedicated `Bearer` token from server-only `DAILY_CHATOPS_TOKEN`. The configured token must contain at least 32 characters and is compared through a timing-safe digest. Authorization occurs before the privileged Supabase repository is constructed. Successful mutations are audited as `chatops:assistant`.

The route:

1. validates the request shape and calendar date;
2. ensures the requested date has an editorial record;
3. validates all requested IDs against the canonical, reveal-ready manual editorial candidate universe;
4. for a future date, atomically replaces all nine selections through the ordinary editable lifecycle and returns a previously scheduled puzzle to draft;
5. for the current date, corrects an existing `scheduled` lineup atomically; for an owner-approved reset of a fallback puzzle, it also accepts an existing `draft` **only when `schedule: true` is explicit**, replaces the draft, and immediately schedules it; the public deterministic fallback remains available until scheduling completes;
6. reruns the existing horizon/lineup validation and returns rank-band, repeat, automatic-pool, and other warnings for conversational review;
7. optionally schedules only when `schedule: true` was explicit; a current already-scheduled correction treats this as an idempotent transition;
8. returns the persisted date, puzzle number, status, revision, validation result, and resolved ordered selections.

Published and archived puzzles remain immutable. Replacing a scheduled future lineup returns it to draft before an explicit schedule transition. A normal same-day full-lineup correction is allowed only while the current record is already `scheduled`; it is one optimistic-revision save that preserves scheduled lifecycle metadata. An exceptional owner-authorized current-day fallback reset may instead replace a `draft` with an explicit `schedule: true` request, using the already-read draft revision as its save precondition. The route may then receive the explicit `schedule: true` action as usual, and the workflow treats that already-scheduled current puzzle as an idempotent schedule transition. Because public puzzle identity is derived from the ordered canonical lineup, the corrected lineup receives a new puzzle ID automatically while earlier results remain attached to the old ID. Repository optimistic-revision semantics remain intact.

## Admin lineup visibility

The authenticated primary Daily administration page now shows today's primary nine-player
lineup, the seven-day future editorial horizon, and 30-day pages of historical primary
lineups, newest first. Past dates are read-only and have no editing or lifecycle actions.
History follows the same public-primary selection decision: persisted scheduled/published
editorial records when applicable, the deterministic fallback for dates without a public
editorial lineup or before the editorial launch, and frozen editorial selections for
archived records. The fallback label is a provenance distinction, not a new publication
or replay mechanism. Historical rows never generate drafts or rewrite results.

The normal admin tables and candidate search labels omit recognizability rank, rank bands
and raw canonical IDs. These IDs remain internal to the existing authenticated selection
and validation contracts, including the explicit replacement form. This presentation
change does not expand admin privileges or expose lineups to public routes.

## Conversational operating procedure

When the owner supplies a lineup:

1. preserve the supplied batting order;
2. resolve each name to one canonical player ID using the existing canonical search/identity system;
3. never guess through a missing or ambiguous identity; surface ambiguity and request the one needed clarification;
4. for a same-day correction, read back the authoritative current row first, require `scheduled` status, preserve all unchanged slots exactly, and send `schedule: true`;
5. present meaningful validation warnings rather than silently weakening repeat protection, automatic eligibility, reveal readiness, or identity rules;
6. treat `outside-automatic-daily-pool` as an advisory manual-curation warning, not a reason to substitute a different player without the owner's instruction;
7. ask whether to schedule when that intent is not already explicit; same-day correction always preserves the already-scheduled state and therefore uses `schedule: true`;
8. call `private.dispatch_daily_lineup_chatops(puzzle_date, canonical_ids, schedule)` through the connected Supabase project;
9. capture the returned `pg_net` request ID, then inspect `net._http_response` for the corresponding status/body after the asynchronous request completes;
10. on a normal 2xx response, require the returned persisted readback to exactly match the requested date, order, status, and nine canonical players;
11. if `pg_net` reports a transport timeout, do **not** blindly retry: first read the authoritative editorial record for that date. If the exact nine/order/status and `chatops:assistant` audit metadata are already persisted, treat the mutation as completed and record the timeout as a transport anomaly. Retry only when authoritative readback proves the requested mutation did not complete.

Do not publish from this conversational operation. Publication remains a separate lifecycle action.

This procedure is intentionally durable across chats. A future assistant should begin with `AGENTS.md`, `docs/START-HERE.md`, and `tasks/todo.md`, then use this runbook for lineup operations. The Supabase connection must be available in that chat; if it is not connected, reconnect the existing Initial Baseball Supabase project rather than inventing another transport.

## Production setup — completed September 16, 2026

1. Supabase app connected to project `initial-baseball-db` / `dwreeiydvwikpamlokji`.
2. Private transport migration merged/applied; `pg_net` and `private.dispatch_daily_lineup_chatops(...)` are active.
3. A random 64-character machine credential was generated without exposing it in chat.
4. `DAILY_CHATOPS_TOKEN` is configured in Vercel Production and production was redeployed so the route reads it.
5. The matching credential is stored in Supabase Vault as `daily_chatops_token`; it is not hard-coded in SQL, source control, logs, or browser code.
6. The transport reached the production route successfully. An invalid Daily candidate was rejected atomically with HTTP 400 before any lineup mutation.
7. The corrected September 18, 2026 / Daily #145 lineup was dispatched through the private transport, persisted in exact batting order, and scheduled. The persisted record reached revision 2 with `scheduled_by` and `updated_by` equal to `chatops:assistant`.
8. On September 17, owner-supplied future Dailies #149–#151 were resolved through the canonical identity system, persisted in exact batting order through the private transport, and scheduled. The persisted seven-day horizon then covered Dailies #145–#151 with no draft gaps. Future player names and canonical IDs remain intentionally absent from public repository history.
9. One routine dispatch timed out at the `pg_net` transport after the server had already committed the exact scheduled lineup. Direct authoritative readback confirmed revision 2, exact order, and `chatops:assistant` attribution before any retry; a second routine dispatch returned HTTP 200 normally.

## QA gate

Verified before routine production use:

- request parser rejects malformed/impossible dates, wrong counts, duplicates, empty IDs, and implicit schedule intent;
- auth rejects absent, short, and incorrect tokens without exposing the configured value;
- full-lineup replacement is one optimistic-revision save and preserves exact order;
- unknown, non-canonical, or non-reveal-ready players are rejected before mutation;
- reveal-ready manual players outside the automatic Daily pool may be selected and are surfaced with `outside-automatic-daily-pool` rather than being silently promoted into automatic generation;
- past dates remain rejected; ordinary current-date corrections require `scheduled`, while an owner-approved current-day fallback reset additionally permits `draft` only with explicit `schedule: true`; missing/published/archived current-day records cannot be replaced;
- published/archived puzzles remain immutable;
- future scheduled replacement returns to draft and only explicit scheduling restores `scheduled`;
- same-day scheduled correction preserves the scheduled lifecycle atomically, while draft reset uses a checked optimistic revision followed by explicit scheduling; either replacement changes the derived puzzle identity and leaves prior result rows isolated under the old puzzle ID;
- cache invalidation still runs through the existing repository wrapper;
- validation warnings are returned for conversational review;
- normal 2xx response readback exactly matches the requested nine;
- timeout recovery checks the authoritative editorial row before retrying and never assumes that a transport timeout means the server mutation failed;
- the private transport is not executable by `public`, `anon`, or `authenticated` and the `private` schema is not exposed through the Data API;
- no future lineup content appears in public GitHub surfaces or browser payloads;
- full CI, documentation checks, preview deployment, production deployment, credential activation, production transport dispatch, atomic rejection, exact persisted readback, and explicit scheduling were exercised.

## Deferred

The admin UI may be redesigned later, but it is intentionally out of scope. Automatic publishing, published-puzzle correction/versioning, bulk lineup recipes, and direct assistant database writes are also out of scope.

### Owner-authorized current-day fallback reset

A live Daily without an editorial row is normally served from the deterministic fallback.
A valid ChatOps call for today's date first creates an editorial draft via `ensureHorizon`.
When the owner explicitly accepts interrupting active gameplay and supplies `schedule: true`,
the endpoint may replace that draft and schedule it. Normal same-day corrections still use
the atomic `scheduled` path. Missing, published and archived editorial rows remain
ineligible for a direct replacement (and past dates are rejected). This exception does not
grant permission for direct database mutations.

**Consequences that must be disclosed to the owner:** the replacement remains the same
calendar date and Daily number, but receives a different lineup-derived puzzle ID.
Signed progression tokens for the old lineup stop working; clients must refresh.
Points-v4 gameplay, completed-submission storage and result comparisons are puzzle-ID
scoped, so new visitors and refreshed clients start a separate puzzle. Old
recorded results stay associated with the original ID and should not be deleted or
merged into the replacement leaderboard. Other rulesets or clients may need an
explicit reset. An owner-approved live reset should therefore be exceptional.

Verify the ChatOps HTTP response and the authoritative scheduled editorial row's
exact nine canonical IDs and audit identity, then check the public page after
cache invalidation. Never report completion based on the `pg_net` dispatch ID alone.

### Source-staged secure ChatGPT MCP secondary publishing (#666; default OFF)

The new stateless Streamable HTTP endpoint is \`POST /api/official-daily/mcp\`, with
RFC 9728 OAuth resource discovery at \`/.well-known/oauth-protected-resource\`.
This is the **secondary edition** assistant transport, not the legacy primary
\`pg_net\` workflow. It replaces neither primary authorization nor primary
ChatOps. The MCP server invokes the existing editorial application services
for player search, create, exact private lookup/preview, revision-checked
nine-player revise, separately confirmed schedule and separately confirmed
immutable issue. It does not enqueue requests in SQL, directly edit tables,
or use external destinations chosen by tool arguments.

Deployment defaults to **404**. No feature is available until both
\`OFFICIAL_DAILY_EDITOR_MCP_ENABLED=true\` and
\`OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED=true\` are explicitly present. The
\`issue_official_daily_draft\` tool additionally requires
\`OFFICIAL_DAILY_EDITOR_ISSUANCE_ENABLED=true\`; scheduling never issues. The
MCP transport never enables public competitive play or new starts.

A proposed separately approved QA-only OAuth setup must provide:

- \`OFFICIAL_DAILY_EDITOR_MCP_RESOURCE_URL\` — exact HTTPS resource endpoint
  \`https://<approved-QA-host>/api/official-daily/mcp\`, with no query/fragment;
- \`SUPABASE_URL\` — isolated QA Supabase origin, reused by the existing
  server-only Supabase adapter, **not** a new service-role credential;
- \`OFFICIAL_DAILY_EDITOR_MCP_CLIENT_ID\` — dedicated approved OAuth 2.1 client,
  not a primary ChatOps shared token;
- \`OFFICIAL_DAILY_EDITOR_MCP_USER_ID\` — single explicitly approved UUID of the
  editorial owner; this is an allowlist, never a claimed request argument;
- an asymmetric Supabase JWT signing key (ES256/RS256). Verify the OAuth
  authorization-code/PKCE and consent configuration, supported client
  registration, and **resource-specific access-token \`aud\`**. Supabase's
  normal \`aud=authenticated\` does **not** pass this MCP resource verifier.
  A narrowly scoped OAuth-specific custom access token hook may be required;
  changing that Auth policy is a separate approval/security review.

Every request must pass exact URL, Host/Origin/Fetch Metadata, HTTPS,
bearer-JWT signature/JWKS, exact issuer, exact resource audience, \`exp\`/\`iat\`,
OAuth \`client_id\`, authenticated role and allowlisted \`sub\` **before any
service-role client is created**. The OAuth metadata is public but contains
only resource and authorization-server URLs, never credentials. The MCP
response is private/no-store, text errors are restricted to fixed
\`invalid\`/\`conflict\`/\`unavailable\` classes, and tool arguments are bounded
at ingress. The app does not persist JWTs, roster payloads or responses in
a shared request/response queue; no future-lineup payload goes to GitHub,
logs, URL queries or CI fixtures. Use synthetic fixture identities for tests.

**Authoring sequence:** privately resolve all nine identities and order;
create draft; read back the exact occurrence and revision; revise as necessary;
ask the owner explicitly whether to **schedule** that exact roster/revision;
perform confirmed schedule; privately read back scheduled state and revised
revision; ask the owner **separately** whether to **issue** this exact scheduled
edition; call confirmed issue and verify immutable publication ID. A lost or
ambiguous response is never permission to advance: use exact private
lookup/preview, reconcile the immutable publication, and retry only with
verified original revision/state. Do not manufacture a replacement edition.

**Pre-activation/rollback:** keep all production flags OFF and do not rotate
the existing nonexportable QA key A. Require final-head independent review,
CI/Preview, approved isolated-QA OAuth registration and user allowlist, secure
log/redaction and host-level rate limits, real ChatGPT plugin OAuth consent,
synthetic hosted create→preview→revise→confirmed schedule→confirmed issue and
readback with duplicate/stale/timeout/concurrency tests. Roll back the connector
by disabling the MCP flag without changing gameplay or publication state.
An already immutable issued edition cannot be "unissued." Existing primary
\`pg_net\` queue transport still requires separate controlled remediation;
do not reuse it for secondary unpublished lineups. The genuine Pacific-midnight
editor lock gate (#664), key rotation and #657 production authorization are
not waived by an MCP source merge.


### QA-only OAuth consent source (main-integrated; default OFF, QA acceptance incomplete)

The dedicated authorization path is GET /oauth/consent?authorization_id=<opaque-id>, with
a separately gated POST /api/official-daily/oauth/decision. Both are default OFF
until editor MCP, draft authoring, account sign-in, and the additional exact-true
OFFICIAL_DAILY_EDITOR_MCP_CONSENT_ENABLED flag are active on the same protected QA host.
The callback is pinned by OFFICIAL_DAILY_EDITOR_MCP_CALLBACK_URL, an exact registered
HTTPS ChatGPT redirect URI (no query or fragment). The server verifies the signed-in
Supabase user matches the single approved editor, re-reads the provider authorization
details, and checks the exact OAuth client ID, same editor, registered callback,
authorization ID and bounded identity scopes. Approval and denial are explicit
same-origin, bounded POSTs, with a second full authorization-details check immediately
before the Supabase authorize/deny call. Provider redirects may leave the app only
to the registered exact callback; no arbitrary return-to URLs are accepted.

For a guest, the consent page offers account login in a separate tab, preserving the
original authorization page for refresh after login. This avoids modifying the Custom
Lineup login/callback routing or storing authorization requests in a shared queue.
The consent HTML document loads no remote scripts/assets, uses no-store and an
origin-only Referrer-Policy so native same-origin Authorize/Deny form submissions
send a verifiable Origin without leaking the authorization_id query in Referer.
Successful provider redirects and fixed errors retain no-referrer; the decision
handler continues rejecting absent, null and cross-origin POST Origin headers,
with a restrictive CSP. It does not include private future player identities. All errors
are fixed and sanitized. Real Supabase OAuth client registration, a safe custom JWT
resource-audience hook, QA-specific login and callback setup, ingress rate limiting,
and complete ChatGPT authorization-code/PKCE acceptance remain separate owner-approved
QA operations. Source deployment is not permission to activate issuing or scoring.

### Conversational secondary lineup discovery and naming

The private MCP catalog searches a bounded inclusive range of at most 31 Pacific
calendar dates, with optional case-insensitive literal title substring, edition
number and editorial status. Each metadata-only page scans at most 51 rows and
returns at most 50. Follow the date/edition cursor until null, even when a title
filter yields an empty page. Never infer uniqueness from a partial page.
Resolve an unambiguous occurrence and privately preview its current roster and
revision before editing. Renaming reuses the existing revision-checked draft
title service; it preserves the occurrence, date, edition key/number and roster,
never schedules or issues, and refuses scheduled/issued or past/current drafts.
Published identities remain immutable. Primary Daily continues to use its
separate existing operational adapter. This source change does not authorize
production activation or establish hosted connector acceptance.
