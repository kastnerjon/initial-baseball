import { getDailyPointsRange } from '@initial-baseball/engine';
import type { DailyCompletedAtBat } from '@initial-baseball/shared';
import { createDailyScorecardPoints, formatDailyScorecardPoints } from '../dailyScorecard';
import { creationShareUrl } from '../customLineupShareUrl';

/** Use only terminal outcome facts and the unlisted friend link. Do not
 * accept an answer map, guesses, clue values, creator name or untrusted title. */
export function createCustomLineupResultShareText(puzzleId:string, origin:string,
  atBatCount:number, completedAtBats:readonly DailyCompletedAtBat[]):string|null {
  const url=creationShareUrl(puzzleId,origin);
  if(!url || !Number.isInteger(atBatCount) || atBatCount<1 || atBatCount>10
    || completedAtBats.length!==atBatCount || completedAtBats.some((b,i)=>b.pitchNumber!==i+1)) return null;
  const points=createDailyScorecardPoints([...completedAtBats],'points-v4');
  const total=Object.values(points).reduce((sum,p)=>sum+p,0);
  const maximum=getDailyPointsRange('points-v4',atBatCount)!.maximumPoints;
  return ['Custom Lineup','by Initial Baseball','',
    formatDailyScorecardPoints(total)+'/'+maximum+' PTS · '+Math.round(100*total/maximum)+'%',
    '',...completedAtBats.map(b=>'AB '+b.pitchNumber+': '+formatDailyScorecardPoints(points[b.pitchNumber]!)+' PTS'),
    '',url].join('\n');
}
