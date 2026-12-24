# Protected hosted account candidate QA

This is the candidate acceptance runner for the existing isolated Custom account environment. It is deliberately separate from the local main regression. The job runs only reviewed main code, on an owner request, in the existing restricted `qa-custom-account` Environment. It never checks out a candidate, uses a production endpoint, accepts a caller-supplied URL, relaxes deployment protection or exports a credential.

## One-time activation (hold until independent review and full CI)

Owner approval in #477 covers the following exact Vercel Trusted Sources rule only. Add to the existing configuration without replacing unrelated entries:

- issuer: `https://token.actions.githubusercontent.com`
- claims: repository `kastnerjon/initial-baseball`, ref `refs/heads/main`, environment `qa-custom-account`, workflow_ref `kastnerjon/initial-baseball/.github/workflows/qa-hosted-account-candidate.yml@refs/heads/main`, aud `https://initial-baseball-web-git-qa-officia-2a5bf9-kastnerjons-projects.vercel.app`
- destination: `preview` only (the provider scopes the rule to Preview deployments of the project, not a single QA branch).

Verify the complete saved rule and absence of a production grant. Do not create a static bypass secret or enable a broader caller. Keep existing protected deployment access and main-only Environment restriction. The existing local regression is unchanged. Remove only this rule to revoke hosted CI access.

## Each run

1. Verify exact source review, CI, protected branch head, matching immutable READY deployment, stable protected alias, branch-only isolated Supabase binding and current #788 readiness. No production settings. The sole integration lead must prevent QA transfer/alias changes while the run executes.
2. Dispatch the workflow from main or post the exact standalone command in #477 as the repository owner: `/qa-account-candidate <40-character-protected-merge-sha> <dpl_ID>`. The trigger is restricted to the owner's immutable GitHub user ID, owner triggering actor (including reruns), and issue #477; the command is data, not shell code. No PR event, arbitrary repository, external origin or user-supplied credentials.
3. Runner independently checks exact protected GitHub head and successful deployment status before and after; it checks hosting protection, obtains short-lived GitHub OIDC scoped to the protected QA origin, signs in only dedicated synthetic accounts through the existing isolated QA OTP mechanism, and runs positive stale/explicit/ordinary adoption, cross-device, foreign-owner and issue/lost-reply browser retry, unrelated fresh-tab explicit adoption and closed-tab failed cloud save recovery tests. It emits stage-only verdicts, no traces, screenshots, session/OTP values, private payloads or credential-bearing logs. Synthetic immutable issuance remains in QA; discard only the extra test draft.
4. Independently recheck actual Vercel alias -> exact READY deployment, protected branch and isolated binding after the run. A GitHub commit status is not proof of alias mapping. If either operator attestation is missing or changed, HOLD; do not accept candidate evidence. Browser execution must pass all stages. Physical Safari and separately authorized production release remain independent gates.

The existing main-only QA Environment secret is used solely by the trusted Node test process to generate synthetic account OTPs in the isolated Supabase project. The headless browser receives neither the service key nor GitHub management credentials. The GitHub OIDC mint permission is job-scoped, so use only trusted main, pinned setup actions, locked workspace dependencies and disabled package lifecycle scripts; the dedicated service-role secret is supplied only to the runner step. Legacy JWT credentials must identify the pinned QA project and service role before any request. OIDC is attached only to the fixed origin; redirects to another origin are rejected. No new persistent secrets, app code, production deployment flags or database changes are part of this runner.
