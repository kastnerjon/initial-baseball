# Lineup Content System

Status: Approved product and architecture direction; not yet implemented  
Last updated: 2026-12-16

## Official edition curation

The editor may assign era-themed titles or a mixed roster to any official occurrence. Overlap, including identical ordered rosters across occurrences, is valid. Era describes content; the editor retains control of each slot.

## Standard Daily editorial recipe — owner-approved December 16, 2026

This policy supersedes legacy counting-stat recognizability ranks, slot rank bands, and rank-derived eligibility judgments for **editorial curation of new primary Standard Daily proposals**. It is approved product direction, not a claim that the existing runtime generator or validator has been migrated. Keep existing live selection, validation and publication behavior until a reviewed replacement is implemented; existing legacy warnings are compatibility diagnostics, not a competing editorial score. Do not change historical puzzles, issued clues, scoring, or the broad searchable player universe. Named/custom recipes may differ.

### Recognizability score v1 (0–100; December 16 final calibration)

For a player with complete, validated inputs:

```text
score = min(100, A + W + V + m * (R + P))
```

Use the following point curves; interpolate linearly between breakpoints for continuous inputs. Cap at the terminal value. For negative career WAR use the zero breakpoint (provisional implementation convention; verify with tests). All-Star counts are integer selections; count distinct All-Star seasons in the peak component.

| Career All-Star selections | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10+ |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| A | 0 | 1 | 3 | 8 | 14 | 21 | 29 | 35 | 40 | 43 | 45 |

| Career WAR | 0 | 20 | 40 | 60 | 80 | 100+ |
|---|---:|---:|---:|---:|---:|---:|
| W | 0 | 3 | 9 | 19 | 35 | 45 |

| Career combined MVP/Cy Young voting shares | 0 | 0.5 | 2 | 3 | 4 | 5+ |
|---|---:|---:|---:|---:|---:|---:|
| V | 0 | 0.5 | 5 | 9 | 14 | 20 |

Voting share means fraction of the maximum possible voting points for that award/year, summed over eligible award seasons; it is not vote count or awards won. Preserve source and coverage. Do not use Hall of Fame voting, Rookie of the Year, or other awards in V.

| Career WAR | 0 | 25 | 40 | 60 | 80+ |
|---|---:|---:|---:|---:|---:|
| R (before multiplier) | 0 | 12 | 9 | 4 | 0 |

The five-year performance component P is the sum of:
- 7.5 per All-Star season, maximum 22.5;
- 1.875 per WAR in the best individual season in the window, maximum 15 at 8 WAR (floor zero; owner-approved December 16).
- 7.5 if the player finished top five in MVP or Cy Young voting at least once within the window, otherwise zero (not cumulative).

Main decade is the decade with the most regular-season games played, not most WAR. Aggregate appearances without double-counting team stints or two-way appearances. If a decade tie or missing season evidence prevents a unique classification, flag for editorial resolution; do not silently infer it. For the 2020s use the 2021–2025 five-year window for this version; for the 2000s/2010s use the strongest consecutive five-year window within the main decade (proposed deterministic implementation: maximize P, report the selected window and resolve ties reproducibly). For 1990s and earlier the bonus is zero. Do not automatically roll the 2020s window forward without a versioned editorial decision. Retain five consecutive years and the existing within-decade rule for this version; cross-decade windows and WAR5C/WAR7C are research alternatives, not adopted rules. Do not substitute JAWS WAR7 (seven best seasons, not necessarily consecutive).

| Main decade | m |
|---|---:|
| 2020s | 1.00 |
| 2010s | 0.75 |
| 2000s | 0.50 |
| 1990s and earlier | 0.00 |

Retain full precision for ordering and averages, display one decimal for editorial reports. The final cap is 100, not normalization by the theoretical maximum. Hall of Fame status is a roster constraint, not an additional score bonus.

### Weekly recipe and editorial approval

