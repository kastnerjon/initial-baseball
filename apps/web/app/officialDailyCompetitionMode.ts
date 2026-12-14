export type OfficialDailyCompetitionMode = 'legacy-practice' | 'ranked';

// One deployment cutover for the publication contract. Never set per edition.
export function isIssuanceBoundCompetitionEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED === 'true';
}
