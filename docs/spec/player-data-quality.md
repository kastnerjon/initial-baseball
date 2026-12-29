# Player data quality and canonical identity

Status: Living source of truth
Last updated: 2026-07-20

## Goal

Daily Inning must present one understandable, trustworthy representation of each real player. Source datasets contain duplicate identifiers, formal legal names, middle names, spelling variants, accents, same-name people, incomplete historical fields, multi-team seasons, and conflicting records. Those source irregularities must not leak directly into lineup selection, search, hints, or reveal cards.

## Canonical-to-Custom issuance compatibility gate (October 21, 2026)

Every identity returned by the current public canonical player-search index must
produce a valid immutable one-player Custom Lineup clue snapshot using the
existing server-only resolver and the exact issuer constructor. CI checks that
invariant after generating the canonical runtime payload (the ordinary Vitest
suite runs earlier, when that payload is not yet present). The dedicated check
is in `apps/web/app/customLineupCanonicalIssuability.qa.ts` with the opt-in
Vitest config `apps/web/scripts/vitest.custom-issuability.config.ts`.

This is exhaustive data/issuer compatibility QA, not public anonymous
creation, database persistence, trusted Vercel ingress, WAF, mobile-device
acceptance, or permission to enable production Custom flags. It prevents a
future data refresh from silently introducing a searchable but nonissuable
player without adding a competing creator-search catalog or player eligibility
rule. The closed, unmerged PR #482 was unnecessary: all 13,620 currently
indexed players successfully materialized the actual immutable v2 clue
snapshot in isolated local QA.

## Canonical identity model

Each accepted player has:

- one stable internal canonical `playerId`;
- one Lahman player identifier;
- one user-facing `displayName`;
- zero or more searchable aliases;
- linked source identifiers and provenance;
- zero or more canonical regular-season records;
- at most one canonical career card and runtime reveal record.

A source row is evidence for a player. It is not automatically a separate playable player.

Canonical records are joined through canonical and source IDs. Display names are never join keys.

## Reviewed source and reproducibility policy

Canonical identity production is based on a committed, reviewed snapshot rather than a moving external branch.

- `packages/baseball-data/data/canonical/chadwick-source.json` records one reviewed Chadwick commit and expected source checksums.
- `packages/baseball-data/data/canonical/identity-snapshot/` contains the accepted canonical identities and disposition recommendations, split into deterministic shards with a checksum manifest.
- Normal local, preview, and production runtime builds materialize this snapshot and perform no Chadwick network fetch.
- CI separately regenerates identity candidates from the exact source pin, validates the source checksums, and requires exact equality with the committed snapshot.
- A deliberate refresh requires report inspection and regeneration of the complete snapshot. Generated snapshot shards are never hand-edited.

Therefore the same application commit produces the same canonical identity layer even when Chadwick changes or is unavailable. A source refresh that changes player content or identity dispositions is an explicit data-contract review.

## Display-name and alias rules

The visible name is the name by which baseball fans commonly know the player.

Requirements:

- Preserve accents and ordinary punctuation in the display name. Leading runs of two or more dotted uppercase given-name initials are compacted during canonical universe generation: `J. D. Davis` / `J.D. Davis` → `JD Davis`, `C. C. Sabathia` → `CC Sabathia`. Keep the original source display spelling as a searchable alias. Single initials, interior initials, ordinary names and suffixes retain their spelling. Canonical/source IDs and redirects remain unchanged; gameplay-name inputs and issued clues are not rewritten.
- Search also works without accents or punctuation.
- Do not show a middle or legal name merely because one source contains it.
- Keep useful legal names, nicknames, shortened names, and former source display names as aliases when they are not the canonical display name.
- Preserve suffixes such as Jr., Sr., II, and III in player display names. Beta puzzles before September 28, 2026 retain the original terminal Jr./Sr. initials; puzzles from that date onward omit that terminal initial. II/III and all player identity/search data are unchanged.
- Store manual display-name decisions as auditable data under `packages/baseball-data`, not UI patches.
- Runtime display payloads expose `displayName`, not `legalName`.

Example: the game displays `David Ortiz`; longer names remain searchable aliases.

Autocomplete relevance is owned by the shared engine. Displayed-name matches rank ahead of alternate names. Multiword queries against full/legal names or aliases must begin at that alternate field's first token (aliases may omit a leading The), so `Cam u` cannot match the hidden `Cameron` in `Chase Cameron Utley`. Partial displayed first/last names, surname-only queries, accent normalization, initial-based baseball names and distinct historical identities retain their existing behavior. Single-word aliases (including `Papi` within `Big Papi`) remain searchable. Initials-only queries never enumerate candidates; guess acceptance and scoring are separate and unchanged.

