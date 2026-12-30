import { parseCustomLineupTitle, type DailyCompletedAtBat } from '@initial-baseball/shared';
import { createDailyScorecardPoints, formatDailyScorecardPoints } from '../dailyScorecard';
import { creationShareUrl } from '../customLineupShareUrl';

/** Share validated issued display metadata, terminal score facts and the
 * unlisted friend link. Never accept an answer map, guesses or clue values. */
export function createCustomLineupResultShareText(puzzleId:string, origin:string,
  atBatCount:number, completedAtBats:readonly DailyCompletedAtBat[], issuedTitle?:string|null):string|null {
  const url=creationShareUrl(puzzleId,origin);
  if(!url || !Number.isInteger(atBatCount) || atBatCount<1 || atBatCount>10
    || completedAtBats.length!==atBatCount || completedAtBats.some((b,i)=>b.pitchNumber!==i+1
      || typeof b.initials!=='string' || !/^[A-Z0-9]+$/.test(b.initials))) return null;
  const points=createDailyScorecardPoints([...completedAtBats],'points-v4');
  const total=Object.values(points).reduce((sum,p)=>sum+p,0);
  const title=parseCustomLineupTitle(issuedTitle);
  return [title.ok?title.title:'Custom Lineup','by Initial Baseball','',
    formatDailyScorecardPoints(total)+' PTS',
    '',...completedAtBats.map(b=>b.initials+': '+formatDailyScorecardPoints(points[b.pitchNumber]!)+' PTS'),
    '',url].join('\n');
}
