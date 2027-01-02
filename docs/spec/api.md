# Daily web API specification

## Current official lineup list

`GET /api/daily/today` accepts no query parameters. The combined catalog, official chooser and authoritative original reader must all be enabled. Return only the current Pacific `date` and `rows` with `puzzleId`, `puzzleDate`, `puzzleNumber`, `kind` (primary, ranked or practice), `title` and `difficulty`. The prepared primary leads when present. Other rows follow admitted publication order. The approved public label does not change the immutable identity. No account data, clues, credentials, private dates or starts. Difficulty is optional aggregate evidence with Unrated fallback.

Never cache the response. Invalid query returns 400, closed gates 404 and unverifiable reads 503. Only a verified gap can omit a prepared primary. Do not truncate a day silently. Beyond five 30-edition catalog pages or on a midnight race return unavailable. Personal status uses existing account and browser reads separately. Account progress remains scoped to the verified owner and named history remains on the device.

## Custom lineup retirement

Custom v2 attempt bootstrap returns private, non-cacheable HTTP 410 with `{"error":"lineup_retired"}` when the first browser reservation or canonical account selection encounters the [retirement rejection](data-model.md#creator-deletion) (`PT410`). Never attach an attempt cookie or gameplay payload. Keep the existing origin, expected account and credential checks. Missing credentials do not confer access. Preserve verified restores, account results, ambiguous selection, admission pause and transient failures. A client requires both the status and label on bootstrap before showing the closed link screen.

After database installation, enable `CUSTOM_LINEUP_RETIREMENT_READ_ENABLED` with the exact value `true` before allowing retirement writes. Creator previews skip reservation, so check the marker by puzzle ID before returning a preview. Suppress retired previews with the same 410. A marker lookup error fails closed with a retryable 503. My Creations uses `custom_lineup_creations_v1` with the same verified owner, search and cursor constraints. Never retry a failed view against the unfiltered table. With the reader off, there is no new database dependency. After any retirement, keep the reader and database protections in place even if writes are paused.

### Private saved lineup reads

On the configured origin, `GET /api/account/creations` keeps verified owner selection, the 40-row keyset page and optional saved-title query. Draft searches stay in the browser. An expected account mismatch returns 409. With account drafts enabled, check the session and finish local import first, then start the two bounded collection reads in parallel for that account. Wait for both outcomes before displaying private rows. A temporary failure of one collection leaves independently verified results from the other available. End the session view on a 401, 409 or conflicting scopes. When Community is enabled, one additional read checks public membership for the verified page in parallel with optional statistics. Each optional read has a 1.2 second budget. A complete listing read supplies `listed` on each row. Omit that field on incomplete or unavailable data. Do not interpret an absent field as link-only.

Only the private page request to `GET /api/account/creator-report` with `x-creator-context: page` and the exact `x-creator-lineup` receives the same optional status. On a transient transport failure or a statistics timeout, independently verify the exact owner, puzzle, active source and points-v4 ruleset before allowing a summary response with `kind` set to `summary`, `title`, `issuedAt` and optional `listed`. That response carries no player data, scores or management token. Never substitute a summary for denied, missing or malformed report data. An unverified read cannot authorize Share. The full report and other callers retain their existing eligibility and access checks.

### Private saved lineup management

On the configured account origin, enable `CUSTOM_LINEUP_RETIREMENT_WRITE_ENABLED=true` only after verifying retirement reads, Custom gameplay and comparison reads. Both retirement switches default off. A verified `GET /api/account/creator-report` with `x-creator-context: page` returns an opaque `x-creator-management` header only after a successful owned report. The header binds the displayed account and exact puzzle to prevent a stale confirmation. It grants no authority.

Send a bodyless, query-free, same-origin `POST` to that route with `x-creator-action: delete`, `x-creator-lineup` and the management header. Require a matching Origin and reject a foreign Fetch Metadata site. Verify the session again. Only the session supplies the owner for the atomic conflict-ignoring marker insert. The database checks ownership even on retry. A first insert and a valid duplicate both return private, no-store 200 with `{"deleted":true}`. Never accept a supplied account selector or return provider details. Reject malformed actions (400), guests (401), foreign origins (403), disabled, missing or foreign lineups (404), and changed context (409). Auth or persistence outages and unconfirmed writes are retryable (503). A lost acknowledgement can be retried for the same identity and ID. Recheck the report after dismissing an uncertain response. Unlist continues to use the independent Community operation.

## Discover ranking and dates · January 4

With both catalogs available and server-only `DISCOVER_RANKED_LINEUPS_ENABLED=true`, a fresh `/archive` visit opens Hot. Explicit tabs select Hot, Official, Community, All or the existing personal collection. Older searches, cursors, months, status-only and pick links retain their destinations. Keep selection in the URL. An Official `day` selects an eligible Pacific date. Show counts for five recent dates, and open the month for older saved selections. Missing or invalid dates must never silently open another game. Load comparisons for the selected date only. A single-game calendar cell for today may resolve the exact primary identity alone to display progress. A status filter needs identity without comparison data. A date entered in Official supersedes the selected day. Ordinary title searches stay within the selected day. Community accepts either padded or unpadded month/day dates. Preserve literal `q` titles in All even when the text looks like a publication date. Keep Surprise Me in All only.

`GET /api/community?view=ranked` accepts no other keys. Enforce the same origin configuration, public availability and rate guard as highlights. Require the ranking switch. Return 404 when disabled, 429 on throttling and 503 for unavailable or malformed projections. All responses use no-store. No credentials or account filters are sent on this public read. Resolve today's exact frozen primary read-only and call `discover_lineups_v2` under a shared 3.5 second deadline. Verify catalog gates, IDs, ranges, uniqueness, counts and position. Admit at most 545 rows. Fail closed on overflow, cutoff mismatch or a changed Pacific day.

Return `{kind,items}`. Each item has a public puzzle ID and title, plus either public Community byline, key, timestamp and length or an official date, number, primary marker and playable href. Hot has at least two rows with positive plays and contiguous ranks. Recent has null rank and plays. An optional lifetimePlays is separate from hourly activity. Only after admission, use public Community totals and enabled exact official aggregate batches (31 per batch, two concurrent workers). These share the optional read limit, a 900 ms sub-budget and the original request deadline. Never send distributions. Omit unavailable totals. Official and All personal filters retain their existing no-hidden-comparison boundary. Filter by title, creator, date and existing personal evidence before displaying batches of 30. Keep original rank numbers. A visible page rechecks on hour change and the five-minute grace boundary for Hot. Discard old responses on page hide or return. Recheck a pending ranked result crossing the hour or the prior snapshot’s expiry before showing it. Do not load comparisons, start a game or request clues from Hot.

Roll back by disabling the switch and redeploying. Keep the prior feed, public links, progress and the single scheduled snapshot. Do not run additional jobs. Protected gameplay records a Discover PASS for a verified Hot or Recent page. An explicitly verified disabled reader is a rollback check only.

## Discover recommendations · #815 L03f

`GET /api/community?view=highlights` takes no other selectors. Require both catalogs, the configured creator origin and existing rate guard. Make one bounded service read of `discover_highlights_v1` with the admitted official date range and competition selection. Revalidate exact ranked themed identities and current public listing metadata, then return only `{kind,items}`. A hot result has two or three rows with positive eligible play counts. A recent result has zero to three rows with null counts. Each includes the exact public puzzle ID and title plus the official date and number or public creator, key, publication date and lineup length. No personal state, private identifiers, future lineups, hints or answer data. The endpoint uses no-store responses including generic errors. Do not let a failure block today, search, results or sharing.

When the ranked reader is disabled, a bare `/archive` opens All with dates and recommendations. Preserve the unfiltered Official strip at `/archive?tab=official`, existing untagged search and pagination URLs, the combined catalog at `/archive?tab=all`, and the existing private source link. On today's completed Daily load the optional module after the scorecard and read the public picks only as they approach the viewport. No polling.


## Discover account results · #815 L03e

`GET /api/account/results/discover` takes no selectors. The existing creator Auth site and `ACCOUNT_GAME_RESULTS_ENABLED` must be configured. Reject an unexpected Origin or Fetch Metadata site. Verify the current session on the server. The initial page may skip the request when there is no Auth cookie. Cookie presence never establishes identity.

Return `{ accountId, daily: [{ puzzleId, puzzleDate, puzzleNumber }], custom: [puzzleId] }` for the verified owner when both continuity readers are off. Read account-bound signed Primary completions from the configured cutover and linked Custom v2 finishes with matching issued challenges when v2 gameplay is enabled. Both use points-v4. Include personal finishes regardless of public ranking. No scorecards, answers, claim, leaderboard or write operation. The existing destination rechecks ownership.

For #844, the same private response can include `active`, an array of `{ id, date, title, at, total, state: 'active' }` for enabled sources. A signed Primary requires the exact account, attempt, ranked puzzle and date, a live play window and a confirmed action. A Custom entry requires an active, noncreator canonical reservation with positive verified revision, matching signed progression and exact v2 issuance. Custom dates are null. Only frozen pitch ordinals are selected for length. No token, attempt ID, roster, hint, answer or history is returned. Openings, device-only hints, practice and ambiguous legacy games do not create remote entries. An admitted finish takes precedence. Terminal recovery stays on the exact gameplay route.

Each enabled source adds one concurrent read with an exact count and the same timeout and 500-row cap. Absent `active` means disabled. Null indicates unknown progress after a fault, duplicate, truncation or invalid proof. Keep verified completions available. Do not infer that a missing entry is unplayed. Use this data only for the matching owner. Discover may annotate existing listings only. A link-only game can appear privately in My Games without becoming public.

All responses are private and no-store. Reject disabled/invalid requests with 404, cross-site access with 403 and a guest with 401. Return generic 503 on provider failure, invalid identity data or incomplete results, including more than 500 records per source or a count mismatch. Never classify a failure or missing shortcut as unplayed. The UI can retry without blocking the public catalog. No polling or per-row result requests.

### My Games first page · #844

Without a cursor, `GET /api/account/results` also returns `progress` in the Discover response shape when continuity is enabled. Require the existing verified session, expected owner header and same-origin site and origin when present. Resolve the private projection alongside history, including compact finish identities outside the loaded page. Omit it for older pages and disabled readers. A projection failure returns null without losing scorecards. Reject owner drift and keep this data in memory only. Clear and recheck after losing focus. Neither a shortcut nor an account entry authorizes gameplay. Use exact lineup IDs, date-pinned Daily paths and the existing reservation or resume checks.

## Discover All lineups · #815 L03d

`/archive?tab=all` combines the existing released Official search with `GET /api/community?view=creators` when both catalogs are enabled. Keep the existing official search URL semantics, date/edition cursor and at most 30 official entries. Search title and creator across the complete public snapshot of up to 50 before applying the date boundaries. Combine by the same dates each source displays (Pacific puzzle date and UTC publication date). Within a day, Community precedes Official and each retains its source order. Community rows belong after the preceding cursor date, excluding it, through the next cursor date inclusive in either sort direction. A day split across Official pages receives its Community rows only once. The final page includes remaining matching dates. No cursor grants access. Recheck the public directory on restored documents and same-document history traversal. Official rows remain visible while Community loads. An exact local completion opens the same saved scorecard as in Official without fetching a percentile.

Device actions remain hints. Neither the Play label nor a missing local hint establishes unplayed status. Do not call per-row comparison or game-context services to build this list. No new endpoint, publication, identity or competition policy.

## Discover My creations · #815 L03c

`GET /api/account/public-lineups` is a private, no-store read on the configured account origin with Community enabled. Reject query parameters, mismatched Origin and foreign Fetch Metadata. Apply the Community burst guard before verifying the session. Guests receive 401. Verification and provider failures return a generic 503. Finish Auth cookie updates even for failed reads.

Return the verified viewer's own `accountId` alongside `asOf` and `items` in this private response only. Use that ID in memory to select the same account's device progress without a second identity request. Never use a browser-selected account or byline. Resolve only the verified profile's public key on the server and require the same key on every row from the existing public creator directory. No profile yields an empty list without calling the unfiltered directory. An invalid key fails closed. No private creations, drafts, emails, owner fields on rows, or changes to the public endpoint.

## Public creator collections · #815 L03b

GET /api/community?view=creators returns the existing no-store snapshot plus a public creatorKey on each eligible item. Optional creator=<lowercase UUIDv4> restricts the collection to one public key. Reject extra, repeated or invalid inputs. Queryless GET retains v1. The server follows at most three internal pages under the 50-listing limit. Reject partial or inconsistent traversals and retain literal browser filtering over the full collection. Do not raise capacity without replacing this bounded adapter.

Only the server can execute public.community_browse_v1. Keep GET /api/community on the existing snapshot contract. No browser RPC, authenticated input, account metadata, personal outcome or owner lookup here. Preserve the Community enablement, validation, origin, rate and timeout checks. Do not cache a creator identity separately from current public listings.

- p_creator_key is a random UUID or null for all visible creators. p_search is a literal title or byline substring (up to 100 characters, 400 bytes, Latin accents folded). p_order accepts newest (default) or oldest. p_limit is 1–20, default 20. Reuse creator, query and order across a traversal. Reset on changes.
- The result is {asOf, items, nextCursor}. Items carry the existing directory fields plus creatorKey. Pass asOf and afterAt with raw microsecond precision plus afterId (the exact last puzzle ID) from nextCursor as p_as_of, p_after_at and p_after_id. Never round through JS Date. A null cursor ends the traversal. Order by first publication, then ascending exact ID in both directions.
- asOf bounds first publication, not a frozen collection. Each call checks the current public view again. A previously issued cursor confers no access. Withdrawals, changed bylines and moderation take effect immediately on read. A relisted game retains its original date and may require a refresh. Counts and means use the existing eligible population and current statement clock, including the rolling seven-day window. Never infer eligibility or a player's score from this projection.
- Unknown, suppressed and empty collections return the same empty shape. Do not fall back to raw profile names or private records. Surface read failure separately. The verified owner and report commands, historic snapshot, administration and publication cap are unchanged.

## Official library summaries · L02a

The service-only discover_official_buckets_v1(p_keys jsonb) accepts up to 31 exact id, day and number objects (8 KiB). The server must first enforce the existing archive, original replay, comparison, ranked-edition and publication gates. Never accept a browser-supplied list. Preserve input order and verify each echoed identity. Each item contains the existing v2 points and result_count buckets for points-v4 without an exclusion. Derive count and mean with the existing Daily comparison code and return only those scalars to UI. This call cannot represent a personal percentile. Missing or failed responses mean unavailable, never zero plays.

One database request still invokes the existing aggregate per identity internally. Independently verify service-only execution and v2 parity in populated isolated QA using supabase/tests/discover_official_buckets.sql. Obtain explicit production installation approval before using this function there. Keep the existing reader through rollout. If rolling back, revert consumers first. Revoke or remove only this new overload with separate authorization. No activation or transfer through #844.

## Custom canonical checkpoint re-entry (proposed)
GET /api/account/game-context may return `customCheckpoint:{attemptId,revision}` only to the verified owner of a canonical Custom attempt without a completed account result, when continuity is enabled. No browser credential, nonce, digest, signed progress token or answer is present in this metadata. The client retains an unchanged game on identity revalidation, and reopens the exact canonical ledger through the existing bootstrap if the checkpoint changes. Hint-only local depth remains device-local. A signed account Daily stale action returns 409 game_conflict and the account gate revalidates and reopens authoritative progress without a manual page reload; Custom uses its existing conflict-to-bootstrap recovery. Confirmed gameplay facts and receipts remain authoritative; a pending reveal presentation may be superseded by a newer committed revision. No additional per-hint network calls.

## Account active-game operational pause (proposed)
Once the reviewed canonical checkpoint schema and readers are installed and activated, keep `PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED`, `CUSTOM_CANONICAL_ACCOUNT_ATTEMPTS_ENABLED` and required account/transport dependencies enabled. To stop new canonical account starts, set `ACCOUNT_ACTIVE_GAME_ADMISSIONS_PAUSED=true`. New account starts without an existing verified attempt return private `503 account_admissions_paused`; existing canonical resume, CAS actions, terminal recovery, verified legacy device continuation and guests retain their normal paths. Do not roll back to an older binary lacking canonical readers or remove the schema after rows exist. This pause is a compatible operational mitigation, not a database rollback. Hosted deployment and acceptance remain pending.

## Proposed Primary active-account resume (WIP, default off)
Verified signed Primary resolves use canonical checkpoint CAS only when PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED and ACCOUNT_GAME_RESULTS_ENABLED are true, or for an already marked signed checkpoint proof. No new guest persistence. GET /api/account/game-context exposes optional primaryCheckpoint {kind,attemptId,revision} for a verified exact Primary account without a completed result; no proof or browser digest. POST /api/daily/account-resume accepts only {lineupId}, exact same origin, configured host, verified account and expected-account header, signed Primary cohort, private/no-store. The client must hold the existing origin-wide browser credential lock. Response missing, active (exact ID, revision, re-bound signed progression, current hint bundle, completed facts, strike count, previously resolved names), or completed after idempotent server-only terminal recovery. Original terminal browser digest/proof never leave the server. Conflict 409 does not restart. Client integration is implemented; no production enablement. The account gate reads metadata, and the active-game owner fetches current progression only after acquiring the exclusive gameplay lock. A known expired active checkpoint returns an explicit expired state, not a fresh game. Terminal checkpoints accepted within the 30-day play window retain exact receipt recovery after expiration.

## Browser draft recovery (candidate)
Draft recovery is not server authority. With cloud draft flag enabled, selected guest public recipe persists in browser-local storage where available and a stable UUID+verified-account import binding is retained before delivery. Only the originating tab may import implicitly; a signed-in user can explicitly select an unbound browser copy in My Creations after tab closure. Previously bound records cannot be reassigned. Signed-in pending recipe edits use separate owner/draft/editor journal keys with exact pending revision/body; acknowledgment clears only the matching journal. My Creations lists unsynced browser-only recovery separately from acknowledged drafts and links back to exact owner-scoped resume. Recovery of a discarded/issued or divergent revision requires explicit copy or discard, never writes over newer state. Native 15s request/body deadlines for draft operations and draft-aware issuance, keepalive best-effort on hide, no claim of sync until acknowledged. Missing storage shows warning; no token, answer bundle or account email in journal.

## Account-owned Custom drafts (candidate)
Default-off CUSTOM_LINEUP_ACCOUNT_DRAFTS_ENABLED. GET /api/account/drafts returns up to 100 active draft summaries plus the same account continuity marker as My Creations; GET ?id=<v4 UUID> returns exact own editable payload/revision or issued receipt. Every read/write requires configured origin, verified session and x-expected-account-id stale-tab fence; no client account selector, private/no-store. POST {id,revision,payload} uses CAS (0=new), bounded shared draft parser, stable key, exact previous-revision/payload retry. POST {action:"discard",id,revision} clears only matching own active payload; retry idempotent, stale revision/issued conflict. POST /api/custom-lineup/create optionally accepts only {draftId,draftRevision} under same flag/fence; server derives title, roster, hints and rules from exact saved revision and reuses immutable issuer/budget. A committed receipt is returned before new quota reservation; concurrent first requests may both reserve budget but only one immutable lineup commits. No new gameplay calls. Legacy no-draft issuance remains compatible.

## Compact private identity and creation search (candidate)
Default GET /api/account/session retains only accountId. Explicit ?view=identity on configured origin projects verified confirmed nonanonymous Auth user's {accountId,email}; null fields for guest, 503 on unavailable, private/no-store, no provider metadata or credentials. Reject foreign Origin and unknown/duplicate query. Profile GET remains legacy-compatible; POST requires a valid nonblank alias other than Anonymous, showAnonymous=false, exact verified account/stale-tab fence. No change to gameplay admission. GET /api/account/creations accepts optional q alongside cursor, bounded trimmed literal title substring (no asterisks/control characters), escaped ILIKE, verified owner and existing keyset pagination. Account draft endpoints are specified above.

Status: Living source of truth  
Last updated: 2026-10-15

Daily routes are thin Next.js adapters over canonical baseball data, engine rules, and portable Daily logic. Answer-integrity rationale is in `docs/decisions/0001-daily-answer-integrity.md`.

## General rules

Every route must validate input, return sanitized data, keep rules in their owning packages, avoid per-action persistence, and never reflect secrets or hidden answer data in errors. Public search returns canonical player IDs. Daily resolution may compare a syntactically canonical submitted ID directly with the server-only canonical answer ID; legacy/noncanonical IDs cross the canonical redirect boundary before comparison.

## Account-owned private Custom creation with ordered hints

`POST /api/custom-lineup/create` remains default OFF and requires a verified account. New account lineups accept 3–9 distinct canonical player IDs, a title, and optionally four distinct `hintTypes` in reveal order. The initial catalog is `main_decade`, `teams`, `position`, `stats`, and `debut_year` (First MLB season from the canonical player index). Omitting `hintTypes` uses the existing Daily Nine layout. The legacy `hintOrder` preset can still be read, but supplying both fields is invalid. The server validates the layout before reserving quota, materializes all selected values before issuance, and returns only the opaque `puzzleId` plus the scoped preview cookie.

Each lineup freezes one layout and all corresponding clue values, including the canonical first MLB season when selected. The game uses the existing points-v4 progression by slot. Custom v2 readers accept the expanded category and still read historic layouts. Deploy the compatible reader and apply the reviewed isolated database validator before enabling issuance with the new category. A rollback after such a lineup has been issued must use a reader that understands it. Official Daily, legacy Custom, and server feature gates retain their existing rules.

## Historical anonymous Custom creator HTTP boundary (PR #440)

`POST /api/custom-lineup/create` is a staged, **default-OFF** Web-only issuer
for `{canonicalPlayerIds, title}`: an ordered selection of 1–10 canonical baseball player IDs and a required 3–60-character sanitized human title. It returns
an opaque v2 puzzle ID, a one-time random owner management code in a private no-store JSON body, and a scoped HttpOnly signed creator
preview/exclusion cookie, not roster identities, hints, signed answer material
or public indexed metadata. The title is normalized/validated before reserving creation quota, and is persisted with the immutable issued challenge in its same row insert. A random 32-byte owner management capability is minted only for the anonymous issuer; its SHA-256 digest is persisted in that same insert, and its plaintext is returned once only to the creator. The friend link and creator-preview cookie are never management credentials. Publishing and owner verification are not enabled. The body is UTF-8 JSON-only, 4,096-byte bounded,
exact-same-origin with no query parameters. A 1–10 player selection is validated
by the existing immutable v2 issuing service; there is no parallel game rule.
Both server-only flags `CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED=true` and
`CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED=true` are required; otherwise
it responds with a generic 404 before any budget/issuance request.

When intentionally activated after separate approval, this route requires a
verified single Vercel ingress client IP, separate server-only budget HMAC
secret, and service-role-only Supabase atomic reservation before issuing a
challenge. The two-argument budget RPC verifies the HMAC's claimed UTC day
against the DB's UTC day **after** the advisory lock; one zero-quota-cost
server-derived rehash/retry is allowed for clock skew/midnight. Absent or
untrusted ingress, key, database, or inconsistent response fails closed
with sanitized 503. Quota denials are 429 with Retry-After; the 10/10-minute
client budget and 1,000/day global cap remain database-authoritative.
Caught unexpected 503 creation failures emit a sanitized server-side JSON diagnostic
(`event: custom_lineup_creation_unavailable`, `stage: signing|budget|issuance`,
`status: 503`) for launch triage. The event never contains an IP address,
request body, owner capability, player IDs, error message/stack or hidden clues.
Expected 4xx responses, valid quota denial and disabled-route requests stay silent.
The public 503 body and no-store headers do not change.

The staged no-sign-in creator UI treats an unexpected HTTP 5xx, transport
failure, or unreadable successful response as **ambiguous issuance**: the
request may have committed even though the creator did not receive the owner
code. The client preserves its draft, makes no automatic replay, and explains
that a manual retry is a new immutable issuance consuming another creation
attempt; it does not recover the prior owner code. Explicit known validation
and quota failures (400, 422, 429) retain their specific messages. The
server's immutable-conflict 409 is a definitive non-issuance and retains
the existing generic failure message. This is
client feedback only, not an idempotency guarantee or a new server response.
The owner approved this Phase 1 behavior in #471: an explicit retry after an ambiguous response may create another private immutable challenge, consume another quota admission, and mint a distinct one-time owner capability; the original capability cannot be recovered. No idempotency or owner-code recovery is in scope. #471 remains open only for credential-backed isolated-QA browser evidence of committed response loss, no automatic duplicate, and the disclosed manual retry.

This is staging, not permission to activate anonymous creation. Newly issued anonymous Custom Lineups now require the bounded name under the shared contract (#442) and store it in the private issued table (#444). The actual creator UI (#441), safe title read/view, browser/mobile QA, and creator management/public publishing remain separate.
Do not enable this route without naming, WAF/privacy review, hosted browser
and mobile QA and controlled release approval. The legacy admin creator is
unchanged and existing v1 games remain compatible.

## Disabled-by-default Custom Lineup v2 gameplay transport (PR #414)

Four `POST /api/custom-lineup/challenges/{puzzleId}/attempt/{bootstrap|hint|resolve|submit}` transports are staged behind server-only `CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED=true`. The default/unset/other values respond `404 {"error":"not_found"}` **before** challenge validation, cookie inspection, storage or server service access. The gameplay transport itself does not issue challenges; a separate default-OFF anonymous creator route is staged above. No public Custom Lineup UI or flag activation occurs in this stage.

Every enabled POST requires exact same-origin `Origin` (including rejecting a missing Origin: 403), no query string (400), v2-only opaque challenge UUID, and `Cache-Control: private, no-store; Vary: Cookie`. Nonempty `bootstrap` or `submit` body is rejected (400). JSON hint/resolve request bodies are UTF-8 byte-bounded by the existing Custom Nine reader (4096 bytes) and strict keyed-shape validators: hint accepts only `{progressionToken}`, resolve accepts only `{progressionToken,submittedPlayerId}` with canonical player ID or `{progressionToken,giveUp:true}`. The token is signed by the separate v2 domain. Neither an attempt ID nor player ID from a browser can be used as a result authority.

The bootstrap service returns sanitized `attemptMode:'reserved'` with redacted current-batter hints and completed-at-bat outcomes, setting a scoped HttpOnly browser cookie only on first reservation; `creator_preview` is noncompetitive. Already completed games return `attemptMode:'completed'` and saved outcomes/timestamp/revision **without** a live progression token. Hints produce only one successfully CAS-committed hint/token/revision. **All** guesses, including correct, incorrect, third strike and give-up, are sent to the **same** v2 atomic guess service; failed-CAS requests cannot reveal a tested answer. Terminal results expose only the canonical reveal view-model whitelist after successful mutation, plus next-batter redacted hint bundle when applicable. Bodyless submit calls the installed service-role-only atomic completed admission service, returning only `{status:'created'|'existing'}` (201/200). Errors return sanitized 400/403/404/409/503. The legacy Daily/Classic and Custom Nine v1 routes are untouched.

## Guarded Custom Nine comparison read (disabled by default)

`GET /api/custom-nine/challenges/{puzzleId}/attempt/comparison` is a server-only, challenge-scoped read of **accepted** Custom Nine points-v4 results. It returns 404 without a service/database call unless both server-only `CUSTOM_NINE_COMPARISON_READ_ENABLED=true` and `CUSTOM_NINE_RESULT_SUBMISSION_ENABLED=true` are explicitly configured. These are **not** activated by this code stage.

When separately activated, the URL supplies only an immutable issued challenge ID. No query parameters, arbitrary excluded submission ID, scores, clue metadata, or browser-chosen result selection are permitted (400); foreign Origin/cross-site fetch metadata is rejected (403). The reader verifies signed noncreator challenge-scoped attempt cookie, completed private ledger and exact admitted first-attempt result before any peer read. Missing/creator/invalid/unadmitted credentials return 403, incomplete attempts 409, unknown challenge 404, provider failures 503, with generic bodies.

Success body: `{schemaVersion:1, rulesetVersion:'points-v4', completed:{completedGameCount,averageTotalPoints,scoreHistogram}, atBats:[{pitchNumber,resolvedAtBatCount,averagePoints,scoreHistogram}]}` with nine ABs. Only aggregate histograms, counts and averages are returned, never answer, identity, terminal facts, browser credentials, result UUID or hidden clues. Every response uses `Cache-Control: private, no-store` and `Vary: Cookie`. Score rules and histogram calculations stay with the existing portable Daily/engine-owned implementation. The endpoint does not accept or trigger score submission.

## Guarded Custom Nine completed-result submission (disabled by default)

`POST /api/custom-nine/challenges/{puzzleId}/attempt/submit` is a **bodyless, same-origin, signed-cookie-only** transport for the existing private Custom Nine completed-result admission service. It is dormant unless the server-only `CUSTOM_NINE_RESULT_SUBMISSION_ENABLED` setting is exactly `true`; absent, disabled and nonmatching values all return `404 {"error":"not_found"}` before any database/service work. Deploying the route **does not authorize switching it on**. No Vercel setting is changed as part of this stage.

If a future separately approved environment enables it, the endpoint requires an explicit same-site browser Origin equal to the request origin (missing or foreign Origin: 403) and rejects every nonempty request body (400). No submitted score, chosen submission/attempt ID, token, receipt, guess, hint depth or JSON is accepted. Only the URL puzzle ID and retained HttpOnly cookie go to `createServerCustomNineCompletedAdmissionService`. This service rejects verified creators, absent/invalid/duplicate creator/attempt credentials and cross-challenge attempts; requires one server-monotonic, signed, completed nine-fact ledger and immutable issued challenge; recomputes points-v4 summary and all nine awards in `packages/engine`. The service-role-only database transaction derives the immutable result ID from the server-created attempt and atomically stores the completion plus nine scored at-bats. Exact retries return the existing winner.

A successful first write responds 201 `{"status":"created"}`, and an exact retry 200 `{"status":"existing"}`. No private attempt UUID, score details, identity, unrevealed hints or answer enters the response. Unknown challenge is 404, bad cookie/creator 403, unfinished attempt 409 `{"error":"attempt_incomplete"}`, and unexpected private/provider corruption 503 `{"error":"submission_unavailable"}`. Every response is `Cache-Control: private, no-store`. This is **not a public Custom competitive rollout**: the server feature flag stays off, comparison readers/UI/creation safeguards are separate, and cookies/new devices and noncompetitive stateless Custom play prevent unique-human or cheat-proof first-play guarantees.

## Staged private Custom Nine challenge issuance

`POST /api/custom-nine/challenges` is an **administrator-authenticated, same-origin creation endpoint**, not a public creator flow. It accepts a JSON object containing only `canonicalPlayerIds`: an explicitly ordered array of exactly nine distinct canonical IDs. Requests are bounded to 4,096 bytes. The existing Basic admin principal must be authorized **before** request body processing or any persistence connection. Invalid credentials return 401, missing admin configuration 503, cross-origin mutations 403.

The server validates exact ordered selection, resolves all nine against its canonical gameplay-ready player source, materializes the existing four Daily hints in that order, creates a fresh cryptographically random UUIDv4 puzzle ID with `custom-nine-v1-` prefix, freezes the ruleset `points-v4`, and first-write-wins inserts the complete answer-bearing snapshot through the existing service-role-only private repository. Success returns HTTP 201 with **only** `{ "puzzleId": "custom-nine-v1-<uuidv4>" }` and `Cache-Control: private, no-store`. The 201 response also sets a host-only, HttpOnly, SameSite=Strict, exact-challenge-path-scoped creating-browser cookie (Secure over HTTPS). Its value is a server-signed Custom-specific HMAC marker bound to that immutable puzzle ID; no browser `isCreator` flag is trusted. Signing configuration is preflighted before immutable issuance. A future result admission boundary must block a verified creator marker and treat malformed or duplicated markers as invalid, not as proof of a non-creator. There is still **no Custom Nine results POST endpoint** and this marker does not itself gate a write. Cookies can be removed, expire or be evicted; anonymous cross-device identity cannot be established without authentication. The creating browser is not an account-grade identity. There is no public creator UI, shareable/playable URL or gameplay transition in this checkpoint. Repeating the same lineup request deliberately mints another challenge; no idempotency key has yet been implemented.

Invalid selection or JSON returns 400 (oversized 413), unknown player/unsupported hints 422, immutable ID conflict 409, and storage/unexpected failures 503. Errors are generic and must never expose canonical IDs, future hints, credentials, or provider details. All created challenge records remain server-private. **Public anonymous creation is deferred** until a separate explicit write-abuse/rate-limit and creator-exclusion decision; opening this admin-only write endpoint does not make account-free creators operational.

## Custom Nine redacted public challenge metadata

`GET /api/custom-nine/challenges/{puzzleId}` is a public, read-only metadata endpoint. The URL contains the **opaque, versioned UUIDv4 challenge ID**; it is not an authorization token for hint progression or result contribution. Valid IDs are checked against the existing `custom-nine-v1-<uuidv4>` contract *before* connecting to the server-only Supabase client. Invalid or unknown challenge IDs return identical HTTP 404 JSON `{ "error": "not_found" }`. Store errors, corrupt or incompatible records, or missing server configuration return sanitized HTTP 503 `{ "error": "challenge_unavailable" }`; raw provider exceptions are never returned.

An existing challenge returns HTTP 200 with an explicitly projected shape: `{ "puzzleId": "...", "rulesetVersion": "points-v4", "atBats": [{ "pitchNumber": 1, "initials": "..." }, ...] }`. `atBats` contains exactly nine records in their **frozen selected order**, exposing only the same pre-play initials that Daily Nine already displays. No canonical player IDs, full names, hint layout/values, issuance timestamp, answer records, service-role information, or progression tokens are serialized. All responses carry `Cache-Control: private, no-store`.

The underlying private repository still reads and validates the full immutable record on the server. This endpoint has **no writes**, no game bootstrap, and **does not make the challenge playable**; signed active-at-bat hint progression and spoiler-safe resolution are later bounded work. Do not treat a client-supplied `puzzleId` as an authority for scoring or answer revelation.

## Custom Nine signed opening session (staged)

`GET /api/custom-nine/challenges/{puzzleId}/bootstrap` is a read-only, **anonymous but signed** opening-session bootstrap for an already-issued challenge. It validates the opaque `custom-nine-v1-<uuidv4>` before any Supabase access, then reads the immutable record through the existing private service-role repository. Invalid or nonexistent IDs return `404 { "error": "not_found" }`; missing configuration, corrupt records or provider faults return sanitized `503 { "error": "session_unavailable" }`. Every response is `Cache-Control: private, no-store`.

The 200 JSON has only `puzzleId`, fixed `rulesetVersion: "points-v4"`, ordered public `atBats: [{pitchNumber, initials}]`, a signed opening `progressionToken`, and `hintBundle` **for batter one only** (the same four currently active hint values and the four signed reveal-depth checkpoints used by the Daily runtime). No canonical player IDs, names, future batters' hint values, issue timestamp or private challenge record are serialized. The shared Daily runtime is reused solely to create the session and active bundle from the **frozen issued** clue snapshot; no clue values are regenerated for this request.

Custom Nine HMAC signatures are **domain-separated** from Universal Daily/Classic/Archive, derived from the existing server-side `DAILY_PROGRESSION_SECRET` using a fixed Custom Nine v1 context. Tokens are not accepted by the Universal Daily endpoints or vice versa. The standard Daily claims schema uses an internal non-calendar sentinel `1970-01-01` for Custom Nine and the exact challenge ID for binding; the sentinel is not an issue date and is not returned in the API body. This checkpoint **does not yet expose hint-advancement, guessing, answer reveal, submission, sharing or creator UI endpoints**. A valid signed opening token alone does not authorize competitive results; those require separate exact-challenge checks and creator-exclusion policy.

## Custom Nine nonterminal wrong-guess persistence (private, staged)

The Web server-only `createServerCustomNineIncorrectGuessService` composes existing canonical Custom guess resolution with signed active-token validation, the challenge/creator/attempt-cookie checks and private attempt-ledger CAS. For an active signed guess at zero or one prior strikes, an **incorrect** engine result increments only strike count by one, verifies a separately signed successor with unchanged pitch, hint depth and out count, and commits it under the previous token and revision. Replay/race conflicts return only a private conflict; correct guesses or third-strike terminal actions return a private `terminal_pending` marker without mutation. Persisted at-bat terminal facts do not change.

There is **no public incorrect-guess POST**: such a partial endpoint would disclose whether a proposed answer was correct while refusing to commit terminal outcomes. No client or scoring/result route is wired to this seam. The follow-up must implement the full correct/incorrect/third-strike/Give Up transaction and then expose an appropriately protected single stateful route. Existing stateless Custom endpoints remain legacy/noncompetitive.

## Custom Nine scored resolution POST (staged)

`POST /api/custom-nine/challenges/{puzzleId}/attempt/resolve` is a **single combined** scored guess and Give Up endpoint, separate from the older stateless `POST /resolve`. It requires same-origin bounded JSON with exactly `progressionToken` and either `submittedPlayerId` (nonblank bounded canonical guess) or `giveUp: true`. No browser-selected score, hint count, attempt ID or terminal facts can be accepted. A guess first uses the private nonterminal incorrect service (#372). That service persists a first/second incorrect strike via signed one-step CAS, returning `kind:"incorrect"`, `strikeCount`, `progressionToken` and committed `revision`. If the private service returns `terminal_pending`, the server must invoke the separately verified **terminal-only** resolver before returning any answer. An explicit Give Up invokes only that terminal path.

The terminal-only service checks exact issued-challenge identity, signed creator/attempt cookie, Custom-only signed predecessor, active stored token and next terminal pitch; obtains the engine-calculated frozen-puzzle resolution; verifies a signed successor (one pitch advance, strike/hint reset, capped K out increment, ninth completed) and HMAC terminal receipt binding the precise predecessor/successor digests, ordered initials, ruleset-correct outcome, revealed hint and wrong-guess counts, and resolution (correct/strikeout/give_up). It atomically appends the single normalized at-bat fact and updates revision/token/status. Success returns `kind:"terminal"`, `result`, the server-authorized terminal `reveal`, newly persisted `progressionToken`, committed `revision`, and a next-batter hint bundle stripped of future hints and pre-signed checkpoints. A losing/stale attempt receives 409 with **no** answer or successor. Ninth terminal completion has no next hint bundle and future attempts cannot change it.

Missing/invalid creator or attempt cookie 403; malformed signed progression 400; unknown challenge 404; stale/completed 409; sanitized provider or invalid server-transition error 503; all responses `Cache-Control: private, no-store`. Competitive Custom result rows and comparison APIs remain **disabled**. The old stateless Custom routes remain noncompetitive, and anonymous cookie resets/new devices can bypass continuity. Separate result-admission and creator-exclusion review is still required before public scores.

## Custom Nine opt-in stateful hint reveal (staged)

A new, separate `POST /api/custom-nine/challenges/{puzzleId}/attempt/hint` accepts exactly `{"progressionToken":"<prior signed token>"}` in a bounded JSON body. The server inspects both exact-challenge signed creator and attempt cookies, rejects any invalid/missing/creator identity from this scored attempt route (403), and verifies Custom-domain HMAC, challenge identity, points-v4, noncalendar Custom sentinel date and unfinished reveal depth. It then checks that the presented token equals the private attempt ledger's exact active saved token, invokes the existing server-frozen Custom hint resolver, independently checks the signed successor increments only revealCount by one, and commits via a conditional revision/current-token/attempt-ID UPDATE.

A **single winner** receives HTTP 200 containing the one `hint`, its signed successor `progressionToken` and committed `revision`. Replays, races and stale presented tokens are HTTP 409 `conflict` with **no hint**. Unknown challenges are 404, malformed/forged progression 400, completed attempts 409, and faults sanitized 503. Same-origin restriction and `Cache-Control: private, no-store` apply. No browser-supplied score, hint depth or at-bat fact can be committed.

On the opt-in `/attempt/bootstrap` path, reserved noncreator sessions now receive `hintBundle.hints` truncated to slots already revealed by their authoritative signed state, with `hintBundle.checkpoints: []`; this prevents that specific path from leaking the four unrevealed hint values or pre-signed reveal-depth branches. Verified creators remain preview-only and never contribute. Previous **stateless** Custom GET/hints/hint/resolve paths retain their existing behavior and are deliberately **not competitive evidence**. Their continued visibility means hint-use honesty is not globally provable; no result writes are enabled by this stage.

**Headless Custom Nine browser integration (staged):** `apps/web/app/customNineGameplayTransport.ts` is a checked client of the existing POST attempt bootstrap, hint and resolve routes below. It uses challenge-scoped same-origin credentials, sends no browser-chosen attempt ID, distinguishes `reserved` from `creator_preview`, validates resumed public facts and only currently authorized hints, and maps completed-versus-stale 409 responses to distinct nonauthoritative client errors. Network-ambiguous action outcomes must be reconciled by a fresh server bootstrap rather than optimistic local replay. It adds no API endpoint, scoring rule, persisted field or competition activation. See `tasks/plans/custom-nine-browser-transport.md`.

## Custom Nine opt-in browser attempt bootstrap (staged)

`POST /api/custom-nine/challenges/{puzzleId}/attempt/bootstrap` is a new **same-origin bodyless reservation** route. Existing stateless `GET /bootstrap`, `POST /hint`, `POST /hints` and `POST /resolve` remain unchanged. The additional POST validates the exact challenge and checks separate creator/attempt cookies before any new persisted attempt. Duplicate, malformed or forged cookie of either type causes HTTP 403. A valid creator marker receives opening signed frozen hints and `attemptMode: "creator_preview"`, without a Set-Cookie or database attempt. An unmarked browser receives a cryptographically random 32-byte nonce and domain-separated HMAC in a host-only, HttpOnly, SameSite Strict cookie under the exact challenge API path (Secure for HTTPS, one-year Max-Age). Only a domain-separated SHA-256 hex digest is the private ledger browser key. The signed bearer credential is never echoed in the JSON body.

Reserved success additionally returns `attemptProgress: {strikeCount, completedAtBats}` from the existing server-saved, Custom-signed current token and ordered terminal facts. `strikeCount` is only current-batter wrong guesses (0–2); `completedAtBats` contains the already-terminal public result facts (slot, initials, result, hints revealed, wrong guesses, resolution), not answer IDs or future clues. The server verifies the challenge/ruleset/date, current pitch/reveal and capped out state against saved facts and current authorized bundle. Inconsistent or forged private continuation fails closed. This projection is omitted for `creator_preview`; it does not create or advance any attempt.

Only after successful `getOrCreate` insert into `custom_nine_attempt_states` does the response include Set-Cookie and `attemptMode: "reserved"`. The same retained signed cookie performs an exact ledger read to resume the original current signed progression token and matching active-batter frozen hint bundle, not a new opening. Valid cookies whose row is missing return 403; completed attempts return 409. Unknown/malformed challenges return 404; cross-origin requests 403; a nonempty request body 400; store/signing or corrupt continuation errors 503. All responses use private no-store and never return player IDs, future hints or private attempt UUIDs. This endpoint does **not** record hints/guesses, award points or submit completed/AB results.

**Security limitation:** This opt-in browser reservation is not unique-human or honest-first-play proof: existing Custom stateless routes remain accessible and replayable before this POST; cookie deletion and device changes allow new credentials. Future stateful Custom hint/guess/resolve and result admission must reject those older stateless branches before competitive contributions are enabled.

## Custom Nine signed current-batter hints (staged)

`POST /api/custom-nine/challenges/{puzzleId}/hints` restores the authorized active batter's frozen four-hint bundle and remaining signed reveal-depth checkpoints; `POST /api/custom-nine/challenges/{puzzleId}/hint` returns **one next hint** and the signed successor token. Both accept **only** `{ "progressionToken": "opaque-signed-token" }` as a JSON object (max 4,096 request bytes), and neither allows guessing, batter advancement, answer reveal, result contribution or browser UI access. The client can also advance locally with the signed checkpoints already present in the bundle, identical to existing Daily Nine.

Both endpoints check the URL challenge ID, then cryptographically verify the token with the **Custom-only HMAC signing domain** and require claims bound to exactly that ID, the non-calendar Custom sentinel date, an incomplete session and the immutable `points-v4` ruleset **before** reading the private issued challenge. They load and validate the server's frozen clue snapshot and reuse Daily runtime hint selection/checkpoint issuance; they do not recompute hints from live facts. Only the token-authorized batter's hint values can be returned. The full private challenge and canonical names/answer IDs are never serialized.

Malformed/forged/cross-domain/cross-challenge/cross-ruleset/completed tokens return `400 { "error": "invalid_progression" }`, invalid/unknown challenge IDs return `404 { "error": "not_found" }` and unavailable configuration/provider/private records return sanitized `503 { "error": "session_unavailable" }`. Every status, including errors, is `Cache-Control: private, no-store`. Tokens are stateless and replayable (the existing anonymous-game limitation); these endpoints never write to Supabase. Custom results, creator exclusion, resolution and public creator UI remain later stages.

## Custom Nine signed guess resolution (staged)

`POST /api/custom-nine/challenges/{puzzleId}/resolve` accepts a bounded (4,096-byte) JSON object with **exactly** a signed `progressionToken` and one action: `submittedPlayerId` (nonempty string, maximum 200 characters) **or** `giveUp: true`. Extra client claims, simultaneous actions, arbitrary score/out counts and other fields are rejected. It uses the **Custom Nine-only** signature domain from opening bootstrap and exact versioned challenge ID, fixed sentinel date, immutable `points-v4` ruleset and incomplete signed session; token checks occur before private Supabase reads. Universal, Classic, Archive and other Custom challenge tokens cannot authorize resolution.

The server reads the immutable, private issued challenge and constructs the same frozen nine-batter puzzle used by bootstrap/hint hydration. It delegates guesses, strikes, score-policy facts, Give Up, next-batter advancement and ninth-batter completion to the **existing Daily runtime**. Ordinary canonical IDs compare directly with the current frozen answer ID; legacy IDs use the existing canonical redirect boundary. Incorrect guesses return `{ result, reveal: null, progressionToken, hintBundle }` with refreshed current-batter state. A correct guess, third strike or Give Up includes a canonical reveal of the **terminally resolved current batter only** and a Custom-signed successor token. `hintBundle` includes the now-authorized next batter only, or `null` after the ninth batter. No future answer ID/name or later-batter clue is serialized, and errors never reflect private content.

Malformed requests, forged/wrong-domain/wrong-challenge/wrong-ruleset/completed tokens return sanitized `400 { "error": "invalid_progression" }`; malformed/unknown challenge IDs return `404 { "error": "not_found" }`; provider, configuration or reveal-read failures return `503 { "error": "session_unavailable" }`. All responses use `Cache-Control: private, no-store`. These calls **do not persist attempts, completed results, comparisons or leaderboards**. Stateless signed-token replay remains the existing anonymous-game limitation. Custom creator participation limits, results isolation and browser UI are separate stages.

## Custom Nine server-signed terminal evidence (staged)

The existing Custom Nine `POST /api/custom-nine/challenges/{puzzleId}/resolve` adds `terminalReceipt` to its successful response: `null` for an incorrect, nonterminal guess, and a server-signed `cnr1` receipt for a terminal correct guess, third strike or Give Up. The receipt binds the exact challenge, terminal pitch number and frozen initials, engine-derived outcome, token-authorized hint depth, signed wrong-guess count and resolution type. It also commits to SHA-256 digests of the signed pre- and post-resolution progression tokens. Its HMAC key is domain-separated from Universal Daily progression and other Custom cookie/progression keys. It does not contain canonical answer IDs, names, raw progression tokens or future hints.

Receipts are **not** competitive result submissions and not a proof of one uninterrupted honest first play. Custom progression remains stateless and replayable, so independently valid terminal receipts can be replayed/branched. Before enabling result storage, a distinct admission stage must address whole-attempt continuity/first-write-wins, reject creator or invalid creator-browser markers, verify signed terminal facts against the frozen issued puzzle, and derive points on the server. This stage adds no public results-write API, DB writes, comparison read, public creator UI or new access grant.

## Private Custom Nine complete-attempt evidence verification (staged)

The server-only `createCustomNineAttemptEvidenceVerifier` validates a bounded envelope of exactly nine ordered records, each containing a `cnr1` terminal receipt and its before/after signed progression tokens. It checks receipt HMACs and token HMACs in their separate Custom-only domains, hashes against each receipt's predecessor/successor commitments, exact challenge and `points-v4` identity, frozen ordered initials, token-authorized hint depth and strike counts, engine-correct terminal outcomes, strikeout/Give Up out-count effects, between-batter continuity (pitch number and out count), and ninth-batter completion. It passes only the verified terminal facts to the existing engine `validateDailyCompletedResult` to derive native normalized points-v4 scoring. This verifier performs no database I/O or HTTP handling; malformed evidence raises a generic error, never private puzzle information.

**Limitation, enforced by the release sequence:** The current stateless HMAC protocol can issue more than one legitimate signed branch from an earlier checkpoint. Two independently valid branches can pass this nine-batter consistency verifier; it **does not prove first play, unique session identity, or replay resistance**. A future competitive write must introduce a separately reviewed authoritative monotonic-attempt/first-write policy (or an explicit acceptance of weaker anonymous integrity), plus creator-browser exclusion, before exposing any result submission. No private result table writes, new public routes or anonymous grants are enabled by this checkpoint.

## Public bootstrap

The Daily server runtime can create a new-session bootstrap for exactly one of two approved current modes: default Daily Nine `points-v3` or Classic Inning `classic-inning-v1`. The selected ruleset is returned explicitly as `rulesetVersion` and is signed into the first progression token and every authorized hint checkpoint. The public `/` page requests `points-v3`; `/classic` requests `classic-inning-v1`. Both routes use the same Pacific date/puzzle and shared browser game implementation, while their local persistence namespaces remain separate.

A bootstrap receives:

- `rulesetVersion` for the authorized new session;
- puzzle ID, number, date, status, hint configuration, and nine public initials;
- one opaque signed progression token for the first pitch;
- one authorized hint bundle for the first pitch only.

The active hint bundle contains:

- current pitch number and already revealed depth;
- all four current-batter hint labels/values;
- signed checkpoints for only the later reveal depths still available from the current claims.

It contains no answer ID, answer name, reveal record, or future-batter hint. Existing valid `points-v2`, `points-v1`, and `legacy-inning-v1` signed sessions retain their own policies even though those compatibility rulesets are not selectable for a new bootstrap.

## Canonical player search

### `GET /api/players/search`

Returns sanitized canonical candidates. Search aliases help retrieval but do not define reveal names. Genuine duplicate visible names receive career years only; teams and positions are not shown in public guess results.

Normalized queries consisting solely of two or more separated single letters return HTTP 200 with `{ "results": [] }` through the shared engine search policy. Direct HTTP calls receive the same initials-shortcut restriction as the browser. Ordinary name fragments and aliases retain the existing response contract.

Search-candidate construction is owned by the search route/runtime path. It is not initialized merely because `/api/daily/resolve` is invoked.

### Short public player lookups

The shared search picker can request an individual prebuilt response using `GET /player-suggestions/v1-guess-<letters>.json` for one or two lowercase ASCII letters, or `GET /player-suggestions/v1-lineup-<letters>.json` for exactly two. The web build writes 1,378 fixed files under public/player-suggestions. Keep them out of source control, server prerender manifests and timed regeneration. Local development uses live search. Only the path determines the response. The build uses the same canonical candidates, engine, ranking mode and public JSON as the live route. No account, active lineup, hints or reveal records participate. Never embed the responses in client bundles or preload them.

Trim as before and lowercase only those ASCII keys. Keep all other searches on the existing query endpoint, including separated initials and non-ASCII input. Use the existing same-origin credential policy so protected Previews work. Request no browser storage. The files are public, identical across accounts and never set cookies. The short key is visible in the request path, including provider access logs. The application records no typed queries. After a failure, Retry uses the original live route for the rest of that mounted picker. Keep the original endpoint available for clients from previous deployments.

## Active hint-bundle restoration

### `POST /api/daily/hints`

Request:

```json
{ "progressionToken": "opaque-signed-token" }
```

The server verifies the token and returns the bundle for exactly the authorized current pitch, strike count, reveal depth, and signed ruleset.

```json
{
  "hintBundle": {
    "pitchNumber": 3,
    "revealedCount": 2,
    "hints": [
      { "slot": 1, "hintType": "main_decade", "hintLabel": "Main decade played in", "hintValue": "2000s" }
    ],
    "checkpoints": [
      { "revealedCount": 3, "progressionToken": "opaque-token" },
      { "revealedCount": 4, "progressionToken": "opaque-token" }
    ]
  }
}
```

The response is `private, no-store`. It is used only to restore a compatible saved at-bat whose current bundle is no longer in memory. It rejects invalid, completed, cross-date, cross-puzzle, or arbitrary-future claims.

## Legacy one-hint route

### `POST /api/daily/hint`

This compatibility route still verifies one token and returns one hint plus one successor token. The active web client no longer calls it when the player presses Hint. Production build QA rejects the exact legacy route string from client chunks.

## Daily resolution

### `POST /api/daily/resolve`

Guess:

```json
{
  "progressionToken": "opaque-signed-token",
  "submittedPlayerId": "canonical-or-legacy-player-id"
}
```

Give Up:

```json
{
  "progressionToken": "opaque-signed-token",
  "giveUp": true
}
```

Response:

```json
{
  "result": {},
  "reveal": null,
  "progressionToken": "next-opaque-token",
  "hintBundle": null
}
```

Every resolution response, including rejected requests, includes a diagnostic `Server-Timing` header of the form:

```text
Server-Timing: daily-resolve;dur=<milliseconds>
```

`daily-resolve` measures route-handler processing after the serverless module has initialized. Comparing it with real-browser end-to-end latency therefore helps isolate remaining browser/network/platform-startup overhead. It does not change the JSON contract, does not make the response cacheable, and contains no puzzle, player, answer, reveal, credential, or signing data.

Behavior:

- incorrect guess: no reveal, successor token with one additional strike, refreshed bundle for the same pitch and strike count;
- correct guess: current reveal, successor token, next-pitch bundle unless complete;
- third strike/Give Up: current reveal, recorded out, successor token, next-pitch bundle unless complete;
- all point rulesets complete after the scheduled ninth at-bat, even if three strikeouts have already been recorded;
- `classic-inning-v1` and `legacy-inning-v1` use the engine-owned non-points completion policy: third recorded out or scheduled ninth at-bat, whichever comes first;
- every completed successor token returns `hintBundle: null`, so Classic never authorizes a later batter after out three.

The server transport delegates this completion decision to engine `isDailyGameComplete`; routes and React do not duplicate the three-out rule.

Canonical-format submitted IDs are compared directly with the server-only canonical answer ID. This avoids loading the full canonical player index for the ordinary public-search path. A noncanonical/legacy submitted ID is still validated through the canonical redirect boundary; unknown or excluded legacy IDs are rejected. A syntactically valid but nonexistent canonical ID is simply an incorrect anonymous guess. This does not expose the answer or create a score advantage, and it avoids turning full-universe identity validation into a per-guess hot-path cost.

Terminal responses load only the deterministic reveal shard for the canonical answer ID. They do not require the full player index solely to locate that shard. Search and legacy redirect behavior continue to use the full canonical runtime when those capabilities are actually needed.

The browser does not submit pitch, hint depth, strike count, out count, or ruleset version independently. The signed progression token remains authoritative for those claims. After a terminal response, the browser derives the awarded point display from the engine policy and the server-verified reveal/strike facts. For points-v3, a correct resolution awards max(0, 7 - hints revealed - wrong guesses); a third wrong guess or Give Up records K and 0. The route does not duplicate a client-trusted point value.

## Local Hint action

The active client performs no HTTP request on Hint click. It:

1. finds the next current-batter hint in the already authorized bundle;
2. reveals it locally;
3. replaces the current progression token with the matching signed checkpoint.

The checkpoint preserves the server-selected ruleset as well as pitch, strike, and reveal claims. Scoring/completion therefore still uses server-verifiable progression on the later resolution request.

## Token contract

Claims contain only contract/ruleset version, puzzle ID/date, current pitch, reveal count, strike count, recorded outs, and completion. Tokens contain no hints or answers.

Valid pre-ruleset tokens normalize to `legacy-inning-v1`. Valid `classic-inning-v1`, `points-v1`, `points-v2`, `points-v3`, and `points-v4` claims round-trip without reinterpretation. Ruleset identity is signed and cannot be changed by a client without invalidating the token signature. Tokens are stateless and replayable; anonymous scoring is not tamper-proof. The runtime now issues points-v4 bootstrap claims for `/` and Classic claims for `/classic`; historical signed claims keep their original exact ruleset.

## Completed-game result submission

### `POST /api/daily/results`

This anonymous endpoint accepts exactly one completed-game submission for an exact supported result ruleset: `points-v3`, `points-v4`, or `classic-inning-v1`. It is not called per hint, guess, or at-bat. H3 permits exact v3/v4 browser completed-result delivery records (plus retained Classic where enabled) under separate ruleset keys; after H5b the ordinary public Daily creates v4 records while existing v3 records remain immutable and separately keyed.

Request contract:

```json
{
  "schemaVersion": 1,
  "submissionId": "stable-client-id",
  "puzzleId": "stable-puzzle-id",
  "puzzleDate": "2026-09-17",
  "puzzleNumber": 144,
  "rulesetVersion": "points-v3",
  "completedAtBats": []
}
```

The route performs only transport handling. Server composition first rejects unsupported schema/ruleset values, invalid calendar dates, and future Pacific dates before loading a puzzle. It then loads the same authoritative public puzzle used by gameplay through the server Daily runtime using the exact routed ruleset, without minting a progression token or building an active hint bundle.

Engine `validateDailyCompletedResult` remains the authority for puzzle identity, ordered native facts, completion consistency, and summary derivation. Client-supplied totals, answer fields, and unknown extras are never persisted as authority. A successful normalized result flows through the 4B first-write-wins service and the server-only Supabase provider.

Responses expose only status/error codes:

- `201 {"status":"created"}`: first successful insert for the submission ID;
- `200 {"status":"existing"}`: identical idempotent retry;
- `409 {"error":"idempotency_conflict"}`: the ID already belongs to a different normalized result;
- `400 {"error":"..."}`: malformed, unsupported, inconsistent, incomplete, future, or mismatched submission;
- `503 {"error":"completed_result_unavailable"}`: known provider/configuration unavailability;
- `500 {"error":"completed_result_unavailable"}`: unexpected server fault.

Every response is `private, no-store`. The route does not return normalized at-bat facts, score summaries, answer IDs/names, hints, credentials, or provider details.

The endpoint is consistency-authoritative, not proof of honest anonymous play. It deliberately does not introduce an account, durable gameplay session, per-action event log, or stronger anti-cheat model. The browser client adapter owns a separate immutable delivery record containing the exact schema-1 payload, one stable `submissionId`, and local delivery status. H3 permits exact v3/v4 browser completion delivery under ruleset-keyed records; gameplay activation is still gated by browser-local provenance, so only a genuine current-session native completion may create a new record while an already-persisted pending record may retry without recreating facts.

## Resolved-at-bat result submission

### `POST /api/daily/at-bats`

This anonymous server boundary accepts one terminal Daily Nine AB observation for exactly `points-v3` or `points-v4`. It is separate from `/api/daily/resolve`; gameplay resolution never waits for this persistence path. H3 permits the browser journal/outbox to produce exact v3/v4 observations under separate ruleset identity. The ordinary public game still produces v3 today because `CURRENT_DAILY_RULESET_VERSION` remains v3.

Request contract:

```json
{
  "schemaVersion": 1,
  "attemptId": "stable-run-id",
  "puzzleId": "stable-puzzle-id",
  "puzzleDate": "2026-09-18",
  "puzzleNumber": 145,
  "rulesetVersion": "points-v3",
  "atBat": {
    "pitchNumber": 7,
    "initials": "RH",
    "outcome": "3B",
    "hintsRevealed": 1,
    "wrongGuesses": 1,
    "resolution": "correct"
  }
}
```

Server composition preflights only object/schema/date/ruleset fields required to route the request and rejects future Pacific dates before puzzle loading. It then loads the same authoritative cached public puzzle used by gameplay using the exact routed ruleset, calls engine `validateDailyAtBatResult` with that exact version, and stores the normalized result through the Daily first-write-wins service and server-only Supabase provider. Client points, answers, timestamps and unknown extras are discarded; the engine derives `awardedPoints`.

Responses expose only status/error codes:

- `201 {"status":"created"}`: first insert for the observation key;
- `200 {"status":"existing"}`: identical immutable retry;
- `409 {"error":"idempotency_conflict"}`: the key already belongs to different normalized facts/metadata;
- `400 {"error":"..."}`: malformed, unsupported, inconsistent, future or mismatched observation;
- `503 {"error":"at_bat_result_unavailable"}`: known provider/configuration unavailability;
- `500 {"error":"at_bat_result_unavailable"}`: unexpected server fault.

Every response is `private, no-store` and contains no normalized facts, points, answer IDs/names, hints, credentials or provider details. This consistency boundary is not proof of a unique person or honest play. Browser attempt identity, atomic cross-tab ownership, immutable outbox/retry and reset/legacy behavior remain authoritative for whether the app sends observations. H3 widens those browser producer paths to exact-version points-v3/points-v4 while preserving the same schema-1 payload and ruleset-keyed journal/lock identity; this is still compatibility infrastructure because the public default remains points-v3.

## Daily Nine comparison reads

**Scorecard snapshot (December 28).** GET /api/daily/comparison/at-bat with pitch=all returns an ordered array of nine schema 1 at-bat envelopes. Validate every slot and the exact exclusion. Server-only `daily_nine_scorecard_buckets_v1` groups resolved observations by slot and points in one snapshot. Include the same puzzle ID, Pacific date, number, ruleset and optional excluded attempt as the per-slot read. A missing slot has zero observations. Preserve distinct partial-game and completed-game cohorts. The caller still checks authorization, eligibility and identity. No browser grants, answer data or cross-player caching. The client cadence for primary Daily is one snapshot on open, reuse during play even for empty slots, refresh at completion and on reopen. Preserve failure recovery and private no-store responses.

### Combined Daily results

On the at-bat route, `pitch=all&include=completed` requires an explicit `puzzleId`, `date` and `ruleset=points-v4`. Only the primary Daily and original archive use this option. After one publication and identity check, apply the same optional `excludeResultId` to the two existing aggregate reads in parallel. Each provider read has a five-second deadline. The populations remain independent. The response is private, no-store, with `scorecard` (nine ordered schema 1 at-bat envelopes) and `completed` (one schema 1 completed envelope). A single failed part is null with HTTP 200. Common authorization errors and complete failure retain the existing error mapping. Never return provider diagnostics.

The browser validates both parts separately against the exact game, ruleset and exclusion. A failed scorecard gets its existing single slots-only retry. A matching completed comparison survives it. On rollback a bare nine-entry array is still accepted and only the missing total is fetched separately. Existing callers omitting the option keep their existing response shapes. The edition credential paths are unchanged.

### `GET /api/daily/comparison/at-bat`
### `GET /api/daily/comparison/completed`

These read-only adapters accept exact Daily Nine comparison rulesets `points-v3` or `points-v4`. They take routing fields only (`date`, `ruleset`, and `pitch` for the at-bat route), load authoritative puzzle identity server-side, and read the exact puzzle + exact ruleset population. Classic, legacy, points-v1 and points-v2 are unsupported at this comparison boundary.

Schema 1 carries exact ruleset identity. At-bat responses return resolved count plus nullable average points. Completed responses return completed count, nullable average total points, and an offset histogram interpreted by the exact ruleset: v3 has 64 slots for 0..63 in one-point steps; v4 has 73 slots for 0..36 in 0.5-point steps. The browser requires response identity to match the request exactly. Fractional v4 values are valid numbers, not rounded integers.

Comparison reads remain `private, no-store`, asynchronous, fail-quiet and off gameplay's critical path. Active-slot prefetch may begin before terminal resolution, but comparison data remains hidden until the user's engine-derived own points exist. Provider/read failures do not block gameplay or result persistence.

## Browser persistence

The browser persists public gameplay state and the current opaque token, not the full authorized hint bundle. On ordinary transitions, the server response supplies the next bundle. On refresh, `/api/daily/hints` hydrates the bundle before the restored at-bat becomes interactive. The historical pre-v4 Daily family (`legacy-inning-v1`, points-v1, points-v2, points-v3) keeps the existing `initial-baseball:daily:<date>` key so already-started old sessions can still restore under the current points-v3 compatibility policy. Current-Daily points-v4 uses `initial-baseball:daily:ruleset:points-v4:<date>:puzzle:<encoded-puzzle-id>`. Its prior date/ruleset key is a backward-compatible read fallback: matching puzzle identity can restore, known other-puzzle identity is ignored, and unclassifiable values remain present/unusable so contribution fails closed. Reset clears the scoped value and matching/unidentified fallback while preserving known other-puzzle state. Future rulesets require an explicit storage/compatibility decision. Points-v4 therefore cannot read, overwrite, clear or reset the historical v3-era value, and points-v3 explicitly rejects a v4 payload. Classic remains in its distinct `initial-baseball:daily:classic:<date>` namespace, while permanent archive saves remain puzzle+ruleset keyed. No H2 path copies, deletes or rewrites an existing save. Persistence is a browser adapter concern; the signed token remains authoritative for ruleset/pitch/strike/reveal claims. Completed-result retry bookkeeping uses the separate `initial-baseball:daily-result-submission:v1:<ruleset>:<date>:<puzzle>` namespace and never mutates the Daily save. The record is written before the first POST and stores the exact submission payload, not merely the ID. A pending record survives refresh and retries the same ID **and the same raw facts** even if current gameplay/replay state differs. The client exposes `allowCreate=false` so activation code can retry an existing record without retroactively creating one from an old completed save. Gameplay reset preserves the independent delivery identity across local replay because a server aggregate row cannot be un-submitted. Resetting local gameplay therefore cannot mint another browser contribution for the same puzzle/ruleset. Terminal delivery status is local bookkeeping, not gameplay or aggregate authority.

Before `POST /api/daily/at-bats` is called from gameplay, a separate version-1 points-v3/points-v4 attempt journal/outbox is persisted under its exact puzzle/ruleset namespace. One long-lived exclusive Web Lock with the same exact ruleset identity owns the contributing run across tabs. Only the owner may write the shared gameplay save or journal; another tab remains passive until takeover, then reloads durable state before continuing. Each terminal commit persists gameplay first, appends the exact immutable schema-1 request second, and only then starts the POST. Reset after any local observation retires the journal before clearing gameplay. Hydration mismatches retire contribution without reconstructing facts. Pre-rollout saves remain completion-only, and existing completed-result records are never rewritten. Missing lock/storage/random-ID capability disables new AB contribution rather than weakening identity. Detailed implementation sequence: `tasks/plans/resolved-at-bat-browser-lifecycle.md`.

## Caching and privacy

- Bootstrap/public page data may use safe revalidation.
- The fully materialized server-only public Daily puzzle is cached by puzzle date with a 300-second safety revalidation window; successful authenticated admin saves invalidate that cache.
- The materialized cache may contain server-only answer IDs and hint data required for authorized resolution, but it is never itself a public response and does not alter bootstrap serialization rules.
- Hint-bundle, one-hint, and resolution responses are `private, no-store`; resolution responses themselves are never cached.
- Resolution responses may expose only the diagnostic `daily-resolve` timing duration above in addition to their normal sanitized body/headers.
- Logs must not include signing secrets, answer IDs, credentials, or full reveals.
- No Redis, replay cache, per-action database write, or durable anonymous session is required.

## Private Daily lineup ChatOps

### Additional official edition ChatOps (source-staged, default OFF)

`POST /admin/daily/editions/chatops` requires both exact-true edition-editor and edition-ChatOps flags, the existing dedicated ChatOps bearer credential, JSON, an empty query, and same-origin Fetch Metadata when supplied. It accepts only a bounded 8 KiB `create` envelope containing a draft, a read-only `lookup` envelope with exact future date and edition key, a `preview` envelope containing the exact occurrence UUID, a `revise` envelope containing that UUID, expected revision and nine ordered canonical player IDs, a `schedule` envelope containing that UUID, expected revision and explicit confirmation, or a separately confirmed `issue` envelope containing exactly `{action:'issue',occurrenceId,expectedRevision,confirmed:true}`. Create and revise never schedule; lookup and preview never write. The trusted `chatops:assistant` actor and existing private editorial service supply validation, lifecycle and revision CAS. Create and revise verify the complete ordered roster against private readback; schedule checks the status and revision readback. **Issue additionally requires exact-true `OFFICIAL_DAILY_EDITOR_ISSUANCE_ENABLED`; disabling this flag denies issuance (404) but leaves private draft review/scheduling independently available. Issue never happens as part of create or schedule**: after separate owner confirmation it reuses `issuePrivateOfficialDaily` to atomically freeze an already scheduled edition, enforce its exact revision, and verify the immutable persisted publication. A new winner returns HTTP 201 and `{result:{status:'created',puzzleId}}`; an already issued exact winner returns HTTP 200 and `{result:{status:'existing',puzzleId}}`. Invalid/stale or provider errors fail closed (400/409/503) without exposing frozen clues. On ambiguous delivery, privately preview/read back the occurrence and publication before any retry; never blindly issue a different draft. Responses are `private, no-store` and may contain future roster identities; errors are sanitized. This **only adds a default-OFF private application issuance action**, not a ChatGPT connector or approved transport, public competition, production migration or activation. Database-atomic Pacific-date protection remains a release gate (#664).

**No additional-edition database/assistant transport ships in this source candidate.** The shared-queue `pg_net` and synchronous SQL HTTP drafts were removed after confidentiality and redirect review, respectively (#666). The private application route remains default-OFF, authenticated and independently verifiable. A secure connector or private application-owned intent transport must be separately designed and reviewed before use; do not put future lineups or reusable credentials in a shared SQL network queue. The primary production ChatOps transport still uses `pg_net` and requires a separate controlled cutover. The #664 database-atomic future-date guard, protected hosted acceptance, and explicit release authorization remain outstanding.

### Primary Daily editor player search and preview

`POST /admin/daily/players` is a private read-only primary editor endpoint. It requires the existing Basic administrator principal and first-party browser context, rejects URL query strings, bounds URL-encoded bodies to 1 KiB, and accepts either an exact `q` search field or the exact `playerId`, `puzzleDate`, and `slot` preview fields. Search returns at most 10 allowlisted candidate records and conservatively signals when the existing search limit was reached; preview requires an existing horizon date and slot, and returns the private game-preview presentation. Responses are private/no-store with no-referrer and sanitized errors. The editor keeps search and candidate selection in page state. Replacing a player remains a separate explicit POST, whose redirect contains date/slot/status but no player identity. This source change does not establish hosted request-body/log redaction or secure the separate ChatOps transport.

### `POST /admin/daily/chatops`

This is a server-to-server operational adapter, not a browser or public gameplay API. It exists so an authorized assistant transport can apply one exact future nine-player lineup without manually replacing nine admin slots.

Authorization uses `Authorization: Bearer <DAILY_CHATOPS_TOKEN>`. The token is server-only, must be at least 32 characters, and is checked before privileged Supabase repository construction. Successful operations use the fixed audit actor `chatops:assistant`.

Request:

```json
{
  "puzzleDate": "2026-09-18",
  "canonicalPlayerIds": ["canonical-1", "canonical-2", "canonical-3", "canonical-4", "canonical-5", "canonical-6", "canonical-7", "canonical-8", "canonical-9"],
  "schedule": true
}
```

The request requires exactly nine unique, reviewed canonical Daily candidate IDs in batting order and an explicit schedule boolean. The route rejects malformed input, unknown candidates, and current/past dates. It ensures a draft exists for the future date, then delegates one atomic lineup replacement to the existing Daily workflow/lifecycle. Published and archived records remain immutable. Replacing a scheduled future puzzle returns it to draft before an explicit schedule transition.

The response returns the persisted puzzle date/number/status/revision, the ordered canonical IDs/display names for readback, and the existing lineup validation result so the assistant can surface repeat/recognizability warnings rather than silently weakening them. It is `private, no-store`.

Supabase remains persistence only. The concrete connected-assistant transport is the non-exposed `private.dispatch_daily_lineup_chatops(text, text[], boolean)` function installed by `supabase/migrations/20260916130000_enable_daily_chatops_transport.sql`. It is `SECURITY INVOKER`, retrieves the bearer token from Supabase Vault at dispatch time, and uses `pg_net` only to POST the JSON request to this route. Execution is revoked from `public`, `anon`, and `authenticated`. The function contains no lineup/lifecycle rules and never writes `daily_editorial_puzzles` directly. Because this repository is public, future lineup payloads must not be transported through GitHub issues, commits, pull requests, or public Actions inputs. Operational details and credential setup are in `docs/operations/daily-lineup-chatops.md`.

## Private admin attempt report

`GET /admin/daily/attempts` renders the private anonymous-attempt table; `GET /admin/daily/attempts/export` downloads the same filtered page as CSV. Both require existing Daily admin Basic credentials before any DB read. CSV returns a 401 Basic challenge for unauthorized callers, 400 for invalid filters, 503 for unavailable reports, and `private, no-store` / `nosniff` on every response. The page is force-dynamic and redirects unauthorized callers to `/admin/auth`; report failures expose no raw provider error.

Filters: `date` defaults to the current Pacific day; optional `puzzleId` selects one exact edition (blank defaults to the stored editorial lineup); `ruleset` is points-v3 or points-v4, default v4. `abAfter` and `completedAfter` are independent opaque attempt/submission ID cursors produced by the report links. Reads scan up to 50 AB attempts and 50 completions per page, join only matching IDs and include completion-only rows separately. The CSV exports this bounded page only, with quoted/formula-neutralized cells, per-slot source and UTC receipt time; the grid displays Eastern receipt times. No named identity, mutation, hidden answer or aggregate recalculation is part of this endpoint.

## Deferred APIs

Completed-result aggregate/percentile reads, accounts, authoritative streaks/leaderboards, and head-to-head/social APIs require separate decisions. Browser result submission/retry is a client workflow over the completed-game POST endpoint, not a separate public API.


## Authenticated archive-beta publication completion

Public archive composition lives at `/archive` (metadata-only recent issued catalog) and `/archive/N` (issued beta bootstrap). Pre-epoch, current/future, malformed-number and missing-record requests fail closed; rendering never issues or regenerates a row. Existing `/api/daily/hints`, hint and resolution transports verify the signed progression token before dispatching beta IDs to the issued-puzzle runtime. That runtime independently verifies exact puzzle ID/date and retains current redaction, hint authorization and scoring. No answer IDs or future-batter hint values enter bootstrap props. Browser saves include exact beta puzzle/ruleset identity; archive gameplay does not submit to current-Daily result APIs or read current-Daily comparison populations. No new API endpoint, schema or permanent launch configuration is introduced.

`POST /admin/daily/lifecycle` retains existing Basic administrator authentication and same-origin mutation admission. For `action=publish` and dates in the explicitly configured disposable beta epoch, it commits the portable editorial publication first, then invokes immutable archive-beta issuance and verifies exact persisted content by date and number. Future published dates may be frozen; this operation exposes no public archive content or future availability.

A successful operation returns a metadata-only 303 redirect with `private, no-store`. A failed archive copy/read-back after publication returns sanitized 503 with a Verify archive copy retry instruction. Retrying the publish operation for an already published beta-eligible record skips the editorial transition and preserves its revision/audit fields, while immutable issuance preserves the first timestamp/content or rejects a conflict. Scheduling and pre-epoch publication retain the existing lifecycle path. Beta-eligible archiving verifies the copy before retiring the published retry path; a failed verification keeps the lineup published. Immutable-content conflict is a sanitized 409 requiring editorial review, not a retryable 503. This is a two-write completion operation, not a distributed transaction; publication is not rolled back after archive failure.

Explicit `POST /admin/daily/archive-beta/issue` remains separately authenticated and restricted to the beta start through the current Pacific date. Both operations share the same server-only issuance/read-back composition; neither serializes answer IDs, clues or provider error payloads. Public route renders never issue puzzles.

## Scheduled current-primary release

`POST /admin/daily/original-primary/release` requires the dedicated `ORIGINAL_PRIMARY_RELEASE_TOKEN` bearer credential. Send the request without a body or query parameters. The server selects the current Pacific date, returns an inactive status before the configured cutoff, and delegates active release to the authoritative original-primary service. A successful response contains only release status and, when active, the puzzle date. The operation does not run legacy archive backfill.

## Completed-day archive rollover

`POST /admin/daily/archive-beta/rollover` accepts existing Basic administrator authorization or the existing `DAILY_CHATOPS_TOKEN` Bearer principal. Cross-origin requests are rejected and authorization completes before repository access. No date, lineup, or cutoff is supplied by the caller: the server determines completed Pacific dates from the explicit beta epoch. It returns metadata-only cutoff/created/preserved/remaining counts and sanitized per-date failure categories, with `private, no-store`; complete runs return 200 and incomplete/unavailable runs 503. Missing/incorrect credentials fail closed with 401/503. Publication and immutable copy/read-back are separate writes; failed copies retry against committed publication without another audit revision. Existing copies/timestamps are retained without clue regeneration. Public catalog/gameplay GETs remain read-only. Scheduler activation belongs to the following private-transport migration, not this endpoint release.

## Official edition issuance boundary

The official Daily publication candidate is server-private. Its clue snapshot includes canonical answers and unrevealed hints. Keep it out of route responses, rendered props and error logs. The server materialization boundary reports only a generic preparation failure. Public routes for additional editions require separate ID-based admission and spoiler-safe projections.

The internal official publication writer takes a trusted editorial occurrence and returns created/existing plus puzzle ID, or conflict. It compares immutable fields and frozen clues on duplicate ID, omitting the database-generated issuance time from replay comparison. A date/edition collision under another ID also yields conflict. Only a future authorized editor action with revision checks may call it.

The server-only exact-ID reader validates each immutable official v1 row and clones its private issued clue snapshot before any gameplay projection. Invalid IDs return no match; malformed stored records and provider failures use a generic error without answers. This reader is deliberately not a public endpoint: future public admission must check the Pacific game date, signed progression, archive practice context, and spoiler-safe one-hint transport before exposing any data.

## Restricted secondary official Daily editorial drafts (source staged, default OFF)

POST /admin/daily/editions/drafts creates one future-date, independently named
nine-player secondary editorial draft. PATCH on the same endpoint schedules an
existing draft by occurrenceId and expectedRevision, after private canonical
clue verification and an optimistic revision compare-and-swap. Creation accepts
puzzleDate, editionKey, editionNumber (2 or greater while legacy primary is
authoritative), optional title, and an ordered canonicalPlayerIds array of nine.
The server allocates the occurrence UUID and derives the date's editorial number.
The authenticated principal, not the request body, supplies audit identity.

Both methods require exact server flag OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED=true,
existing Daily administrator Basic authorization, same-origin mutation,
application/json, a bounded 8192-byte body, and no URL query parameters.
Responses contain only occurrenceId, revision and status with private, no-store.
Invalid inputs, revision races and unavailable storage are sanitized; no hidden
answers or hints are returned. Public play, issued publication, Archive and
the legacy primary remain unaffected. The new editorial database migration,
hosted QA and physical acceptance are separate prerequisites; production
activation requires explicit release approval.

### Secondary draft title revision (server service only)

The server-only `renameOfficialDailyEditorialDraft` adapter normalizes a title
using the same 3–60-character policy as draft creation and changes only that
title plus revision/audit fields. It requires an exact occurrence UUID, a current
PostgreSQL integer revision that can be incremented, and a trusted server actor.
The read and conditional update both require a future Pacific date and
`status=draft`; scheduled/issued drafts, stale revisions and lost races fail
closed. Successful writes preserve occurrence/date/edition identity and all nine
ordered selections, returning only safe status, occurrence ID and new revision.
Even an identical stale retry must reload the current revision; it cannot infer
that another editor's write was its own. Provider errors remain redacted.
The private form adapter below is its only new consumer. It does not change
the existing default-OFF editor flag, database schema, issuance, or release gates.

### Restricted draft title form (source staged, default OFF)

The exact-occurrence review page offers a title field only for a future Pacific
`draft`, independent of clue readiness. `POST /admin/daily/editions/review/rename`
requires the existing exact-true editor flag, first-party same-origin form
admission and Basic admin principal. It accepts only occurrenceId,
expectedRevision and title in a 1 KiB bounded UTF-8 URL-encoded body with no query,
duplicate or unexpected fields. Invalid title/revision values fail before
privileged database construction. The server-derived actor is passed to the
rename service; browser actor/roster/status input is never accepted. Success
redirects with 303 to exact-occurrence review to obtain the new revision; stale
or scheduled drafts produce generic 409 responses. All responses are private,
no-store and vary by Authorization. Rendering the form grants no write authority;
the service rechecks date, status and revision. No schema, issuance, public link
or production activation is added. Hosted/physical acceptance remains pending.


## Official secondary Daily result admission: fail-closed until signed evidence

The existing anonymous Daily at-bat and completed-game submission HTTP
services must not admit \`daily-ed-v1-\` puzzle IDs. Both server-side routing
boundaries reject these reserved edition IDs as invalid_puzzle **before**
authoritative puzzle lookup, score normalization, or database access.
The browser-side result-collection policy agrees and does not create a
competitive attempt for those IDs. Current Daily Nine, Classic, archive-beta
and permanent Archive behavior remains unchanged.

This is a deliberate temporary release gate, **not** final edition scoring.
The current engine validates submitted facts against the chosen authoritative
puzzle but cannot establish which of two identical-roster editions generated
the anonymous attempt. Before activation, separately implement signed
per-edition result evidence, single-attempt/idempotency guarantees and
delayed-live-versus-archive admission as tracked in GitHub issue #566.
Never enable a secondary leaderboard or score-write path merely by teaching
the authoritative loader to find new IDs.

## Server-only released official Daily reader (staged)

Private gameplay reads apply a server-clock Pacific date ceiling in the exact-ID publication query. Missing and future editions produce no puzzle. Only a validated, released snapshot reaches the shared frozen materializer. Unrestricted private editorial readback remains available for scheduling. Gameplay reads alone confer no scoring eligibility.

## Restricted private official Daily issuance command (staged, default OFF)

POST /admin/daily/editions/issue is a separate authenticated server-only
command accepting exactly {occurrenceId, expectedRevision}; the JSON body is
capped at 2048 bytes, requires same-origin Daily administrator Basic auth, and
must not include query parameters. Both
OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED=true and
OFFICIAL_DAILY_EDITOR_ISSUANCE_ENABLED=true are required; otherwise the route
responds with 404 before reading credentials or data. These switches remain
OFF in production.

The server loads the stable editorial occurrence and expected revision, then
prepares private frozen clues and calls the atomic PostgreSQL issuer from the
staged official_daily_editorial_drafts migration. It verifies the immutable
publication by exact ID and frozen clue content before returning only
{status, puzzleId}. A retry of an issued draft verifies the existing frozen
publication without rematerializing clues from potentially updated baseball
data. Conflicts and storage failures return generic private no-store errors.
No public puzzle loader, hints, player identities, guesses, archive admission,
or scoring behavior is activated by this command.

The transaction migration (#559), draft-admin path (#560), exact-ID reader
(#558), hosted QA and independent release checks are separate prerequisites.
Production migration/activation still requires release approval.

## Reserved official Daily result-admission namespace (#566, defensive source change)

The legacy Daily at-bat/completion submission adapters and browser result collection now fail closed for **all** IDs beginning with `daily-ed-`, not solely `daily-ed-v1-`. Future format versions must not become competitive by introducing a new ID suffix before explicit signed, exact-ID A3 admission. This is a reserved namespace check, not proof of game identity and not a score eligibility grant; existing primary, Classic and Archive beta result behavior is unchanged. The official secondary edition practice transport remains separately default-OFF. Production database, schemas, and flags are not changed.

## Restricted secondary Daily editor exact-draft preview (staged)

With OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED=true and the existing same-origin and Basic admin authentication, GET /admin/daily/editions/preview?occurrenceId=UUID returns a private draft's date, edition metadata, revision, nine ordered canonical player IDs and resolved display names. The canonical clue materializer is invoked server-side to derive a non-authoritative canSchedule indicator for a future draft, but no frozen hint values, snapshot, actor metadata or provider diagnostics are returned. Responses are private, no-store and vary by Authorization; invalid IDs fail before private DB construction. GET additionally requires either an exact request Origin or first-party browser Fetch Metadata (`Sec-Fetch-Site: same-origin` or `none`), rejecting cross-site, same-site and ambiguous missing-context requests even when browsers omit Origin. No other admin mutation admission rule is changed.

The preview does not schedule, issue, publish or authorize competitive results. The existing revision-CAS PATCH independently validates clues on the mutation. The separate restricted review page now presents all nine choices and requires explicit confirmation before a revision-checked scheduling POST; this preview GET alone cannot schedule or release an edition. Production flags and schema remain unchanged.


## Authenticated secondary Daily editorial roster review page (staged)

The source-staged server-rendered /admin/daily/editions/review page uses the same OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED exact-true gate, private Basic editor principal and canonical exact-draft preview service as the restricted JSON GET. An editor may enter an immutable occurrence UUID to inspect all nine ordered canonical selections and resolved names, editorial status and revision, and the non-authoritative canSchedule readiness indicator. This page is dynamically rendered, unindexed, and displays no hidden clue values; malformed query parameters are rejected before private database I/O. For a clue-ready draft it presents an explicit reviewed-revision scheduling form, but never schedules merely from an ordinary GET. It additionally requires first-party browser Fetch Metadata (`Sec-Fetch-Site: same-origin` or `none`); missing or cross-site/same-site navigation context is denied before privileged reads even if Basic credentials are cached. The authenticated metadata-only workbench links to this exact-occurrence review; the existing primary editor links to the workbench when the feature gate is enabled. Actual scheduling uses a separate authenticated revision-checked POST.

No scheduling, publication or competitive scoring privilege follows from viewing a draft; the existing scheduling PATCH still requires explicit expectedRevision and revalidates clue readiness. Production flags and database schema stay unchanged.


## Reviewed secondary Daily draft scheduling confirmation (staged)

On the restricted server-rendered /admin/daily/editions/review page, a draft that is still editable and whose nine ordered canonical selections have materializable clues may expose a required I-reviewed-all-nine confirmation checkbox and a Confirm lineup and schedule form. The new POST /admin/daily/editions/review/confirm accepts only a bounded urlencoded same-origin form with occurrenceId, the current expectedRevision and confirmed=yes. It independently authenticates the Basic admin principal under OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED=true, rejects invalid/duplicate/unexpected fields and cross-origin requests before DB work, then reuses the existing scheduleOfficialDailyEditorialDraft backend with its private nine-clue validation and optimistic revision CAS. Success is a 303 redirect to the authenticated exact-occurrence review; stale versions produce a generic 409, provider errors are redacted. Server readiness at rendering time is informational, never a scheduling authority. Two simultaneous confirmations cannot both transition the same draft revision; the already-scheduled exact retry remains idempotent under the backend policy.

This is a source-staged editor operation only. It does not issue the lineup, reveal public clues, activate a new secondary gameplay transport, permit secondary competitive scores or alter existing primary/Classic Daily behavior. A hosted Basic-authenticated review, duplicate-tab revision conflict exercise, and real-device acceptance are still required before enabling the flag.


## Private secondary official Daily editorial catalog (source staged, default OFF)

The restricted editor GET `/admin/daily/editions/catalog?puzzleDate=YYYY-MM-DD` returns a bounded, metadata-only page of secondary editorial drafts for that exact date. Optional `pageSize` (1–100, default 50) and `afterEditionNumber` (positive integer cursor) support arbitrarily many same-date editions without silently truncating the editor’s list. Keyset ordering is by immutable edition number ascending; returned status is draft, scheduled or issued with occurrence ID and revision for subsequent authenticated actions. The route validates each URL parameter and stored row, rejects malformed or duplicated rows, and maps provider failures to sanitized no-store responses.

The database selects only occurrence ID, date/number, edition key/number, title, status and revision. It does not select ordered player IDs, selections, private authors, frozen clues or hint snapshots. Access requires the existing Daily Basic administrator principal, exact request Origin or first-party Fetch Metadata admission (rejecting missing/ambiguous, same-site and cross-site browser context), and the exact server flag `OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED=true`; otherwise it fails closed before database access. The response is private/no-store and varies by Authorization. It is **not a public edition discovery route** and does not issue, edit, publish or activate any puzzle. A separate read-only server-rendered workbench at `/admin/daily/editions` follows the same flag, Basic principal and first-party `Sec-Fetch-Site` navigation requirement; it accepts a validated Pacific date and a page cursor, shows only metadata and a next-page link, and never renders a published gameplay link or a player roster. The existing primary editor links to this workbench only when the flag is enabled. The integrated workbench links to an authenticated, exact-occurrence nine-player review, where explicit scheduling confirmation rechecks the current draft revision. It still does not show hidden player selections in the catalog response. New draft creation and issuance UI controls remain separate staged milestones. Hosted/physical QA, separate scoring admission and production release approval remain pending.


## Restricted secondary Daily draft creation form (source staged, default OFF)

The authenticated /admin/daily/editions workbench now includes a nine-slot Create secondary Daily draft form. It accepts a future Pacific date, arbitrary edition number >=2, stable edition key, optional title and exactly nine ordered canonical player IDs. POST /admin/daily/editions/create accepts a bounded (4096 actual UTF-8 bytes) application/x-www-form-urlencoded body with only the 13 named fields, requires Basic Daily admin authorization, first-party Fetch Metadata or matching exact Origin, and the existing exact-true OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED gate. Extra/duplicate/missing form fields, invalid numbering, cross-site requests and unauthorized access fail before private database reads. The route passes the validated input to the existing canonical createOfficialDailyEditorialDraft service, which independently checks real calendar/slot/duplicate/clue readiness and idempotence. Created or identical existing drafts redirect with 303 to the exact-UUID private review page. Provider and canonical validation failures return generic no-store errors.

Creation itself does not schedule, issue, publish, allow public gameplay or admit competitive scores. The separate review and explicit current-revision confirmation page is mandatory before scheduling; issuance has its own independent gate. The common bounded-form reader is used by both create and reviewed-schedule forms; the latter also rejects ambiguous Origin-less cross-site posts, with no change to existing JSON admin mutation policies. Production flags, schema and provider settings remain untouched. Protected hosted Basic-auth review, multi-tab conflicts and iPhone/Android acceptance remain release gates.


## Reserved secondary Daily leaderboard and comparison read gates (#566)

Existing public Daily leaderboard GET, name submission and personal-rank reads reject all reserved `daily-ed-*` IDs, including unknown future versions, without admitting an anonymous secondary leaderboard population. Leaderboard reads deny explicit reserved IDs before repository I/O, while name and rank operations check the stored completion ID before aggregate reads or name writes. Public AVG/BEAT comparison reads deny explicit reserved IDs before authoritative puzzle lookup and aggregate access; the omitted-ID legacy primary path independently rejects an implicitly resolved secondary ID before querying either comparison population. Existing primary, Classic, permanent Archive and Archive-beta behavior remains unchanged. These checks complement the result-write guards; they do not prove signed exact-ID competitive eligibility or alter any database, issuer or feature flag. The signed A3 requirement in issue #566 remains an explicit separate release gate.

## Restricted reviewed secondary Daily issuance confirmation (source-staged, default OFF)

The authenticated exact-draft review page presents an irreversible issuance confirmation only for a scheduled secondary edition when both OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED and OFFICIAL_DAILY_EDITOR_ISSUANCE_ENABLED are exactly true. The editor first reviews all nine ordered canonical players, exact occurrence ID, and current revision; issuance is not triggered from the metadata-only catalog. POST /admin/daily/editions/review/issue accepts only a 1 KiB bounded URL-encoded form with the exact occurrence UUID, a canonical positive expected revision and confirmed=yes. It requires Basic admin authentication, first-party browser request admission, an empty query, and both independent default-OFF flags before privileged I/O.

The form route delegates to the existing issuePrivateOfficialDaily service, which exclusively enforces scheduled status, revision CAS, immutable clue materialization, atomic PostgreSQL publication and exact frozen-record readback. A verified created or idempotent existing result redirects 303 back to the private review page; stale/conflicting revisions fail with sanitized 409 errors. An already issued edition has no issuance control. No independent issuer, competitive score authorization or published public link is introduced. Production feature flags/schema remain unchanged, and isolated hosted transactional and physical-browser acceptance remain mandatory prior to any release.

If a scheduled selection no longer resolves to a nonempty canonical player display name, the private review page shows a sanitized catalog-repair status and withholds the issuance form. It also refuses an incomplete nine-slot selection list. This is a UI fail-closed safeguard only; the canonical server issuer still revalidates all selections, clue material and the exact revision atomically.

## Bounded Archive beta rollover diagnostics (#615)

The authenticated same-origin Archive beta rollover POST still returns HTTP 503 when any historical source/issuance failure or unprocessed backlog remains; this does not change issuance, publication or legacy score identity. Its private operational error event now records counts by the existing three sanitized failure classes (`missing-source`, `immutable-conflict`, `unavailable`) and at most five date/kind samples, plus the omitted count. No player selections, clues, raw provider exceptions, bearer credentials or unbounded issue list are logged. A successful zero-failure, zero-backlog run logs no error. The confirmed missing 2026-10-16 editorial source and original accepted primary results remain untouched; see issue #615. The change improves diagnosis only and does not waive that missing source, suppress 503, repair historical data or activate official secondary Daily editions.

## November 12 product override — existing on-demand secondary protocol is superseded

The following sections document the retained optional on-demand transport and the active-batter bundle now implemented on the #588 source branch, not a production feature-flag activation. The owner has explicitly chosen production Primary Daily parity for additional official Dailies and matching Custom Lineups. Before merging #588, the exact-ID secondary client/server path must supply the **active batter's four authorized hints plus signed reveal-depth checkpoints** at bootstrap, verified resume and next-batter resolution, so each Reveal Hint action is immediate and local, just as in the live primary game. A technical user may inspect current-batter hints; this is an explicitly accepted casual-gameplay tradeoff. Never expose future-batter hints, canonical answer IDs or names, other puzzles or privileged data before authorization. Exact-edition signed progression, isolated browser saves and #657 competitive score attribution remain separate non-negotiable gates; no secondary competitive writes are approved.

The #588 implementation uses the shared Daily runtime's **active-batter four-hint bundle** and locally consumed signed checkpoints. The optional on-demand transport still exists for compatibility/testing, but is **not used by the edition practice UI**. The source change does not authorize production feature activation; independent exact-head review, signed-playback/answer-safety and physical device QA remain gates. Secondary competitive writes stay OFF until #657.

## Opt-in, spoiler-safe on-demand Daily hint transport (legacy staging, not approved default)

The shared server Daily runtime supports a new opt-in on-demand hint projection.
For that mode, bootstrap, resume and next-batter hint bundles contain only
values already revealed by the signed progression token, and **no presigned
future reveal checkpoints**. The explicit revealHint command remains the sole
transport of the next clue and its next signed progression token. Each
incorrect guess preserves the same partial visibility; an at-bat completion
never preloads the next batter's clue. The private server may still construct
complete hint bundles internally for authoritative resolution.

The legacy-bundle transport remains the default for the public Primary Daily.
The source-staged secondary exact-ID runtime now **explicitly opts into that
same bundle behavior**, with only its current batter's authorized four clues
and signed reveal-depth checkpoints. The optional on-demand projection remains
available to the shared runtime but is not used by official edition practice.
Pacific date admission, exact-ID isolation and physical device QA still apply.

The private exact-ID adapter binds a runtime to one frozen publication and the issued points-v4 ruleset. Its reader must enforce Pacific release eligibility and return the exact materialized puzzle or null. Signed continuation tokens for another edition or ruleset fail before publication lookup. Bootstrap, continuation and terminal play use the shared Daily runtime with the current active batter's complete authorized hint bundle. Competitive admission is gated separately by #657.

## Default-OFF private exact-ID Daily server runtime composition

The web server can compose a private official edition runtime from the existing immutable release-aware reader and the shared exact-ID points-v4 current-batter hint-bundle runtime. The composition factory validates the canonical daily-ed-v1 occurrence ID and requires the exact server-only setting OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED=true **before** obtaining a service-role client or canonical runtime. Every gameplay read re-evaluates release eligibility using the server Pacific clock; future and missing publications yield no puzzle.

This source-staged composition is used by the separately default-OFF exact-ID HTTP and server-rendered practice routes, but is not publicly activated. Even with the private factory flag on, the existing fail-closed secondary score and comparison admission remain active. The separately verified edition-bound signed-attempt provenance in issue #657 is required before public competitive starts. The existing primary Daily, Classic and archive-beta runtime selection and their legacy token/hint contracts remain unchanged.

### Source-staged exact-ID edition gameplay HTTP transport (default OFF)

The route `/api/daily/editions/:puzzleId/:action` is gated by an additional exact server setting `OFFICIAL_DAILY_EDITION_HTTP_ENABLED=true` **and** the private runtime's independent `OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED=true` gate. Both default OFF. Only `GET .../bootstrap?date=YYYY-MM-DD` and strict JSON `POST .../hint`, `POST .../hints`, and `POST .../resolve` are recognized. They compose the immutable-ID, release-aware server runtime, return `private, no-store` data, and reject invalid/unknown actions and payloads. Bootstrap, valid resume and next-pitch responses include exactly four **current-batter** hints and remaining signed reveal-depth checkpoints; the shared browser game reveals each locally without a per-hint POST. The source-compatible single-hint POST remains supported, but the official edition practice UI does not invoke it. No future-batter clue, answer identity or privileged field is serialized.

This HTTP transport is source-only and not an approved player-facing activation. In particular, its `resolve` returns portable at-bat outcomes but makes **no competitive writes, attempt reservation, leaderboard projection or eligibility decision**. Existing result writers explicitly reject all `daily-ed-v1-` IDs pending issue #657's independently verified signed per-edition attempt/score admission. The new HTTP gate must remain OFF until the complete A2/A3 integration, independent review, QA/physical-device verification and explicit production release decision. Primary Daily/Classic/Archive routes are unchanged.

### Source-only browser adapter for exact-ID edition requests

The browser-only `createOfficialDailyEditionHttpTransport(puzzleId)` binds the future client to one validated immutable `daily-ed-v1-` identity. It addresses only the separately gated edition `bootstrap`, `hint`, `hints` and `resolve` endpoints; it never routes a secondary puzzle to legacy `/api/daily/resolve`, exposes score-writing methods or silently falls back to primary Daily. The source-staged bootstrap parser verifies the exact returned puzzle ID/date, points-v4 ruleset, nine answer-free public pitch shells, and the four authorized **current-batter** hints plus ordered signed checkpoints. Resume and resolution responses must contain exactly four current-pitch hints and checkpoints for depths after the verified revealed count; malformed or additional fields fail closed. Server tokens and eligibility remain authoritative on the server, not browser-verified. The shared `DailyInningGame` consumes this browser adapter in officialEditionPractice mode behind the three default-OFF settings. This is implemented but not publicly activated; the signed secondary result-admission gate (#657) remains mandatory before competitive usage.

The exact-ID browser transport independently validates nested public hint and statistics configuration and each single-hint envelope before passing data to the UI. Its default GET and POST transports preserve sanitized typed outcomes: `not_found` for 404, `invalid_request` for other 4xx, `unavailable` for 5xx/network failures, and `invalid_response` for malformed successful JSON. Underlying provider/token diagnostics are not surfaced. These are browser transport error categories, not competitive admission decisions.

The browser transport additionally validates the discriminator-specific at-bat result and the post-terminal canonical public reveal projection (stat lines, seasons, career peaks and known fields). Incorrect guesses must have a null player reveal. Unexpected nested answer-bearing fields are rejected rather than forwarded. This does not validate the server's signed competitive eligibility; issue #657 remains the authority for that later integration.

### Source-staged shared Daily UI for exact-ID practice

The existing Daily Nine component can be rendered with `officialEditionPractice` for an immutable `daily-ed-v1-` ID. In this mode resolution and saved-game restoration use edition-bound server endpoints rather than legacy primary endpoints, while each current-batter Hint tap uses the existing browser-local `revealNextHintFromBundle` and a signed checkpoint without any per-hint network request. Secondary-edition leaderboard/comparison reads and score submissions remain suppressed. Local saves and share links use the edition ID. The separate server-rendered practice route and default-OFF activation gates are implemented, but are not publicly enabled. No competitive admission, database writes, or new scoring rules are introduced; primary Daily and Classic keep their previous behavior.

### Default-OFF official Daily practice route

`/daily/editions/:puzzleId?date=YYYY-MM-DD` is a private, no-index, noncompetitive acceptance page using the existing Daily Nine UI. It requires all three exact server settings `OFFICIAL_DAILY_EDITION_PRACTICE_UI_ENABLED=true`, `OFFICIAL_DAILY_EDITION_HTTP_ENABLED=true`, and `OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED=true`, each OFF by default. It rejects invalid IDs, malformed dates, query extras, unreleased/future editions before rendering an answer-free bootstrap. Gameplay and local saves remain edition-bound; results and comparison populations are not admitted. This page is staged for hosted QA only, not enabled on production or approved for public activation.

### Browser-safe edition identity dependency

The exact-ID browser transport resolves its immutable occurrence-ID and strict real-date validators through the narrow `@initial-baseball/daily/official-edition-identity` export, not the `@initial-baseball/daily` barrel. That isolated module has no selection, clue snapshot, canonical player-data or server imports, preventing browser chunk inclusion of private player catalogs. The original Daily private issuer exports delegate to precisely the same validators; no published identity format or existing ID/date validation changes. The production hidden-answer bundle QA must pass before this is mergeable.

The browser bootstrap decoder also rejects non-positive or unsafe puzzle numbers and metadata statuses other than released `published` / `archived`. Metadata scalar validation occurs before any payload reaches the shared gameplay UI; objects containing answer data are never accepted as number or status fields.

### Server-rendered edition bootstrap boundary

The gated official edition practice page reuses the exact strict public bootstrap decoder before passing any payload into the shared client-side Daily game. Private clue-layout fields, additional player identities, invalid status/number fields and **future-batter** hint/checkpoint fields are rejected at the React server-component boundary; signed current-batter checkpoints are permitted. Tests assert that malicious bootstrap fixtures never reach the `DailyInningGame` client props. This preserves the hidden-answer invariant for initial HTML/RSC, not merely subsequent HTTP responses.

The strict `validateOfficialDailyEditionBootstrap` schema is exported for reuse at the Next.js server-to-client render boundary. A server-rendered official practice page must validate the full public puzzle, hint configurations, nine public pitches, signed progression token, and only the authorized **current-batter** four-hint bundle/checkpoints **before** passing the bootstrap as serialized client props. Unexpected nested private fields fail closed rather than being forwarded.


## Official secondary Daily practice-only results and comparison presentation (#583, staged)

Secondary practice sessions use the same shared Daily Nine at-bat/game engine and preserve each authoritative personal at-bat and cumulative points result. Because these sessions are noncompetitive, the read adapters intentionally never query Daily AVG/BEAT/percentile populations. The React game and completed-scorecard presentation must enforce the same policy: suppress all comparison loading tiles, peer average/percentile tracks, expandable score histograms, leaderboard, and chart disclosures rather than showing an indefinite loading state. The private practice UI still supports spoiler-aware reveal of already completed players and the standard personal score/share flow; primary Daily, Classic and Archive-beta competitive comparisons are unchanged. The official edition practice route remains strictly default OFF and is not publicly activated without separate complete hosted/device and answer-integrity acceptance.

The source-stage same-date edition storage regression additionally asserts that exactly identified secondary editions never share browser saves, reset boundaries or gameplay ownership keys with one another, current primary, Classic or Archive beta. Both retained and unknown future `daily-ed-*` IDs remain excluded from competitive result collection. The unit test does not substitute for real multi-tab Safari/Android acceptance.

## Private official-edition date catalog (staged, no public route)

The web server now has a private metadata-only date catalog reader for
immutable official Daily publications. It accepts a valid Pacific game
date and pages by increasing editionNumber, returning up to 100 records
per request and an edition-number cursor if more results exist. It does
not impose a maximum number of editions per date: consumers must continue
through the pages for complete archive/date discovery.

The database projection is restricted to puzzle_id, puzzle_date,
puzzle_number, edition_key, edition_number, title, schema_version and
ruleset_version. It never reads frozen clue snapshots, canonical player
IDs or hint values. Each row is validated against the existing Daily
identity, date/number, slug, title and ruleset rules. Provider failures
and malformed metadata are sanitized; the reader fails closed rather
than returning partially verified pages. Future Pacific dates return
empty results without querying the database.

This is only a server-private discovery adapter: it does not activate
public browsing, a share link, editor access, public gameplay, Archive
routing, or secondary edition score admission. The legacy primary is
not included or changed. Public date/edition browsing and full
archive grouping require separately reviewed UI and server admission;
the immutable official publication store and rollout flags remain
release-gated.

The private cross-date official Archive catalog groups metadata for completed Pacific dates only (strictly before the current Pacific game date), descending by date and ascending by edition number. Publication titles are validated against the shared title parser, preserving parser-valid stored text (including repeated interior spaces) instead of rejecting an entire catalog page; invalid titles still fail closed. Its cursor contains the last returned date and edition number so a single date may span pages. The public Archive must also retain historical numbered entries and their device-local results. This private query does not issue play links or change the public Archive.

### Default-off official Daily Archive section (A4, source staged)

The existing public `/archive` page continues serving legacy Archive beta unchanged when the new feature is OFF. A separately gated official edition section may read only immutable past-Pacific-day publication metadata using the server-only, keyset-paginated catalog from #571. It displays each occurrence as `YYYY-MM-DD – Puzzle title` with a secondary exact-ID practice link only behind the four existing exact-true Archive/HTTP/runtime/UI gates; hosted/browser acceptance and release approval are separate; a date may have any number of editions. Its pagination cursor is a validated date/positive edition number pair and never a title or roster hash. The section requires four exact server flags, all default OFF: `OFFICIAL_DAILY_EDITION_ARCHIVE_ENABLED`, `OFFICIAL_DAILY_EDITION_PRACTICE_UI_ENABLED`, `OFFICIAL_DAILY_EDITION_HTTP_ENABLED`, and `OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED`. When any is OFF the official catalog is not touched; when the catalog fails, only a sanitized availability message renders, preserving historical Archive beta access. The public route does not expose frozen clue snapshots, server service keys, live/current-day editions, scores or comparison populations. This staging depends on the shared edition practice route (#583) and is **not a public-release authorization**; integrated/physical QA, the signed A3 admission gate (#566), independent reviews and rollout approval remain outstanding.

The public Archive view ignores unrelated URL tracking parameters while passing only present `afterDate` and `afterEdition` fields to its strict cursor decoder. Partial or malformed cursor fields still fail closed. Current/future-Pacific-day cursors are rejected **before** the privileged Supabase client is constructed, and the same authoritative clock value is passed to the catalog for its independent cutoff check.

## Private legacy-primary Daily publication catalog (#589, source only)

A server-only historical primary reader returns strictly verified publication metadata from the legacy daily_editorial_puzzles table for past-Pacific-day, already-published nine-player contract-v1 records. It selects only id, puzzle_date, puzzle_number, version, lineup_contract_version, status, published_at. It never selects selections, roster, player identities, hints, clues, actor details or results. It validates timestamps against the request clock, published status, immutable date/number consistency and descending unique dates. A 1–100 row (default 30) exclusive date cursor supports bounded pagination. Invalid input fails before private provider I/O; bad provider data fails closed without partial output.

The stored editorial ID (daily-YYYY-MM-DD-v1) is NOT necessarily the legacy gameplay/result puzzle ID, which can be roster-fingerprint or deterministic-fallback based. The reader deliberately exposes editorialRecordId, not puzzleId; it must not be linked or used for competitive admission without proving the historical authoritative identity and preserving existing results. This is source-only with no route, migration or activation, and not a completed unified Archive.

### Verified historical primary gameplay identity — private precursor (#592)

The server-only `verifyPublishedLegacyPrimaryGameIdentity` validates past published editorial identity, publication timestamp, Pacific date, number and all nine canonical ordered selections, then calls the existing `resolvePublicDailyPuzzleSelection` before deriving the opaque roster-fingerprint gameplay ID. A pre-2026-07-22 deterministic-fallback date is rejected even if a published editorial record exists. Invalid/future/stale/unpublished rows and provider failures fail closed; no player selections, hints, secrets or raw provider errors are returned. The verified current published roster does **not** prove all historic accepted results shared one immutable score/gameplay identity; distinct old result populations are preserved. There is no public route, replay link, score reclassification, new schema or enablement from this utility. Historical primary Archive items remain unlinked until separately verified source, route and gameplay acceptance.

## Private primary-and-secondary Archive read-model merger (#589, source staged)

A private, source-only cross-catalog read model takes verified published primary editorial metadata and immutable secondary official edition metadata, orders by puzzle date descending and edition number ascending, and returns date-grouped pages with one exclusive (date, edition number) cursor. Each source fetches one more than the requested final page size (default 30, maximum 99), so a date containing hundreds of secondary editions can resume without duplicates, skipped dates or fixed edition limits. It checks date/number consistency, source identity collisions, malformed cursors and cross-source duplicate editions before exposing a page, redacting provider errors.

The original primary appears as Puzzle 1 **only when independently published editorial metadata exists**, with kind=legacy-primary and puzzleId=null. This is intentional: editorial record IDs are not authoritative gameplay/result IDs, and this merger does not make primary entries playable, admit scores, or silently combine accepted historical score populations. Secondary entries retain immutable exact IDs and titles. The merger is consumed by the shared server-only Archive composition and the existing default-OFF /archive route; the pure merger itself constructs no privileged client and is not A4 release approval. Preserve the original Archive beta as a separate series.

The read-model merger independently enforces each source's requested row limit and rejects secondary puzzle IDs repeated across different edition numbers, including the lookahead row. These are separate invariants from duplicate (date, edition) detection. The entire module is server-only to prevent client-side use of private source adapters.

## Unified historical official Archive date-grouped presentation (#589, staged)

The source-staged `UnifiedOfficialDailyArchiveSection` renders exactly one historical official Daily Archive from the verified primary/secondary metadata merge, grouped newest Pacific date first, with primary `Puzzle 1` and arbitrarily many immutable secondary editions. Published secondary entries now link to the existing exact-ID, date-bound practice route when the entire Archive is enabled; their title and immutable identity come only from verified publication metadata, never clue or score data. Legacy primary editorial publication records are intentionally **unlinked** with an explicit replay-unavailable label until the historical game ID, clue snapshot and result-population continuity are verified. Pagination uses the complete date/edition keyset in `afterDate`/`afterEdition` query fields, including continuation within one date. It renders titles as escaped text, has no direct Supabase access, score writes, hidden answers or comparison aggregates, and is now wired to the single existing default-OFF /archive route. The earlier #587 secondary-only renderer/test have been deleted, rather than shipping two competing official Archive sections.

## Unified official Daily Archive service-only composition (#589)

A distinct server-only unified-Archive reader composes the verified legacy published-primary catalog with immutable secondary publication metadata using **one Supabase service client and one Pacific request clock**. It reuses exactly the existing four default-OFF Archive/practice/HTTP/private-runtime flags and strict date/edition cursor decoding; OFF or invalid/current/future cursors cannot construct a privileged database client. Each catalog queries only publication metadata (not clue snapshots, player selections or score data); the merger keeps unverified historical primaries as unlinked `puzzleId:null` and exact secondary practice IDs intact. The existing default-OFF /archive route now consumes this service and the unified renderer. Historical primaries remain unlinked and beta remains a separate section on the same page. Errors are sanitized and preserve beta listings; route wiring alone is not public release approval. Neither this composition nor metadata discovery grants signed A3 scoring admission.

## Unified official Daily Archive route staging (#589)

The existing `/archive` page preserves the legacy Archive beta experience with all four new server gates OFF and performs zero unified publication access. When all gates are exact true, one official historical section groups verified published primary placeholders and secondary exact-ID/date practice links by Pacific date, using the same date/edition keyset for pages split within one date. It discards unrelated tracking query keys but rejects incomplete/malformed cursor data before privileged client construction. Legacy primary entries remain **unlinked**, marked unavailable for replay until their exact historical gameplay and scoring identity is independently established. The browser emits secondary practice URLs only within the four-gate Archive; the destination independently rechecks its three practice flags, exact ID, date and released publication. Hosted/physical acceptance remains a release gate. A private source error does not reflect secrets or block Archive beta. The former secondary-only renderer/test and private reader were removed; there is no second official Archive implementation. This staged route does not grant A3 score admission, apply a DB migration, or activate production flags.


### Practice-link prerequisite (Codex review, source-only)

Historical primary entries remain **non-clickable** until their exact gameplay ID and clue/result continuity are proven. The older Archive source removed secondary links because the practice route was absent, avoiding 404s. Following the source-integrated #608 exact-ID practice route, the new A4 navigation displays only validated secondary publication ID/date practice URLs while all Archive gates are active. The practice route remains independently gated and noncompetitive. Neither a local route test nor a READY Preview substitutes for protected hosted HTTP/physical-device acceptance and rollout approval. A historical primary additionally requires authoritative gameplay ID and clue/result continuity proof. No competitive score admission or public enablement follows from the Archive display.

## Private account My Creations keyset pagination (source-stage, default OFF)

The existing verified-account-only `GET /api/account/creations` returns a first page of up to 40 immutable Custom v2 challenges. The same endpoint accepts one optional `cursor` query parameter to request older entries; any other, duplicate, empty or malformed parameter fails closed with HTTP 404. All pages require the existing trusted Origin/Auth configuration and a server-verified nonanonymous creator account; missing authentication returns 401. The account ID is taken exclusively from the verified session and never from a query or a browser-supplied owner ID.

Response: `{ "creations": [{ "puzzleId", "title", "issuedAt" }], "nextCursor": string | null, "accountScope": string }`. The 64-character SHA-256 presentation marker is purpose-separated from other account uses and derived exclusively from the verified account UUID. It is not an authorization token or database filter and does not expose the UUID. Only safe, typed display metadata is projected from `custom_nine_issued_challenges`; hidden players, clue snapshots, owner capabilities, creator UUIDs and private result data are excluded. `nextCursor: null` means no older page. The server performs deterministic keyset traversal by `issued_at DESC, puzzle_id ASC`, matching the isolated-QA `custom_v2_verified_creator_recent_idx` index (the second key breaks same-timestamp ties); the two-key cursor avoids skipped or duplicated entries when multiple lineups share an issuance timestamp and avoids offset drift if a newer lineup is created. The cursor is bounded and carries only the previously returned timestamp and immutable puzzle ID. It is **not an authorization token**; every page rechecks the verified account and scopes the service-role SQL to that account and schema version 2. The reader fetches at most 41 projected rows to determine whether another 40-row page exists.

The private account UI appends older lineups on demand, validates response structure, deduplicates IDs defensively and provides a retry path for later-page failures. A newly expired account session clears its displayed list instead of retaining private metadata. If another tab switches accounts between page requests, a changed `accountScope` clears all retained rows and the cursor and asks the visitor to reload; pages from two accounts are never appended together. Source integration does not enable account creation, Custom publication, guest scores or production flags. Hosted authenticated QA, device acceptance and explicit launch authorization remain separate gates.


`scripts/qa-my-creations-pagination-browser.mjs` bundles the actual My Creations component and browser fetch path using the existing Vitest/Vite toolchain, then verifies eight mounted Chromium scenarios: 390px and 1280px viewports, unchanged or switched account scope, and empty or populated later pages. It uses a fresh browser context per case, an ephemeral loopback-only HTTP fixture and synthetic metadata; external requests and service workers are blocked. CI reuses the existing pinned QA-only Playwright installation. It does not sign in, use database credentials, exercise hosted ingress, capture screenshots/traces, or establish physical-device acceptance. A browser/fixture failure fails this verification.

## Restricted revision-checked secondary Daily draft player replacement (source-staged)

An authenticated editor may change **one selected player** of a future, still-unpublished secondary Daily draft on the exact nine-player review page. POST `/admin/daily/editions/review/replace` accepts exactly four unique URL-encoded fields: occurrence UUID, the presently reviewed draft revision (zero or greater), a batting-order slot 1–9, and a nonempty trimmed canonical player ID. The form body is bounded to 1024 actual UTF-8 bytes. The exact-true `OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED` feature flag, Basic administrator credentials, first-party Origin/Fetch Metadata and empty query are enforced before any private database access.

The existing server-authoritative editorial draft service reads only the requested draft, rejects scheduled/issued/expired or stale revisions, preserves the immutable occurrence/date/edition identity, substitutes only the requested canonical player, validates all nine unique ordered selections and complete clue readiness privately, and commits a `draft`→`draft` revision CAS update. A matching unchanged player is a verified no-op; concurrent changes return sanitized 409 conflicts rather than silently overwriting another editor. Successful updates redirect to the private review page, requiring another review before scheduling. No private hint snapshot is returned.

Draft rename and replacement refresh the Pacific date immediately before constructing their conditional writes. This narrows a request-spanning-midnight race but does not prove database-atomic timing if execution or lock acquisition is delayed after the application samples the clock. Database-side statement-time enforcement remains release issue #664.

The database trigger and existing issuer continue to enforce immutable published selections. This does not add bulk editing, player autocomplete, public gameplay, secondary competitive score eligibility, an account permission grant, a migration or a production flag change. Isolated hosted multi-tab acceptance and physical mobile editing remain release gates.

## Restricted secondary Daily candidate lookup (source-staged, default OFF)

GET `/admin/daily/editions/players` is an authenticated first-party, default-OFF page for finding canonical player IDs. It rejects query parameters and performs no candidate search in the URL. The client submits a 2–80 character name or alias in a bounded URL-encoded POST body to `/admin/daily/editions/players/search`; the endpoint requires the exact-true editor flag, Basic admin authorization, first-party request metadata, an empty URL query and exactly one `q` field. It returns at most 25 projected identity-only matches with private no-store and no-referrer headers, or a sanitized error. It does not expose hidden clues or mutate a draft.

On the exact-draft review page, the same lookup operates inline. Selecting a clue-ready candidate populates the replacement form in memory; neither the query nor selected player is written to a navigation URL. The editor chooses a slot and explicitly submits the existing one-slot replacement against the displayed revision. Server-side CAS, validation and scheduling confirmation remain unchanged. Player search requires JavaScript; hosted authorization, browser and device acceptance remain release gates. This does not activate a feature, authorize a migration, or establish privacy of server/access logs for request bodies.


### Current-day official Daily edition choice (A4, default OFF)

The existing Daily Nine at `/` remains the primary, guest-playable default and Classic remains separate. A source-staged, unindexed and server-rendered `/daily/editions` page lists only today's **Pacific-date** immutable official secondary publication metadata, with bounded 30-per-page keyset continuation by positive `afterEdition`. A primary `/` link is always shown. With the existing default-OFF practice route source integrated, each published secondary title links only to `/daily/editions/:immutableId?date=YYYY-MM-DD` when all four chooser flags are true; the destination separately checks exact identity, date and release. Each link is labeled practice-only and never claims competitive score submission. The page includes no unrevealed hints and admits no competitive scores. Positive protected-hosted and device navigation acceptance is still required before enabling any flag. Unrelated query tracking parameters are ignored; a continuation keyset carries both the positive edition cursor and its authoritative Pacific puzzle date. Partial, malformed or stale-across-midnight cursor pairs fail closed before any privileged client or catalog read, rather than accidentally skipping new-day editions. The page provides a no-secret first-page restart link on failure. Valid current-day cursors remain date-bound, and the existing catalog independently enforces identity, ordering, date, metadata schema and answer-free selection. The current home shows the chooser link only in the Daily Nine mode when all four exact server flags are `true`: `OFFICIAL_DAILY_EDITION_CHOICE_ENABLED`, `OFFICIAL_DAILY_EDITION_PRACTICE_UI_ENABLED`, `OFFICIAL_DAILY_EDITION_HTTP_ENABLED`, `OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED`. All remain default OFF. This is metadata navigation only, not signed A3 competitive admission; competitive score admission under #566, protected-hosted/mobile navigation acceptance, and production authorization remain separate release gates.

## Default-OFF practice navigation from the unified Archive and current-day chooser (A4)

The shared exact-ID official practice route is source-integrated in #608. The staged Archive and today-chooser UI now render published secondary metadata as encoded `/daily/editions/:puzzleId?date=:PacificDate` links **only inside their already gated section/page**: Archive requires its four exact-true flags, and the chooser requires its separate four exact-true flags. The destination independently requires its three practice/HTTP/private-runtime flags, validates the one-field date query and immutable `daily-ed-v1-UUID`, and uses the existing released-publication reader and signed practice gameplay. Archive links retain the historical immutable publication date; the current-day chooser uses its server-authoritative Pacific date. No answer, clue, result, user identity, score, or server secret is placed in the URL.

Legacy-primary entries remain plain-text/unlinked, because an editorial record ID is not an established historical gameplay/scoring ID. Issued secondary gameplay is **practice-only**: browser result collection, per-batter/completion competitive submissions, leaderboards and comparisons remain fail-closed under A3 issue #566. The existing beta Archive and primary Daily are unchanged. Source tests cover positive exact-ID/date links, default-OFF/no-private-I/O gates, escaping of editor titles, absent legacy-primary links, and existing route validation. This staging does **not** authorize production flags, official migrations, real account/Auth release, or public competition. Protected hosted QA and physical Safari/Android navigation and rollover remain required.

## Custom v2 first-result guest display transport (source-only, default OFF)

`GET /api/custom-lineup/challenges/:puzzleId/completion/display` returns `{status:"not_set"}` or the original immutable `{status:"saved",mode:"named",displayName:"..."}` / `{status:"saved",mode:"anonymous",displayName:null}` only for the exact signed noncreator first-attempt browser after private SQL readback. Query strings and conflicting Origin are rejected. `POST` accepts only bounded (4 KiB UTF-8) same-origin `application/json` with exactly `{mode:"named",displayName:"..."}` or `{mode:"anonymous"}`. SQL validates complete N-row points-v4 admission, summary/award parity and irrevocable first write; exact retry returns `200 existing`, new choice `201 created`, and a conflicting choice is rejected as SQLSTATE 23505 and exposed only as sanitized HTTP 503 (not an `existing` success). Other failures are redacted. Both exact-true server switches are required and remain OFF. `Cache-Control: private, no-store`, `Vary: Cookie`, `nosniff` and same-origin referrer/cross-origin resource policies protect private responses. Neither endpoint accepts/returns submission IDs, scores, hidden player/hint data or account profile claims. Public activation requires separate SQL, Auth, cross-tab and physical device acceptance.

## Default-OFF Custom v2 guest completion display UI (source-staged)

The unlisted v2 game page passes `completionDisplayEnabled` only when both exact-true gameplay and display HTTP gates are enabled. The authoritative first-attempt `/attempt/submit` returns `created` or `existing` on success; only then does `CustomLineupGame` set its admission state to `saved` and render the browser completion-choice panel. Failed or pending results cannot offer a name. It uses an exact-challenge same-origin, no-store GET/POST transport to choose a shared-valid 1–32 UTF-16-unit display name or Anonymous, once. It sends no score, submission ID, roster, clue, signed progression token or account identity. On uncertain POST, the client re-reads the saved server-authoritative first choice before retrying and never overwrites locally. React escapes plain-text names. Refresh restoration is limited to the exact signed browser, without public leaderboard name display or nickname/account linking. This is **source-only, disabled in production**; independent reviews, isolated migration/transaction QA, physical Safari/Android, browser security and abuse acceptance are pending.

### Secondary Daily competitive gameplay candidate (#657)

The server stages `POST /api/daily/editions/:puzzleId/competitive/:action` behind both `OFFICIAL_DAILY_EDITION_COMPETITIVE_HTTP_ENABLED=true` and `OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED=true`. Both default off. Each request requires HTTPS, a matching Origin, and a bounded JSON body. Responses carry `private, no-store`. The server requires a dedicated `OFFICIAL_DAILY_COMPETITIVE_SECRET` for the edition-scoped browser credential and signed progression. With that credential, players may start or resume any released edition and read their completed scorecard without a gameplay deadline. Production policy and rollout require approval.

| Action | JSON fields | Behavior |
| --- | --- | --- |
| `bootstrap` | `date` | First contact returns HTTP 428 with an edition-scoped, host-only, HttpOnly, Secure, SameSite=Strict cookie. Repeat with the same edition credential to start any released edition or resume the original attempt with its current-batter hints, regardless of elapsed time. Future editions remain closed. |
| `hints` | `progressionToken` | Reads the saved attempt and returns the authorized current-batter bundle for resume. Individual hint taps still use the local signed checkpoints. |
| `resolve` | `progressionToken` and either `submittedPlayerId` or `giveUp: true` | Reads the saved attempt, checks the signed play and durably advances it. The ninth terminal play and engine-derived scorecard commit in one transaction. Identical response-loss retries recover the same result. |

The edition, browser reservation and server-issued attempt govern score attribution. A missing cookie on a gameplay action or an invalid cookie is rejected. The player interface still uses its existing practice transport. First-entry setup, multi-tab cookie establishment, hosted PostgREST acceptance, shared UI integration and physical-device parity are release gates. An anonymous cookie cannot establish a unique person.


A source-staged browser adapter for this transport retries the exact `428 {"error":"cookie_required"}` response once with same-origin credentials; it does not clear, overwrite or read the HttpOnly credential, and never sends score, at-bat facts or browser identity. It validates the four current-batter hints, checkpoints, and public puzzle/resolve responses using the existing practice parser. Unlike practice-first-entry validation, competitive bootstrap may legitimately return a later batter or an advanced local reveal depth. This is **not** authority to reset the UI to batter one: a future caller must reconcile the returned signed progression against the correct local scorecard and authoritative completion, fail closed when reconciliation is impossible, and isolate practice and competitive save semantics. The adapter is not yet connected to the player page; public activation is still disabled.

An existing edition credential can request `POST /api/daily/editions/:puzzleId/competitive/scorecard` with only the issued date. The service reads the existing reservation and verifies its stored signed transcript against the released puzzle. Both responses include one display name per resolved pitch. The active response includes normalized terminal at-bats, revision, current strike count, signed progression and the current hint bundle. The completed response includes all nine normalized at-bats and the engine-derived summary. The read neither reserves an attempt nor advances progression.

### OAuth-authenticated secondary Official Daily MCP connector (#666, source-only)

The default-OFF remote MCP endpoint \`POST /api/official-daily/mcp\` uses
stateless Streamable HTTP with a bounded 8 KiB JSON request envelope and
\`private, no-store\` responses. \`/.well-known/oauth-protected-resource\`
advertises the exact configured HTTPS resource and separate Supabase OAuth
authorization server only when the editor and MCP flags are both exact-true.
The server requires a valid signature against that QA Supabase issuer's
asymmetric JWKS, exact resource \`aud\` and \`iss\`, unexpired JWT, authenticated
role, exact approved OAuth \`client_id\` and single-editor UUID \`sub\`.
Neither a normal Supabase user JWT for \`authenticated\` audience, a primary
ChatOps bearer, a token for another client, a wrong-host Origin, nor missing
configuration is accepted. Unauthenticated MCP requests receive a standard
OAuth resource-discovery challenge, not future roster content. Host, Origin,
Fetch Metadata and query path are checked before credential handling.
The endpoint never accepts an arbitrary network destination or stores
assistant payloads in an asynchronous database queue.

The nine MCP tools are \`search_official_daily_players\`,
\`create_official_daily_draft\`, \`lookup_official_daily_draft\`,
\`preview_official_daily_draft\`, \`revise_official_daily_draft\`,
\`list_official_daily_drafts\`, \`rename_official_daily_draft\`,
\`schedule_official_daily_draft\` and \`issue_official_daily_draft\`.
These use precisely the same existing canonical search, draft validation,
revision CAS and immutable SQL issuer as first-party editorial services.
Discovery returns metadata only within a validated date range of at most 31
calendar dates, with optional title substring, edition and status filters and
a date/edition continuation cursor (including empty filtered pages). A rename
requires the exact future draft UUID and revision, uses the existing title CAS,
and checks title, roster and immutable identity on readback. Rename never
schedules or issues.
Create/revise cannot schedule; schedule and issue require distinct owner
confirmations and exact revisions; issuance additionally requires the
existing exact-true issuance kill switch. The issue tool returns only
\`created\`/\`existing\` and immutable \`puzzleId\`; there is no clue serialization
in its output. On response loss use private authoritative readback; do not
assume a timeout implies no write. All input validation and service errors
remain sanitized.

This is a **source candidate** and not evidence of a connected ChatGPT
plugin, OAuth authorization-server setup, hosted QA acceptance, production
permission, editor activation, issued edition or scored play. Existing
primary Daily gameplay and primary ChatOps paths remain unchanged.

### Private named Daily batch candidate (#666)

Preview only, disabled by default. The batch workflow allows one explicit owner confirmation
covering both scheduling and irreversible issuance of the exact ordered review. Individual editor
routes retain separate confirmations. The private database report is authoritative for batch
processing outcomes. A verified publication is distinct from public availability.
A changed unfinished draft requires an advanced revision and a new explicit review; the private
operator reset invalidates stale tickets/leases and retains prior approval evidence and completed
siblings. Already issued readback uses immutable identity and ordered canonical IDs.
The notification endpoint accepts only a disposable ticket and returns no editorial content.
See [operator sequence and remaining gates](../../tasks/plans/private-daily-batches.md).


## Released official edition comparison reads (competitive gate)

`GET /api/daily/editions/{puzzleId}/comparison/at-bat?date=YYYY-MM-DD&ruleset=points-v4&pitch=1`
and `GET /api/daily/editions/{puzzleId}/comparison/completed?date=YYYY-MM-DD&ruleset=points-v4`
reuse the Daily aggregate response schema. The competitive visibility and global comparison-disable
gates apply before private reads. Exact released ID/date and a valid existing edition-scoped HttpOnly
attempt credential are required; no start, score or name write occurs. The server derives self-exclusion
from the authoritative reservation (attempt UUID for pitch rows; official-prefixed completion ID for
completed rows), never from request parameters. Responses omit the private exclusion ID and use
private, no-store caching. Practice, primary and Archive beta behavior is unchanged. The completed
scorecard and live game share the same aggregate hooks. This source change does not enable production
competition or leaderboard writes; hosted parity and release approval remain required.


### Exact-edition official competitive leaderboard (source staged)

`GET /api/daily/editions/{puzzleId}/leaderboard?date=YYYY-MM-DD&ruleset=points-v4` and same-origin HTTPS `POST` to that path with exactly `{date,ruleset,displayName}` require the existing competitive visibility gate, released exact edition/date and valid edition-scoped signed browser credential (including retained signing keys). The service reads the existing reservation only, derives the immutable official completion ID server-side and matches its stored exact ID/date/number/ruleset before naming or personal rank. Active attempts may read Top 10 but cannot submit a name. No new attempt, primary score submission, caller-selected ID, score or answer is accepted. All responses are private/no-store; errors are sanitized; a same-name retry is idempotent and conflicting replacement is 409. Existing primary endpoints continue to reject reserved edition IDs. Shared playing, fresh finish and restored finish use the same optional name/rank display. Practice and Custom are unchanged. No schema or production flag change; hosted isolation and release acceptance remain mandatory.

### Private original primary snapshots (staged, no public endpoint)

The server captures the composed editorial points-v4 puzzle before play. It checks the original roster-derived ID, date, number, layout and rules, then freezes nine ordered identities, initials and four clue strings per slot. Restoration reuses the frozen gameplay adapter and verifies the expected cohort. Display and reveal metadata still use the existing canonical resolver. A matching reconstruction alone does not authorize historical replay.

The private original_primary_snapshots table accepts one future scheduled primary per date. Only trusted server code validates the full payload and computes the fingerprint. PostgreSQL locks the schedule, checks revision, ordered selections and Pacific date, and assigns issuance time. Application roles cannot update or delete snapshots. The private writer reads the immutable receipt before attempting insertion (the BEFORE INSERT guard precedes uniqueness) and reconciles a failed or ambiguous insert with one exact readback, never a blind second insert. The private reader validates the requested date, cohort, ordered clues, revision and database-issued timestamp strictly before the Pacific release date. Only identical original content and reviewed revision count as existing; changed content or revision conflicts. Absent or malformed receipts fail closed after a failed insert. A private receipt does not grant live or replay authority. The table cannot admit historical cohorts. A staged receipt alone does not lock subsequent editorial edits. The additive sealing migration adds an opt-in same-date editorial marker and a service-only seal RPC. The RPC atomically binds the immutable receipt to the locked scheduled revision, increments the editorial revision, and rejects changed content, noncanonical identity or a non-future date. A sealed row cannot change content or be deleted; ordinary revisioned publish/archive transitions remain possible. Service-role marker updates, TRUNCATE and TRIGGER privileges are denied. Existing schedules and staged receipts are not backfilled. The installation asserts table ownership, RLS and effective permissions; it requires a single migration transaction. The database migration alone grants no application caller or public admission. The explicit editor command below is separate from scheduling; use the marked frozen record for live play and replay only after corresponding reader/replay gates. Keep older cohorts, fallback IDs, beta and secondary populations separate.


### Coherent original-primary read (default OFF, no public RPC access)

The service-only RPC read_authoritative_original_primary(p_date date) returns one private JSON object with editorial (row or null), receipt (joined only via the immutable editorial marker, or null) and observed_at (database wall-clock after the date lock). It requires READ COMMITTED, bounds lock acquisition to five seconds, and denies unreleased dates. The server validates the full result and fails closed on transport, permission, date, identity, revision, roster or receipt mismatch; the JSON object must never be exposed through a public route. The exact-true ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED flag replaces the legacy date-only cache with this authoritative source and opts the Today pages out of the Full Route Cache before bootstrap; flag-off ISR remains unchanged. See [runtime contract](public-daily-editorial-runtime.md) for write fencing, explicit same-day correction, current bootstrap retry and rollout limitations.

### Explicit original-primary sealing (private, default OFF)

POST /admin/daily/original-primary/seal requires both exact-true server flags
ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED and ORIGINAL_PRIMARY_EDITOR_SEAL_ENABLED,
existing Daily editor Basic credentials, same-origin JSON requests (non-browser
clients may omit Origin), and a maximum 2048-byte body. Cross-site and same-site
cross-origin Fetch Metadata, query parameters and extra fields are rejected.

- Review: {"action":"preview","puzzleDate":"YYYY-MM-DD"} returns
  {puzzleDate,puzzleId,expectedRevision,digest} for an unsealed, future,
  scheduled version-one nine-player primary only. The digest binds the exact
  canonical clue snapshot, original ID, ruleset, date, number and editorial
  revision; this is not an answer payload or an authorization credential.
- Confirm: {"action":"seal", "puzzleDate":"...", "puzzleId":"...", "expectedRevision":1, "digest":"..."}
  is the explicit editor approval. Obtain the roster/revision through the existing
  authenticated editorial workflow. The caller must re-preview after any changed
  candidate; nothing is automatically sealed. The service rematerializes with the
  existing primary builder, compares the complete approval and calls the atomic
  seal RPC with the authenticated actor. The RPC rechecks date/revision/roster.
- 201 created or 200 existing returns only status and puzzleId; a previously
  marked receipt can reconcile the identical approval even after rollover without
  regenerating clues. An ambiguous response gets one immutable marker/receipt
  readback, never a blind mutation. A staged receipt alone cannot establish success.
  Invalid input returns 400; stale/changed approval or ineligible candidate returns
  409; provider or inconsistent persisted data fails closed with 503.
  All responses are private/no-store and contain no clue payload or database errors.

No automatic scheduling, new public gameplay calls, historical backfill, Archive
admission or production activation is authorized by this command. Both migrations
must be installed and independently verified before protected QA enablement.

### Private Custom v2 competitive snapshot (source-staged; disabled)

`POST /api/custom-lineup/challenges/{puzzleId}/attempt/comparison` is available only when both `CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED` and `CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED` are exact true. No request body or query parameters; require exact same origin and the signed challenge-specific attempt cookie, reject verified owners and sticky creator-seen attempts. One service-only invoker RPC verifies that the caller's exact completed ledger is admitted, then derives all score buckets and a bounded top-50 leaderboard from the same eligible population. No arbitrary submission ID, raw ledger/answer data, browser digest, owner UUID, or account identity in output. Peer buckets exclude the caller; leaderboard ranks include all eligible completed first attempts, ties share rank. Names appear only for explicit saved named display choices; missing or anonymous choices have null names. Output: issued at-bat count, own points/rank/display name, eligible count, histogram buckets (pitch 0 = total), and bounded leaderboard rows (rank/points/displayName/isSelf). No public Discover listing. SQL/HTTP changes remain disabled and require full CI, independent review, isolated migration/role/hosted acceptance and production approval.

The same route accepts the `x-ib-comparison: active-v1` header for an existing signed, noncreator browser reservation. It returns the issued at-bat count, exact-challenge peer buckets, and Top 10, including a genuine empty cohort. It excludes the requesting reservation and late-marked creators and omits personal rank, credentials, ledger IDs and player data. The client loads it after opening the lineup and reuses it for game and at-bat averages, the resolved at-bat distribution, and the in-game leaderboard. Hint and guess requests remain independent. Calls without this header retain the admitted-result requirement and personal-rank projection.

### Optional per-lineup creator credit (source-staged; disabled)

`CUSTOM_LINEUP_CREATOR_ATTRIBUTION_ENABLED=true` plus the gameplay and creator Auth flags enables a metadata-only alias on private friend links, and the authenticated `GET/POST /api/account/creations/{puzzleId}/attribution` editor. The server verifies account identity through Auth and SQL matches the exact current creator; POST requires exact same origin, JSON `{alias: string|null}` only, 1–32-character shared display parser, null withdraws consent. Alias defaults absent, can be changed/removed at any time and is removed on account deletion. It is per-lineup unverified presentation, not a unique profile handle or proof of ownership. No email, owner UUID, answer, clue or alias in crawler metadata or share output. Existing gameplay, historical issued rows, and public Discover remain separate. All database table and RPC access stays service-only; no browser grants. Production migration/flag changes require separate approval.

### Account profile settings (default-off #477 candidate)

`GET /api/account/profile` and `POST /api/account/profile` are canonical-host, verified-session, private no-store routes gated by `ACCOUNT_PROFILE_ENABLED=true` and existing creator Auth admission. GET returns only `{alias: string | null, showAnonymous: boolean}`; absent row returns null/false. POST uses same-origin JSON (1 KiB bound), exactly these two fields, normalizes the optional alias via the shared display-name parser, and atomically saves both preferences. Both require `x-expected-account-id` equal to the verified session UUID solely as a stale-form fence, not identity authority; no account ID is accepted in the body or query or returned by the profile route. Wrong/disabled host 404, cross-origin 403, invalid input 400, guest 401, session mismatch 409, unavailable Auth/storage 503; no internal DB detail or provider email. Session cookie refresh uses the existing Auth adapter. Enabled account page hides/disables private UI during session recheck on tab return or bfcache restoration, preserves a draft for the same verified account and discards it on account change/refusal. An unconfirmed save requires readback of the currently committed pair; the editor retains an explicit warning that the earlier request may still finish, even after a subsequent save. No leaderboard projection or synced history yet.

## Expanded terminal player cards (#815 V-024c)

For Custom Lineup v2 and official editions (practice and competitive), send `x-ib-card: expanded-v1` on resolve only. This selects a display shape after normal terminal authorization. It never affects identity, eligibility, scoring, receipt issuance or progression. Older callers receive the prior reveal shape. Legacy Custom Nine stays compact. Primary Daily uses additive fields. Never include them in a puzzle, clue or nonterminal response.

Expanded reveals carry a Hall label (empty when unsupported), up to 12 typed season highlights (label, display, year), and additional stat cells. Batting adds G, 2B, 3B, BB. Pitching adds G, H, ER, BB. Unknown cells use a dash. No raw awards, votes, full positions records or private provenance are sent. New clients accept old responses without enrichment. Keep this compatibility on a rollback.