## Genuine same-name players

Possible duplicates must never be merged by name alone. Resolution uses source identifiers and evidence such as birth date, debut/final year, teams, position, and source lineage.

Confirmed duplicate source identities resolve to one canonical player. Genuine same-name players remain separate canonical players.

Search and admin surfaces must distinguish genuine same-name records using available context such as:

- career years;
- hitter, pitcher, or two-way classification;
- primary position;
- teams;
- canonical ID in admin tooling.

The canonical index currently preserves the distinct Ben Taylor identities rather than choosing one based on the shared display name.

## Season ownership

A canonical season card represents one player and one regular season. It owns:

- season year;
- all teams represented in that season;
- position appearances;
- direct batting totals;
- direct pitching totals;
- safe derived season rates whose required source components are complete.

Multiple team rows for the same player-season are aggregated into one season card while retaining all team IDs. A player with both batting and pitching records may retain both sets of facts regardless of the presentation classification.

Season enrichment owns season-level advanced or separately sourced facts such as OPS and future WAR, OPS+, ERA+, awards, All-Star selections, voting finishes, and league-leading status.

### Sourced team chronology

Runtime season display identities and prospective Teams hints use committed Lahman `TeamStints.csv` for within-season club order. The compact projection preserves source `stint` numbers from pinned full batting/pitching tables, scoped to existing multi-team appearance seasons; its provenance/checksums are in `team-stints-source.json`. Reproduce it with `node packages/baseball-data/scripts/project-team-stints.mjs <pinned-Batting.csv> <pinned-Pitching.csv>`. Normal builds do not fetch those sources. Conflicting or incomplete sequences fail generation; alphabetical order is never used as historical evidence. Repeated adjacent clubs collapse in career display; later returns, including sourced within-season returns, survive. This represents Lahman appearance stints, not a complete transaction ledger. Issued hint snapshots and historical saved results are unchanged.

## Career ownership

Career aggregates are exact rollups of accepted canonical seasons. Career cards own the career range, teams, primary position, player classification, direct career summaries, and references to every canonical season.

Career enrichment owns validated career rate statistics and Hall of Fame metadata. Season facts remain the primary owner of season-specific achievements and advanced values; career summaries may later aggregate those validated season records.

Career records must not introduce a second, conflicting representation of season facts.

## Missing-data and derived-stat rules

Null and zero are different:

- a known zero remains `0`;
- an unavailable component remains `null`;
- no missing component is silently treated as zero unless the statistic is historically inapplicable for that season.

OBP, SLG, and OPS are published only when every contributing Lahman batting source row supports that rate's required components. Career rates are derived from unrounded aggregate counting-stat totals, not averaged season rates. A derived season rate being unavailable does not by itself invalidate the career rate.

For OBP, the required components are AB, H, BB, HBP, and SF when the sacrifice-fly rule applies. The rule did not apply before 1908, in 1931–1938, or in 1940–1953, so a structurally blank SF in those seasons is inapplicable, not unknown. When the rule applies—including 1908–1930, 1939, and 1954 onward—a blank SF remains unavailable. HBP is never inferred as zero. For SLG, the required components are AB, H, 2B, 3B, and HR. OPS requires both complete OBP and complete SLG.

Mixed known and genuinely unknown rows must not produce a partial rate. Historical inapplicability is not a missing event count. For example:

- Roy Campanella's 1944 row and Willie Mays's early career rows have blank SF in seasons when the rule was absent, so supported OBP/OPS can be calculated;
- a blank SF in a season when the rule applied, or a genuinely unknown HBP, still keeps the affected rate unavailable.

Unsupported values such as WAR, OPS+, ERA+, FIP, player awards, All-Star selections, voting finishes, and league-leading indicators remain explicitly `null` until an approved source or derivation exists.

## Runtime serving contract

The canonical runtime layer packages validated data for consumers. It does not derive or correct baseball facts.

It produces:

- a lightweight player index for search, identity, classification, and shard lookup;
- deterministic reveal shards with career summaries and ordered regular-season rows;
- legacy-ID redirects whose targets have runtime reveal records;
- explicit exclusions for redirects without valid reveal targets;
- manifests and QA reports.

