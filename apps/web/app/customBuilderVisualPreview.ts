/** Opt-in visual drafting only. The protected branch carries no database
 * credentials and neither public issuance nor gameplay transport is enabled.
 * The API retains its independent default-off gates. */
export function isCustomBuilderVisualPreview(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.VERCEL_ENV === 'preview'
    && env.VERCEL_GIT_COMMIT_REF === 'feat/custom-builder-visual'
    && env.CUSTOM_LINEUP_VISUAL_PREVIEW === 'true'
    && env.CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED !== 'true'
    && env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED !== 'true';
}
