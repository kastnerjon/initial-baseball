# Private named Daily batches (#666)

Goal — prepare up to 15 named drafts, review together, explicitly approve scheduling and immutable issuance together, and recover per-item verified outcomes.

Owner — existing web editorial service. The approved private database transport supports that service only.

Scope — additive SQL, disabled QA adapter, service composition, focused tests and operator documentation. Reuse the current draft, schedule and issue services.

Excluded — production, public visibility, scoring, OAuth, legacy cutover and new infrastructure.

Acceptance — exact review, stale revisions, lost replies, retries, 15 items, private readback, hosted QA, independent review, CI and matching Preview.

Stop for a new authority model, production changes or changes to existing publishing semantics outside the approved batch path.

## Operator sequence for isolated QA

Use synthetic lineups only. Confirm the reviewed deployment and isolated database before enabling
the Preview-only batch flag, matching QA database URL and existing draft and issuance flags.
Never put reusable credentials, protection headers, rosters or results into HTTP delivery.
Keep existing protected editor/player hosting intact. December 4 owner approval permits one
domain-specific exception for a dedicated, immutable Preview of the route-only
`apps/web/batch-ingress-qa` build, in the existing isolated editor QA project.
The application must compile only the batch route, no rewrites, no editor, OAuth,
MCP, public gameplay or administrative pages. The entry point additionally
requires the exact isolated Supabase URL and a configured server key.
Use the exact reviewed deployment with a new isolated QA-only server secret;
never copy the existing player QA key or introduce production authority.
The shared handler still requires Preview, matching QA URLs, draft/batch flags
and separate issuance enablement. Do not expose the current editor alias or
a branch alias that moves on future deploys. Before exception, check the exact
deployment route inventory and verify other paths reject; after exception,
repeat anonymous probes and test one invalid ticket. Revoke the exception on
any mismatch. pg_net sends only the short-lived ticket; no reusable protection
secret is sent. The operator must treat every transport result as unverified
until the private database report confirms it.
The existing trusted Supabase operator represents the owner. The database cannot attest to a chat message.

1. Resolve players privately. Call private.prepare_daily_batch with an ordered array of 1–15
   existing draft inputs (date, edition key and number, title and nine ordered canonical IDs).
   Retain the batch UUID. Do not write editorial tables directly.
2. Call private.dispatch_daily_batch with that UUID and the verified QA origin. Commit, then read
   private.daily_batch_report in a new transaction. Dispatch counts and HTTP responses prove no publication.
3. Show all dates, names, editions and ordered rosters. Resolve incomplete previews before approval.
   Ask explicitly whether to schedule AND permanently issue the displayed batch. Retain its reviewDigest.
4. Only on confirmation call private.approve_daily_schedule_and_issue with the UUID and the displayed
   review's digest. Never substitute a newly fetched digest. Dispatch again and read the private report.
5. Report each verifiedPuzzleId separately from pending or uncertain items. A failed item may already
   have committed. Redispatch unfinished work after retryAfter and reconcile against the editorial
   records. Never recreate a whole partially completed batch.
   For a changed, still-unscheduled draft, make any correction through the existing editorial writer
   (the draft revision must advance). Call private.re_review_daily_batch_item with the original batch,
   position and corrected draft input for the same date/edition. It locks the draft, archives the
   previous review and approval digest, invalidates old tickets and leases, and clears only that
   item's approval. Dispatch, show the full updated review and request explicit approval again
   using its new digest. Previously approved and verified siblings retain their original approvals.
   A scheduled or issued occurrence cannot be replaced here; reconcile it through the issuer.
   Recovery only adopts matching drafts created by the batch actor. Issued readback uses immutable
   identity and ordered canonical IDs, not current display names.
   This is resumable per item, not all-or-nothing. No automatic retry daemon runs.
6. Pause by disabling the QA route and stopping dispatch. Reconcile in-flight work before resuming.
   Do not delete history. Review retention and operator query logging before any real content.

## Evidence and remaining gates

The optional local fixture runs actual application services, migrations and immutable readback with
simulated HTTP and a database adapter. CI installs PGlite 0.6.1 outside the application for this test.
Run privateBatchIntegration.test.js with DAILY_TEST_PGLITE_ROOT pointing at that installation.
The SQL fixture also runs separately on PostgreSQL. Neither proves hosted transport.

Before release verify simultaneous delivery, lease recovery, protected network delivery, real private
readback and a full owner conversation. The isolated database needs reviewed transport provisioning.
Primary and automatic Archive require coordinated migration and credential retirement under separate
production approval. Avoid changing player admission or competitive scoring here.

## Primary scheduling candidate (December 4)

Reuse the ticket queue and route for a separate primary operation: `private.prepare_primary_daily_batch` with one to fifteen exact future primary dates, nine ordered IDs and schedule true. Preparation is virtual and read-only against the primary workflow (including existing repeat-history fallback and rank warnings). Show all review entries and warnings; approve the displayed digest via `private.approve_primary_daily_schedule`, not secondary issuance. Dispatch again. The service constructs the existing domain scheduled record and an atomic lease-fenced RPC inserts only if the date is still future Pacific and absent, with exact reviewed identity/roster, and records `verifiedPrimaryRecordId` in the same transaction. No primary publication, existing date replacement, Archive, scoring or legacy credential changes. Reconcile independently; never recreate on timeout. Only QA flag/isolated URL admitted; separate exact-true OFFICIAL_DAILY_PRIMARY_SCHEDULING_QA_ENABLED required for scheduling; production rollout separately reviewed and authorized.

## Production primary-only admission candidate

The #714 primary worker passed hosted QA. The production admission uses the same bounded route but exact production deployment, exact production DB URL and independent default-OFF flag. It always claims only primary items using a dedicated kind-filtered RPC, never invokes secondary draft or issuance. QA can exercise the same scoped claim with primary scheduling enabled and issuance disabled. Production operator dispatch has a fixed origin and rejects non-primary batches. No production migration or activation is implicit in source merge. Verify exact-head CI, both isolated and default-OFF hosted checks, then explicit production migration/activation approval, private review and schedule approval and per-date readback. Extreme far-future deterministic fallback is expensive; use ordinary near-term scheduling windows. Do not place real rosters in public repository or shared queue. Retire the old bearer transport separately.
