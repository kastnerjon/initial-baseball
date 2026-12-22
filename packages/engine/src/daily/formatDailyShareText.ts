import {
  CLASSIC_DAILY_RULESET_VERSION,
  POINTS_V3_DAILY_RULESET_VERSION,
  POINTS_V4_DAILY_RULESET_VERSION,
  POINTS_V2_DAILY_RULESET_VERSION,
  isDailyPointsRulesetVersion,
  type DailyRulesetVersion,
  type DailyShareResult,
} from '@initial-baseball/shared';

/** A published lineup title is presentation only; never changes result identity. */
export function formatDailyShareText(result: DailyShareResult, editionTitle?: string): string {
  const heading = editionTitle?.replace(/[\r\n\u2028\u2029]+/g, ' ').trim()
    || `${getDailyModeName(result.rulesetVersion)} #${result.puzzleNumber}`;
  const scoreLine = isDailyPointsRulesetVersion(result.rulesetVersion)
    ? `${result.points.points}/${result.points.maximumPoints} PTS · ${result.summary.strikeouts} K`
    : `${result.summary.runs} R / ${result.summary.hits} H / ${result.summary.outs} OUT`;
  const lines = [
    heading,
    'by Initial Baseball',
    '',
    scoreLine,
    '',
    ...result.pitchLines.map((line) => `${line.initials}: ${line.outcome}`),
    '',
    result.url,
  ];

  return lines.join('\n');
}

export function getDailyModeName(rulesetVersion: DailyRulesetVersion): string {
  if (rulesetVersion === CLASSIC_DAILY_RULESET_VERSION) return 'Classic Inning';
  if (rulesetVersion === POINTS_V2_DAILY_RULESET_VERSION
    || rulesetVersion === POINTS_V3_DAILY_RULESET_VERSION
    || rulesetVersion === POINTS_V4_DAILY_RULESET_VERSION) return 'Daily Nine';
  return 'Daily Inning';
}
