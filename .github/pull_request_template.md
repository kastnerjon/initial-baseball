## Scope contract

- **Goal:**
- **Owning layer:**
- **In scope:**
- **Out of scope:**
- **Acceptance checks:**
- **Stop conditions:**

## Plain-English summary

<!-- In no more than three paragraphs: what does this PR do, why does it matter, and what does it deliberately not change? -->

## Architecture impact

- **Dependency impact:**
- **Boundary check:**
- **Duplication check:**
- **Portability impact:**
- **Scope check:**
- **Review disposition:**

## Web experience impact

<!-- Every user-facing proposal starts in docs/engineering/web-visual-system.md before a design is chosen. -->
- **Scope and standard affected** (Local / Component-wide / Global)
- **Automatic consumers and separate implementations**
- **Recommended propagation, intentional differences and owner decisions** (#815)
- **Map changes, complete journeys and adjacent states checked** (include mobile/desktop evidence, keyboard, touch, failures and remaining gaps)

## Documentation impact

<!-- Check the applicable lines and name the files. -->

- [ ] Product behavior or game rules changed; the blueprint/spec was updated.
- [ ] Architecture, persistence, data, or API contracts changed; canonical architecture/spec docs were updated.
- [ ] Roadmap, deployment, hosted configuration, or resumption state changed; `docs/START-HERE.md` and/or `tasks/todo.md` were updated.
- [ ] A new durable decision or open question was recorded for future sessions.
- [ ] No canonical documentation change is required for this material diff.

Documentation exception: <!-- Required only when no canonical doc changes. Give a specific reason; “none,” “N/A,” or “no impact” is invalid. -->

After the final diff, state whether a new conversation can resume correctly from `AGENTS.md`, `docs/START-HERE.md`, and `tasks/todo.md`.

## Gameplay parity

<!-- Required for gameplay-related changes. Replace ALL placeholders with concrete evidence. -->
- **Baseline:** <!-- actual production mode and hint, guess, save, result interaction -->
- **Shared path:** <!-- which existing game component, rules and transport are reused -->
- **Interaction/network differences:** <!-- extra calls, latency, controls, or "None; existing playing behavior preserved." -->
- **Verification:** <!-- actual primary, secondary and Custom parity checks; mark pending gates honestly -->
- **Approved divergence:** <!-- "None; production parity maintained." or exact owner decision/risk -->

## Data and answer integrity

- [ ] No hidden answer, canonical answer ID, hint, reveal, credential, or service-role data leaks through public HTML, payloads, bundles, APIs, logs, or share output.
- [ ] Player facts and corrections remain in `packages/baseball-data`, not UI or operational rows.
- [ ] Generated artifacts were rebuilt rather than hand-edited.
- [ ] Not applicable; explained below.

## Verification plan (required before implementation; update for final diff)

- **Risk / affected behavior and dependencies:**
- **Failure modes and required evidence:**
- **Exact prior evidence retained / omitted suites and justification:**
- **Final diff classification and independent verification of adequacy:**

The trusted CI classifier, not this declaration, determines eligibility for focused verification. Unknown or mixed impact defaults to full.

## Validation

- [ ] Focused tests at the behavior-owning layer.
- [ ] Full test suite.
- [ ] Typecheck.
- [ ] Lint, where applicable.
- [ ] Production build.
- [ ] File-size check.
- [ ] Data/runtime QA, where applicable.
- [ ] Mobile/browser check for user-facing changes.
- [ ] Documentation-impact check.
- [ ] One bounded review.

List commands, hosted checks, and anything still pending.

## Overrides introduced or changed

<!-- List each override and reason, or write “None.” -->

## Follow-up work

<!-- Record findings deliberately excluded from this PR. -->