| Pacific calendar day | Featured main decade | Approximate mean score | Minimum Hall of Famers |
|---|---|---:|---:|
| Monday | 1970s | 60 | 2 |
| Tuesday | 1980s | 60 | 2 |
| Wednesday | 1990s | 55 | 1 |
| Thursday | 2000s | 55 | 1 |
| Friday | 2010s | 50 | 1 |
| Saturday | 2020s | 50 | 1 |
| Sunday | All eras | 45 | 1 |

- Nine distinct canonical, reveal-ready players. At least four players have the featured main decade Monday–Saturday; Sunday has no featured-decade minimum. Prefer varied teams, positions, and eras rather than imposing new numerical quotas.
- Keep the 90-day repeat restriction for primary Daily selections; check actual prior rosters and proposed future dates, using canonical IDs. Report any explicitly approved exception; never silently relax.
- Generally exclude pre-1970 main-decade non-Hall of Famers; generally exclude pre-1960 main-decade players even if inducted, except exceptionally recognizable icons explicitly approved by the owner. Preserve owner judgment over edge cases.
- Prefer descending recognizability; lower scores at the end. Targets are rough editorial averages, not acceptance cutoffs. Scores below 20 trigger review and suggested alternatives, not a hard minimum. The owner may retain a lower-scoring player or choose a different ordering/roster. Do not change the formula merely to hit a target.
- Present all nine players, scores/components, main decades, Hall of Fame status, repeat checks, exception reasons and actual mean versus target for owner review. A recommendation does not authorize scheduling or issuance. Use the private editorial workflow for actual dates/rosters; never expose future answers in public GitHub issues, branches, fixtures or logs.

### Reusing the recipe for the next batch

For a request such as “make December 27 onward lineups,” read this section first; use Pacific calendar dates, enumerate requested dates, retrieve actual prior primary rosters over each date's rolling 90-day interval and all intervening proposed or scheduled lineups. Resolve canonical identities, apply the weekly quota and Hall of Fame constraints, compute the versioned score using validated facts or disclose provisional inputs, order by score, flag below-20 and other editorial exceptions, and show all proposed lineups privately for owner review. Replace recent repeats with comparable eligible players rather than treating repeat warnings as permission. Keep owner-approved low-score inclusions scoped to their particular lineup. Use the existing private ChatOps review/digest/schedule workflow and verify authoritative exact-order readback for every date. Do not replace already scheduled lineups without a revision-checked request. Do not invent missing rosters or statistics. The existing legacy rank warnings are advisory for this editorial recipe, not a reason to revert to legacy ranking. Compare actual player solve rates, completion/give-up rates and score distributions by date, slot and sample size before recalibrating; never infer recognizability from small samples alone.

### Data and implementation contract

The canonical pipeline presently lacks approved complete WAR, All-Star and voting enrichment. Join approved, pinned inputs by canonical/source IDs; use one explicit WAR methodology (proposed bWAR, subject to source/licensing and coverage review), never a generic unsourced WAR or a mixture of methodologies. Import AllstarFull/AwardsPlayers/AwardsSharePlayers or equivalent approved sources with historical coverage and source provenance. Distinguish unavailable from verified zero. Do not fabricate numeric scores or substitute old ranks; incomplete inputs must be identified, with provisional externally sourced calculations explicitly labeled and checked. Retain season-level WAR, selections, award shares and finishes, career rollups, main-decade evidence, HOF status, snapshot version, computed components and editorial overrides. Score generation belongs in the canonical baseball-data pipeline; recipe validation/selection belongs in packages/daily. No live external API or scraping in gameplay. Preserve canonical identity, private answer handling and immutable published snapshots.

