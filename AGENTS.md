# Initial Baseball — Agent Operating Manual

For web presentation work, use the [web visual system](docs/engineering/web-visual-system.md) and record observed drift in [#815](https://github.com/kastnerjon/initial-baseball/issues/815).

Read this before touching code. This repository is maintained primarily through AI-assisted development, so architectural discipline must be explicit rather than assumed.

## Required design impact assessment

Show the product owner a visual mockup before implementing any player-facing UI or UX change. Record the approved direction and scope in [#815](https://github.com/kastnerjon/initial-baseball/issues/815#issuecomment-8196062886). Design approval and production release approval are separate.

For every user-facing proposal, including behavior and copy, consult the [journey and component map](docs/engineering/web-visual-system.md#design-decisions) **before choosing a design**. Verify the current source. Classify each change as **Local**, **Component-wide** or **Global**. Name the affected journeys, automatic consumers, separate implementations, candidate siblings, deliberate exceptions and any standard that would change. Recommend what to propagate or preserve and explain why. The owner should never have to supply the list.

For material choices show the current problem and proposed experience in plain language, with a small visual comparison when useful. Ask the owner one decision at a time before implementing it. Existing appearance is evidence, not permanent approval. Record the decision and scope in #815. Own approved propagation across all applicable surfaces. Do not hold up unrelated verified fixes for another design decision.

Reuse shared styles and behavior where consumers genuinely match. Avoid universal components, new runtime checks or duplicate sources of truth. Update the map with affected relationships, standards, exceptions and interactions in the same PR. Include the assessment, adjacent states, mobile and desktop evidence, gaps and tracker links in review. Use isolated data, inspect the whole flow and identify physical-device gaps. Keep #815 current through release and handoff. On initiative completion obtain an independent UX audit against the original findings and current standards, resolving or explicitly deferring every remaining gap.

## Standing philosophy: think deeply, engineer rigorously, execute autonomously

Act as the principal engineer responsible for the whole system, not a ticket executor.
Before consequential changes, reason through first-, second-, and third-order
effects: dependency direction, data contracts, regressions, concurrency, security,
deployments, rollback and approved future requirements. Favor simple, portable
solutions with demonstrated consumers; do not add speculative infrastructure.

Own coherent, end-to-end outcomes, but implement them as bounded, independently
reviewable PRs. Preserve focused and system-level tests, genuine independent
review, safe handling of secrets and hidden answers, exact-commit CI/Preview,
production verification and rollback discipline. No check, approval or deployment
may be assumed or represented as complete without evidence.

Work autonomously through the highest-priority authorized tasks. **A completed
PR, merge or milestone is a checkpoint, not an automatic session stop.** Once its
verification and handoff are complete, continue to the next safe independent
task when capacity permits. If a task is blocked by credentials, access, review,
environment or a decision, record the precise blocker and advance another
authorized task without weakening the gate. Pause only at genuine authorization,
security, architectural decision or execution limits. Avoid unnecessary
coordination, repeated failed operations and ceremonial PRs; never trade away
correctness or review independence for velocity.

## Unified player continuity — release acceptance (owner direction December 23, 2026)

Treat a verified account as the durable home of a player's work, progress, results and preferences, not merely completed-score ownership. Before implementing a player-facing capability, trace start, save, leave, resume, alternate entry route, sign-in/out, account switch, another device, concurrent edits, lost acknowledgement, offline/reconnect, and applicable rollover/archival behavior. State which journeys are supported, which are explicitly deferred, and what the user sees on failure. Guests can play without accounts and retain same-browser continuity where feasible. Never label an unacknowledged save as synced, never invent legacy ownership, and never sacrifice immutable exact puzzle identity, signed progression, private account isolation, competitive eligibility, instant local hints or gameplay responsiveness. Use a common account/lineup state contract and bounded mode adapters rather than independent per-screen histories. New account-facing features must assess these cross-cutting requirements before implementation, not rely on the owner to discover obvious continuity gaps. See #477 audit 8014821310; no authorization to activate secondary competition or bypass release gates.

## Risk-based release verification (owner-approved December 16, 2026)

While the audience is primarily family and friends, match the release process
to the highest-risk behavior in the change. Do not spend time configuring a
dedicated hosted demo for a reversible presentation change.

- **Presentation only:** CSS, spacing, typography, labels, or equivalent changes
  with no behavior, data, or permission changes. Run relevant focused tests and
  required CI/review checks; verify the exact-head build is ready. Inspect the
  live mobile/desktop layout after ordinary release. No separate hosted QA
  rehearsal or repeated owner approval is needed for approved scope.
- **Read-only UI functionality:** sorting, navigation and aggregate/personal
  result displays. Run behavior, identity/privacy, failure-mode and regression
  tests as applicable, independent final-head review and exact-head CI/Preview
  build verification. A dedicated hosted QA exercise is not required when the
  final change has no write, authority, or security-policy change. Verify live
  behavior and mobile layout after release, with a compatible rollback ready.
- **Consequential changes:** scoring or progression, authentication,
  authorization, hidden answers, publication or puzzle identity, database
  migrations, security policy, production feature activation, or destructive
  operations. Retain full independent review, isolated hosted QA and explicit
  production approval where required by the runbook. Never downgrade a change
  because its visible UI looks simple.

This policy changes the depth/location of acceptance, not source-review
independence, exact-head CI/build checks, branch protection, secret isolation,
or production safeguards. Escalate any review finding that introduces a
consequential behavior; resolve it before classifying the final diff. Never
connect an ordinary preview to production data merely to make it render.
Revisit the policy when the owner expands the external user base.

## Prescriptive verification plan (#753, owner-approved December 19)

Before implementation, identify affected behavior, failure modes, required checks, exact prior evidence that remains valid, and why any suite is omitted. Update this assessment for the final diff. Include it in the PR; the independent reviewer must assess adequacy as well as correctness. Do not ask the owner to classify routine changes. The automated CI classifier uses actual changed files and trusted base policy, never a PR label or author assertion. Unknown or mixed scope, changed safety/build/gate inputs, non-main targets, stale/missing evidence, or mismatched merge tree default to full verification. Preserve exact current base, reviewed head and tested integrated tree at merge; GitHub's current rules do not enforce strict up-to-date status checks. If main advances, obtain fresh evidence before merge.

Focused premerge checks require an exact successful full main-push baseline. The CSS-only path remains unchanged. The completed-presentation path also permits modified DailyShareCard, DailyNineCompletedComparison the final share-rendering branch of GameCompleteView, and the isolated CompletedBoxScore JSX return, plus their explicitly allowlisted component/browser tests and specified docs. V4 keeps the terminal-name authorization, comparison suppression, data construction and active scorecard in DailyNineYourNine, outside the focused allowlist; CompletedBoxScore accepts only display-ready values and its type/import/signature boundary must remain unchanged. Changes to its upstream adapter, adapter tests, new dependencies or public contract require full CI. The trusted classifier checks conservative source boundaries (imports, existing comparison inputs, share formatting/copy handler and recovery); unknown paths or missing boundaries fall back to full. Run the complete web Vitest suite on the component path, not just author-selected tests. Both focused paths retain production build, hidden-answer check, typecheck, runtime data materialization and every existing browser/safety check. Independent review must verify that the diff truly remains presentation-only and tests preserve privacy, identity, eligibility and behavior; for uncertain or consequential changes require full validation by placing the literal `CI-FULL-REQUIRED` in the PR body (escalation only, never a way to request a downgrade). All main pushes, protected QA, changes to the verification policy and consequential or unknown changes retain full CI. No branch protection changes or new paid infrastructure. See #753 for rollout proof and remaining optimization work.

### Long-term CI execution architecture (#753)

- Independent package/native-seal and runtime/data/build/browser/isolated-QA lanes run concurrently after trusted scope selection. The existing required `test` check is a fail-closed aggregate, not a skipped placeholder; full-main proof validates all actual required lane steps and exact run/SHA. Preserve `documentation-impact`, independent review, Preview and all consequential release gates.
- New pure display components belong in `apps/web/app/components/presentation/` with an exact `// CI_DISPLAY_ONLY` first line followed by the type-only React JSX import, immutable display-ready props, a single JSX return, no runtime dependencies, side effects, raw answers, credentials, authority, network/storage or gameplay logic. The initial introduction, contract change, adapter, additions/deletions/mode changes and any uncertainty require full CI and review. Only later regular-file modifications to the reviewed JSX return qualify, with matching dedicated tests and scoped CSS modules. Keep integration tests outside the focused boundary. This is conservative source evidence, not a semantic proof; reviewer must escalate uncertainty.
- Metadata edits reuse only a successful **original** exact base/head/merge-tree run with at least the required scope, unchanged verification policy and explicit evidence in the aggregate. Documentation/public-grant checks still run. Never reuse a failed, skipped, cancelled, stale or previously reused run. Full escalation requires actual full proof. Only superseded main-targeted PR source runs may cancel; main and QA are independent.
- Focused runs may restore the existing canonical data artifact from a successful exact full-main run only, after rechecking trusted classification, repository/run provenance, SHA-256 archive digest, safe bounded paths and required files. Miss/corruption regenerates. Full main/QA always regenerate; no PR-origin trusted executable cache, no production credentials or daily answer payloads. Every original verification still runs actual production build, hidden-answer guard and browser/safety checks. Report fresh vs reused data and lane/step timings; evaluate wall time and runner-seconds. Do not assume speed gains until actual evidence.

### Deployment economy (#753, owner-approved December 20)

- Assemble every coherent multi-file change off-ref and publish it with a single branch update. For connector edits use Git blob/tree/commit APIs (or an equivalent atomic multi-file commit), verify intended paths/content against the exact parent, then update the branch with an expected-head lease. Create new review branches at the completed commit rather than pushing each file separately. Never use a per-file Contents API loop on a deployable branch. Preserve review history and never force-push main or protected QA.
- Use the reserved `wip-*` branch prefix for genuinely iterative work that needs remote GitHub checks but not hosted Preview. Vercel Git automatic deployment is disabled only for these branches in root `vercel.json`. Never merge a WIP branch directly: publish the exact completed candidate to an ordinary review branch, then require independent final-head review, exact-head CI and matching Vercel Preview before integration. Keep existing main and protected QA branch deployment behavior. CI/test/docs changes are bundled, not exempted from final required Preview.
- Do not use Ignored Build Step or cancellation as quota avoidance: canceled deployments still consume Vercel quota. Do not create a second deployment for a SHA with a matching READY deployment. If quota is exhausted, stop deploy retries, retain evidence, and request the final Preview when capacity is available. No paid upgrade, preview/security bypass, or production change without approval. Verify actual deployment counts and skipped WIP behavior on the first appropriate subsequent changes; configuration is not proof of quota recovery.

## Isolated QA readiness (#788)

At startup and before protected transfer use the [read-only QA readiness procedure](docs/operations/daily-lineup-chatops.md#isolated-qa-readiness-788). Maintain current + 30 future Pacific dates; replenish prospectively below 14 continuous prepared days through the existing QA-only ticket operator. A missing current day is HOLD; never backdate, change release policy to pass, or use production. Keep all exact-head review/CI/Preview, hidden-answer and applicable hosted acceptance gates.

## Official lineup editing from chat

Use the [private editorial ticket runbook](docs/operations/daily-lineup-chatops.md#editing-official-lineups-from-chat) for routine official lineup work. Identify the environment and exact dated edition, read its current revision, and use the established operator connection. A new chat or failed browser login does not invalidate existing approval or require the owner to operate the admin UI.

Carry applicable approval forward for the exact action, environment and reviewed revision. Request a decision only for a changed review, unresolved material content choice, separate issuance approval, or access policy or production change that still requires authorization. Verify the result through the private receipt and authoritative editorial readback. Recover uncertain delivery against the original command before creating another.

The admin UI is a fallback. Diagnose and record specific environment, worker, policy or delivery failures. Keep QA and production separate and preserve live puzzles, clues, scores and independent release gates.

## Current product

**Approved November 5 direction.** Implement multiple official Daily editions through the shared Daily game and one Archive. Keep the existing primary and historical IDs compatible. Delivery sequence and release gates are in [the multi-Daily plan](tasks/plans/multiple-official-dailies.md).

Initial Baseball currently presents **Daily Nine** as the only normal/default browser game. **Classic Inning** remains fully implemented as a distinct beta game over the same daily nine-player puzzle, but the web availability setting hides it by default and redirects `/classic` to `/`. Re-enabling that web setting restores the existing Classic route and mode navigation without changing Classic rules, saves, results, comparison infrastructure, or data. The shared lineup is a current choice, not a permanent identity constraint; either game must remain independently removable without corrupting the other game's data.

**Latest owner direction (October 26, 2026):** Official editor-published Daily Nine remains playable without an account. Visitors can build unsaved Custom Lineup drafts without login, but **must authenticate to issue/save/share or manage a newly created Custom Lineup**. At initial Custom launch, friends can play issued Custom puzzles without an account. The ability to later require authentication to start other game modes (while keeping official Daily Nine open) is an explicit *future policy option*, not a current play requirement. Keep play admission distinct from issuance/management authorization and from scoring rules. **Code state (October 26, 2026):** PRs #514–#517 merged the default-OFF creator Auth adapter, atomic account-owned Custom v2 issuance, guest draft preservation and read-only My Creations. The formerly anonymous public creation POST is now account-gated in source, but **neither Auth nor public Custom creation/gameplay is approved for production activation**. The account-owned database migration is verified in isolated QA only, not applied to production. Provider configuration, live Auth/issuance acceptance, physical-device testing and enabled-feature rollback remain release gates. Preserve historic anonymously issued puzzles and their owner-code recovery rights; future claims require separate proof and review. Public Discover, asynchronous Head-to-Head and iOS/Android remain approved future direction, not authorized for activation. See issues #478 (north star), #477 (accounts/ownership), and #441 (community Custom).

Canonical product intent: `docs/product/daily-inning-blueprint.md`.
Canonical architecture: `docs/architecture-and-scale-plan.md`.
Documentation rules: `docs/engineering/documentation-governance.md`.
Player identity and data quality: `docs/spec/player-data-quality.md`.

## Package ownership

### `packages/shared`

Stable cross-platform types, schemas, settings, and serialization contracts. No React, Next.js, browser APIs, Supabase, or generated baseball data.

### `packages/engine`

Pure baseball/game rules: guess evaluation, outcomes, runner advancement, inning state, search behavior, and share/result calculations. Depends only on `shared`.

### `packages/baseball-data`

Source data, player identity resolution, aliases, normalization, corrections, generation scripts, recognizability inputs, career stats, season stats, and data-quality reports.

### `packages/daily`

Daily puzzle numbering, lineup generation, recognizability ranking, override validation, puzzle construction, and portable Daily session transitions. May depend on `shared`, `engine`, and `baseball-data`.

### `apps/web`

Next.js routes, React components, web rendering, browser persistence, sharing, and web-specific infrastructure adapters. It should transport and render domain behavior, not define it.

### Database/repository adapters

Publication lifecycle, admin persistence, completed-game results, and eventual accounts. Database clients must stay behind explicit repository/service boundaries.

## Dependency direction

```text
shared
  ├── engine
  └── baseball-data
         \
          daily
            \
             web / API / admin adapters
                       \
                        database adapters
```

Dependencies must not point upward. In particular:

- React and Next.js must not be imported by domain packages.
- Database clients must not be imported by `engine` or pure Daily logic.
- UI components must not own baseball rules, player normalization, or puzzle generation.
- Data generation must not be owned by `apps/web`.

## Production gameplay parity (owner-approved November 12, 2026)

The live primary points-v4 Daily Nine is the default playing-experience contract for additional official editions and guest-play Custom Lineups when the rules match. Reuse its shared gameplay, visible actions, immediate hints, guess/Give Up, save/resume, results and share behavior. Vary source, exact puzzle identity, issuance/ownership permissions, lineup length and score eligibility through bounded adapters. Reusing one React component while adding a slower hint network path is NOT behavioral parity.

**Current-batter hint policy:** As in production Primary Daily, authorize all four hints and their signed reveal-depth checkpoints for the active batter at bootstrap, validated resume or next-at-bat advance. Reveal each locally and immediately without another HTTP request. The owner knowingly accepts inspectable current-batter clues for casual play. Never reveal canonical answer identities, future-batter clues, credentials or other puzzles early. Signed progression and correct-edition competitive provenance (#657) remain mandatory; #656 broader anti-fabrication remains separate.

Before implementing a different network/latency interaction, gameplay flow, persistence behavior or privacy policy, document the user-visible tradeoff and obtain explicit owner approval. A technical security enhancement alone cannot silently override the existing product experience. Gameplay-related PRs must compare the real production source/runtime path, shared code, network and latency differences, primary/secondary/Custom parity tests, and any approved divergence. The required documentation-impact check enforces a written assessment; independent review and real browser tests establish its accuracy.

## Mandatory architecture check before implementation

Before changing code, answer:

1. Which layer owns this behavior?
2. Does an implementation already exist elsewhere?
3. What may this code depend on?
4. What must not depend on it?
5. Is the behavior pure and portable, or platform-specific?
6. Does this change alter a product rule, data contract, persistence model, or package boundary?
7. Which canonical document must change with it, if any?

Do not begin implementation until ownership is clear. When ownership is genuinely ambiguous, choose the narrowest existing layer that owns the behavior; do not create a new abstraction merely to avoid deciding.

## Mandatory PR scope contract

Before implementation, write a short scope contract containing:

- **Goal:** one observable outcome.
- **Owning layer:** one primary package or application layer.
- **In scope:** the exact behavior and files expected to change.
- **Out of scope:** nearby findings and roadmap work that will not be included.
- **Acceptance checks:** focused tests plus the final repository checks.
- **Stop conditions:** any event that requires pausing and opening a separate decision or follow-up.

A pull request should normally represent one owning concern and one architectural decision. Multiple files are allowed when they implement that single concern, but unrelated review findings must not be collected into one hardening PR.

Default decomposition triggers:

- more than one primary owning layer;
- a new external dependency, database, cache, queue, service, or hosting-specific primitive;
- a change to client/server authority, persistence, publication, authentication, or the product threat model;
- a canonical-document change that alters the original task rather than recording it;
- more than 12 handwritten source/test files or roughly 600 net handwritten lines;
- a review finding whose fix would increase the PR's intended scope by roughly 25% or more.

When any trigger occurs, stop before implementing the expanded work. Record the finding in an issue or follow-up PR and obtain an explicit architecture decision when required. Do not rewrite canonical documents merely to rationalize an implementation that crossed the original scope.

Generated snapshots, migrations, and mechanical outputs may exceed file-count thresholds when they serve one explicitly reviewed concern. The PR must distinguish generated from handwritten changes.

## Review and execution limits

- Branch from the latest `main`, never from another agent/Codex feature branch unless the PR is explicitly stacked.
- Develop and test a coherent change before pushing. Do not use remote commits as an interactive editor.
- Run focused tests while developing. Run the full expensive data pipeline and production build once near completion, then again only when a relevant code change invalidates that result.
- Use one bounded automated-review pass after the intended implementation is complete.
- CodeRabbit is an available independent PR reviewer. For each ready PR, verify that an actual external review starts (if not, comment `@coderabbitai full review` once). After review findings are corrected, allow incremental review of the changed HEAD. Confirm the reviewer covered the final commit, any actionable findings are resolved, and exact-head CI/Preview passes before merging. Do not equate the author's own reply with independent approval or repeatedly request full reviews.
- Fix in-scope correctness or safety findings in the current PR. Move materially new architecture or unrelated findings to a follow-up issue/PR.
- A reviewer is not an open-ended source of new scope. Do not repeatedly request full reviews until no conceivable finding remains.
- Never merge merely because checks are green, but do not keep a correct PR open to pursue optional unrelated hardening.
- If a bug fix starts changing product scope, infrastructure, persistence, or client/server authority, stop expanding that PR and make the decision separately; continue other authorized independent tasks.

## Non-negotiable guardrails

1. No new baseball or scoring rule directly inside a React component or route.
2. No player-data correction, alias, merge, or display-name patch inside UI code.
3. No Supabase, database, network, storage, date reads, or platform APIs inside `packages/engine`.
4. No database calls inside pure Daily puzzle/session logic.
5. No duplicate implementation of the same rule across web and packages.
6. No large component that combines rendering, game transitions, persistence, search, scoring, and network access.
7. No generic dumping-ground files such as `utils.ts`, `helpers.ts`, or `misc.ts`.
8. No new package, repository interface, or abstraction without a concrete upcoming consumer.
9. No hidden-answer leakage through HTML, serialized props, initial payloads, APIs, logs, or share output.
10. No direct generated-artifact edits when the correct fix belongs in source data, normalization, or auditable corrections.
11. Published Daily puzzles are immutable; changes require an explicit new version or editorial action.
12. Tests live with the layer that owns the behavior.
13. No bug-fix PR may silently introduce a new architecture and then edit the canonical plan to justify it.
14. No pull request may combine separate review findings solely because they were discovered in the same review.

## File and component discipline

- Target fewer than 300 lines per source file.
- Any file above 500 lines requires explicit justification and a decomposition review.
- React components should primarily render state and dispatch actions.
- Route handlers should validate, authorize, call a service/repository, and format a response.
- Pure transformations should be exported and tested independently.
- Prefer explicit domain names over vague reusable names.

## Required PR architecture section

Every substantial PR must state:

- **Owning layer:** where the behavior belongs.
- **Dependency impact:** new or changed dependencies and why they are allowed.
- **Boundary check:** confirmation that rules, data normalization, persistence, and UI remain separated.
- **Duplication check:** whether similar logic exists elsewhere.
- **Documentation impact:** files updated, or why no canonical document changed.
- **Portability impact:** whether portable logic remains free of web/database dependencies.
- **Scope check:** the original goal, explicit exclusions, and whether any decomposition trigger was crossed.
- **Review disposition:** which findings were fixed here and which were moved to follow-up work.

“Architecture impact: none” is acceptable only with a brief explanation.

## Definition of done

A change is complete only when:

1. Behavior and ownership are clear.
2. Focused tests cover the behavior at the owning layer.
3. Build, tests, typecheck, lint, and file-size checks pass as applicable.
4. User-facing changes are checked on common mobile web sizes.
5. Answer leakage and spoiler-safe sharing remain protected.
6. No prohibited dependency direction or duplicated rule was introduced.
7. Relevant canonical documentation is updated in the same PR.
8. The PR description contains the architecture section above.
9. The final diff still matches the pre-implementation scope contract.
10. New findings outside that contract are recorded separately rather than silently absorbed.

## Working protocol

1. Start from the latest `main` and verify the target branch and PR base.
2. Read the canonical blueprint and only the relevant architecture/spec files.
3. Write the scope contract and identify decomposition triggers before changing code.
4. Identify the owning layer and dependency direction.
5. Implement behavior and focused tests together as one coherent local change.
6. Verify package boundaries and search for duplicate logic.
7. Run targeted checks, inspect the final diff against the scope contract, then run repository checks once.
8. Update canonical documentation only when the approved decision actually changed.
9. Request one bounded review, resolve in-scope findings, and file materially new findings separately.
10. Do not mark complete until code, tests, PR description, docs, and the original scope agree.
11. After verified merge/deploy and handoff, reassess priorities and continue with the next safe authorized task; a PR boundary is not a session boundary.