/** Schema-gated rollout. Production stays unchanged until explicit activation. */
export function isAuthoritativeOriginalPrimaryReadEnabled(
  environment: Record<string, string | undefined> = process.env,
): boolean {
  return environment.ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED === 'true';
}