Future implementation acceptance (#46): deterministic versioned score fixtures at every breakpoint, interpolation/caps, missing-data cases, season windows, main-decade ties, multi-stint/two-way aggregation, awards share reconciliation, repeat/decade/HOF validation and owner overrides; review real sample distributions and compare to observed solve rates before replacing live selection. The old rank system is not a second editorial criterion. Keep this deferred implementation behind current official release gates; no production changes authorized by this policy.

## Purpose

Initial Baseball needs a reusable content engine for constructing fun nine-player games from one authoritative player universe.

The product must not equate statistical accomplishment with recognizability. The current weighted counting-stat rank can place obscure historical players above modern icons and is not an acceptable long-term Standard Daily selector.

## Core product principle

Standard Daily should be difficult because the user must recall a recognizable player from initials and ordered hints.

Except for a possible final deep-challenge slot, the normal reveal reaction should be:

> I could have gotten that.

A player who was never realistically recognizable to the target baseball audience generally does not belong in Standard Daily, even if that player had a statistically significant career.

Recognizability is a product judgment informed by facts and play data. It is not identical to WAR, Hall of Fame status, longevity, or counting statistics.

## One canonical player system

The canonical player system contains objective, source-traceable facts:

- stable canonical identity and aliases;
- career and season years;
- teams and positions;
- batting and pitching facts;
- Hall of Fame status;
- approved All-Star selections and years;
- approved awards and voting data;
- approved WAR with an explicit source label such as `bWAR`;
- source provenance and data-release version;
- hint and reveal readiness.

The implementation may continue to generate optimized runtime artifacts. “One canonical system” means one authoritative fact model and update pipeline, not one giant table queried live by every page.

## Separate gameplay profiles

Gameplay judgments must remain separate from objective baseball facts.

A gameplay profile may include:

- Standard Daily eligibility;
- recognizability tier;
- estimated difficulty;
- preferred or allowed slot ranges;
- icon/core/challenge/expert-only classification;
- manual include, exclude, or promotion;
- editorial notes and reason;
- hint-quality/readiness status;
- observed solve rate and sample size once results exist.

These profiles should be editable through a provider-neutral administration boundary. Supabase may be the first persistence adapter, but React and database rows do not own the meaning of the fields.

A factual data refresh must not silently overwrite an editorial judgment, and an editorial judgment must not mutate source baseball facts.

## Automatic generation versus manual curation

Automatic Standard Daily generation and authorized manual curation intentionally use different eligibility boundaries.

- Automatic generation remains restricted to the ranked `dailyEligiblePlayers` pool and the active recognizability/recipe constraints.
- Authorized manual curation may select any canonical, reveal-ready player represented by the existing Daily-compatible player data, even when that player is outside `dailyEligiblePlayers`.
- A manually selected player outside the automatic pool carries no automatic recognizability rank and must surface an explicit editorial warning such as `outside-automatic-daily-pool`.
- Manual inclusion does not promote that player into `dailyEligiblePlayers`, alter future generated lineups, or mutate canonical baseball facts.
- Canonical uniqueness, reveal readiness, repeat warnings, future-date rules, lifecycle/audit behavior, and published-puzzle immutability still apply.

This distinction keeps the automatic generator conservative while preserving editorial judgment for recognizable players whose career totals narrowly miss heuristic cutoffs or whose inclusion is otherwise intentional.

## Lineup recipes

A lineup recipe is a versioned set of instructions for constructing nine candidates.

A recipe contains:

- name and version;
- one or more slot groups;
- eligibility filters for each group;
- gameplay-difficulty requirements;
- repeat window;
- duplicate rules;
- reveal-readiness requirements;
- optional hitter/pitcher, team, position, or era diversity constraints;
- deterministic/random seed policy;
- fallback behavior when a candidate pool is insufficient.

Example:

```text
Slots 1–4
- career/peak overlaps 2010–2020
- at least 5 approved All-Star selections
- easy or medium gameplay difficulty

Slots 5–7
- primary era 1990s or 2000s
- at least 5 approved All-Star selections
- medium gameplay difficulty

Slots 8–9
- primary era 1980s
- at least 7 approved All-Star selections
- hard gameplay difficulty
```

The technical contract must use precise filters rather than an ambiguous generic `era` field. Useful predicates may include:

- career overlaps a year range;
- at least N seasons in a year range;
- primary decade;
- debut or final season range;
- at least N career All-Star selections;
- at least N All-Star selections within a range;
- Hall of Fame status;
- team tenure or appearance;
- position/role;
- sourced WAR threshold;
- award status;
- gameplay tier or observed solve-rate range.

Filters are supported only when the canonical player system contains an approved, reproducible source.

## Standard Daily and future games

“Standard Daily” is one saved recipe with a calibrated recognizability curve. It is not a permanent hardcoded formula.

The same recipe engine may later support:

- 2000s stars;
- 1990s All-Stars;
- 50+ bWAR;
- team-specific games;
- Hall of Fame pitchers;
- award winners;
- expert historical games;
- manually curated themes;
- user-selected or user-created games.

Only Standard Daily is committed current product scope. The architecture should make future recipes inexpensive without building every future mode now.

## Editorial workflow

The generator produces a proposal, not an unquestionable final answer.

The authorized editor should be able to:

1. choose Standard Daily or another saved recipe;
2. edit slot-group filters for a particular date;
3. generate candidates;
4. see why each player qualified;
5. see difficulty, recognizability, last use, and data readiness;
6. replace any editable player, including a canonical reveal-ready player outside the automatic pool with an explicit warning;
7. rerun validation;
8. schedule the exact final nine.

The authenticated primary Daily administration page displays today's actual nine-player lineup
and the future editable editorial horizon. It also offers read-only, paginated primary
lineup history (30 dates per page, newest first). For dates without a public editorial
lineup, the history reconstructs the canonical deterministic Daily fallback instead
of omitting a played day. It follows the same source selection policy as primary
gameplay; pre-editorial dates and unscheduled drafts do not masquerade as published
editorial lineups. Archived editorial records can be inspected without creating
public replay links or permitting historical mutations.

The normal human-facing admin table and player-search results emphasize player
names, careers, positions, teams, usage and warnings; they do not show raw canonical
IDs, recognizability rank numbers or rank bands. The canonical IDs and rank-derived
validation remain available internally to the authorized editor workflow to preserve
identity-safe selection and existing policy.

The published puzzle is the exact nine selected canonical IDs. The recipe remains reusable metadata and an explanation of how the proposal was formed.

For a bounded same-day identity correction, the current editorial record may be corrected only while it is still `scheduled`. That correction preserves scheduled lifecycle metadata in one optimistic save rather than exposing an intermediate draft, while the ordered lineup change produces a new public puzzle identity. `published` and `archived` records remain immutable.

Current points-v4 browser gameplay storage is scoped by public puzzle identity. A matching pre-scoped points-v4 save may still be read for backward compatibility, but a same-date save whose embedded puzzle ID belongs to an earlier editorial identity is ignored. Malformed or unidentified legacy values remain present/unusable to preserve the existing fail-closed contribution path. Reset clears scoped gameplay and matching/unidentified fallback values while retaining known other-puzzle saves. This keeps a corrected puzzle from inheriting stale browser progress or suppressing its resolved-at-bat contribution without treating damaged persisted state as a new contributing attempt.

## Validation

Recipe generation and validation belong in portable Daily logic, not React or Supabase.

Validation should cover:

- exactly nine ordered slots;
- canonical uniqueness;
- repeat-window compliance;
- filter satisfaction per slot group;
- gameplay-difficulty fit;
- required hint/reveal data;
- pool insufficiency;
- optional diversity constraints;
- explainable generated/manual source;
- an explicit advisory warning when a manual selection is outside the automatic Daily pool.

The admin UI renders the validation result and dispatches actions.

## Learning from play

Completed-game data should eventually estimate real difficulty:

- initials-only solve rate;
- solve rate after each hint;
- total solve rate;
- K and Give Up rate;
- average score contribution;
- slot context;
- sample size.

Observed data should inform editorial profiles and recipe calibration, not automatically rewrite them. Poor performance may result from weak hints, a small sample, or lineup context.

## Implementation sequence

1. Define gameplay-profile and recipe contracts.
2. Establish a conservative provisional Standard Daily recipe/pool.
3. Inspect generated lineups across representative dates.
4. Add approved factual enrichment such as All-Star selections and bWAR.
5. Add provider-neutral profile/recipe persistence and administration.
6. Use completed-game data to calibrate difficulty.
7. Expose optional themed/custom modes only after Standard Daily is dependable.
