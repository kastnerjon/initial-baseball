# Daily Nine — optional leaderboard

Status: Owner-approved feature; implementation staged after PR #343.
Last updated: 2026-10-08

## Settled product behavior

- First release: **Daily Nine — Universal Lineup** only. The system must preserve a puzzle/ruleset identity seam for future Custom Lineup; do not implement Custom Lineup in this work.
- A player who completes a game may optionally submit a public display name (or nickname) and their **first eligible completed attempt** to that puzzle's leaderboard. Playing without submitting remains unaffected.
- Display the **Top 10 named entries** for the exact puzzle/date/number/points-v4 ruleset during active Universal Daily Nine play (read-only) and on the completed-game screen, plus the submitting player's own rank after completion, even when it falls outside the displayed Top 10. The leaderboard retains every submitted entry. Viewing it does not require game completion; naming/submitting a first-attempt score still does.
- Equal scores share a **standard competition rank** (1, 1, 3). Submission time orders tied rows for a deterministic Top 10 display **but does not break ranking ties**; at most ten public rows are displayed, even when a tie crosses the cutoff.
- The server derives points from the **existing immutable completed-result row**. The browser never supplies a leaderboard score. The public leaderboard returns display names, ranks and scores only; no anonymous submission IDs, completed-at-bat facts, or hidden player answers.
- Display names are public, opt-in, whitespace-trimmed, 1–32 characters, control-character-free. Initial submission is immutable, not a profile or verified identity.
- Resets and subsequent browser replays cannot obtain another eligible first-attempt result on that browser; leaderboard submission must reuse the original durable completed-result ID. Other devices cannot be proven to represent the same person before account authentication.
- The existing completed-result API validates gameplay fact consistency and derives scoring, but anonymous clients could still fabricate plausible at-bat facts; therefore this leaderboard is **casual and not cheat-proof**. No misleading verified-person or fraud-proof claim.
- Preserve current Daily Nine gameplay, per-AB and final AVG/BEAT comparisons (which include non-leaderboard contributors), Classic, archive and unpublished answers.
- Later Google/Microsoft authentication and possible Yahoo support must not be installed or assumed now. Anonymous entries must not be automatically claimed or linked to accounts without proof.

## Implementation boundaries

The storage migration adds a locked-down RLS-enabled table keyed by an existing completed-result submission ID. A service-role-only read function computes ranking directly from existing engine-derived JSON summary points; names alone are new state. The server API validates the public request, checks that an existing completion belongs to current Universal points-v4 (not archive), and enforces immutable first-write-wins naming. The end-of-game UI PR #346 reads and optionally submits after actual completion, gated by the active first-contribution attempt identity and existing completed-result submission marker. The public GET exposes named Top 10 without submission IDs; private rank/submit POST bodies carry the opaque ID, never URL query parameters. No direct client database access.

The leaderboard read is intentionally **opt-in only** and should not be mistaken for the existing anonymous total score comparison population.


## Multiple Dailies parity (December 2026 source staging)

The owner requires full parity for each additional competitive official Daily. The separate edition-scoped signed-cookie route reads the exact released puzzle's Top 10 while playing, and permits optional immutable naming plus personal rank only for the browser's committed first completion. The server derives the completion ID, never accepts client score/ID, and reuses the existing ranking RPC and shared display for both fresh and restored scorecards. No secondary request is admitted through the original primary leaderboard API. Practice remains unranked; private Custom follows separately. No activation until reviewed hosted parity and remaining release gates pass.

## Automatic eligible entries — #477, December 21 ET candidate

The owner-approved automatic policy supersedes opt-in score publication, not optional public naming. The additive v2 RPC is default-off; set server-only `DAILY_ANONYMOUS_LEADERBOARD_FROM` to the explicitly authorized forward Pacific cutover date only after full review and isolated hosted QA. Dates before the cutoff retain v1, and existing named rows are unchanged. Primary candidates require current editorial ID, browser journal UUID and all nine exact matching immutable contribution facts and points; this preserves casual consistency validation, not #656 cryptographic proof. Signed editions require exact completed state and matching ranked publication. Ranked issued editions retain eligibility for first starts on later archive dates; legacy-practice publications remain ineligible. No practice or old browser-local imports. Name presence is explicit; an actual saved name of Anonymous is different from the fallback. Rank is based on points alone, with completion receipt time and ID ordering tied rows. Never expose result IDs, email or private facts. Custom already includes eligible unnamed results. No production migration or flag activation authorized by this source change. Retain the old RPC for rollback. After activation keep the authorized cutoff fixed; never unset, advance, or roll back to pre-guard source while naming is writable. Use server-only `DAILY_ANONYMOUS_LEADERBOARD_READ_ROLLBACK=true` on the reviewed source to restore v1 reads while pausing new names for affected dates; earlier dates remain legacy. A missing/invalid cutoff with this rollback flag pauses all naming. Verify rollback and reactivation in isolated QA, including direct primary and signed-edition POST rejection while paused. Existing names and results stay immutable. If an older build must be restored, first establish a separate reviewed server-side write hold; otherwise do not use it.