The baseball-data package prepares the server roster after generating chronological team corrections and pitcher saves. Run `pnpm --filter @initial-baseball/baseball-data generate:roster` before reading the package source directly. The normal build, test, typecheck and lint entry points do this automatically. The generated serving file is disposable. Rebuild after changing the player inputs or normalization rules. The original players, aliases and corrections remain authoritative. Verify every emitted row against those inputs, in order, in runtime QA. Only the stage at which static corrections are applied has changed. Preserve eligibility, all player identifiers and original uncorrected inputs for audits.

The existing server-only `legacy-redirects.json` includes an ordered `canonicalPlayerIds` projection from the validated runtime player index. The Daily lookup can resolve IDs without loading search metadata. It reuses the same identity and exclusion rules. Candidate eligibility, frozen publication checks and reveal authorization stay with their existing owners. Older schema-1 builds without this field use the full index. Invalid projections fail closed. Generated-data QA must match all IDs, redirects and exclusions against the independent full index.

The runtime index may contain aliases for search. Full reveal records omit legal names and use only the canonical display name.

A valid reveal record must not be exposed to the browser before it is safe to reveal the hidden answer.

## Validation requirements

Generation checks include:

- exact equality between pinned-source identity regeneration and the committed reviewed snapshot;
- snapshot manifest, source checksum, shard count, player count, disposition count, and file checksum validation;
- one canonical identity per accepted Lahman player;
- stable canonical and Lahman ID joins;
- duplicate canonical IDs and source mappings;
- genuine normalized-name collisions;
- first season later than last season;
- duplicate player-season records;
- season rows outside the career range;
- incorrect multi-team aggregation;
- conflicting or implausible player classification;
- impossible or non-finite counting and derived statistics;
- career totals that fail to reconcile to canonical seasons;
- rate statistics populated from incomplete source rows;
- missing season or career enrichment joins;
- runtime index, reveal, shard, and redirect mismatches;
- accidental legal-name leakage into display payloads.

Critical failures stop strict generation. Lower-confidence anomalies remain visible in review reports.

## Quality-report workflow

`packages/baseball-data` produces deterministic reports for every canonical layer and CI uploads the complete pipeline artifact. A data-contract PR is not complete merely because CI is green.

Review also includes:

- generated summary and critical-issue reports;
- representative reveal records;
- incomplete historical cases;
- hitter, pitcher, and two-way cases;
- multi-team seasons;
- genuine same-name identities;
- pull-request review findings.

Direct generated-artifact edits are prohibited. Fix the source data, normalization, correction layer, or generator and regenerate.

## Admin-editable correction contract

The future admin dashboard must edit canonical player corrections through a service or repository boundary rather than changing generated JSON or React state.

Every correction must record:

- canonical `playerId`;
- changed fields;
- a human-readable reason;
- editor identity;
- edit timestamp.

Initial editable fields may include display name, aliases, role, position, career context, teams, and Daily eligibility. Corrections must be validated, auditable, reversible, and applied before artifacts are regenerated.

The lineup editor must show enough context to avoid selecting the wrong same-name player and must warn about incomplete reveal data or unresolved quality flags.

## Current implementation sequence

1. Complete the canonical career and regular-season reveal presentation.
2. Verify historical puzzles and repeat protection on canonical identity.
3. Replace the remaining legacy recognizability and hint-construction inputs with canonical contracts.
4. Add persisted, auditable admin corrections and lineup publication.
5. Continue adding approved enrichment sources only through the season-first ownership model.

## Completion criteria

Player-data cleanup is launch-ready when:

- one real player does not appear as duplicate indistinguishable candidates;
- common searches return the expected baseball name without odd source-only middle names;
- genuine same-name players remain distinct and understandable;
- career years, season rows, rates, and totals pass automated consistency checks;
- unsupported or incomplete data remains explicit rather than estimated;
- every manual correction is centralized, documented, and reproducible;
- runtime consumers use canonical IDs and do not recalculate baseball facts;
- normal builds are network-independent for identity inputs;
- generated artifacts and tests are deterministic.

## Change rule

This specification and the implementation must be updated together whenever canonical identity, source policy, display-name, alias, merge, season/career ownership, missing-data, enrichment, or runtime-serving behavior changes.

## Chronological Teams hint and reveal (October 19, 2026)
Newly issued Teams hints and revealed career club lists use the full represented history, ordered by career stints. Adjacent consecutive records for a club collapse; later returns are shown again. Same-season club order is deterministic where transaction dates are unavailable. Already-issued hints remain immutable; no underlying player or season data coverage is broadened, and hidden-answer gating remains server-authoritative.
