import type { CanonicalPlayerReveal } from '@initial-baseball/baseball-data/runtime';

export type CardHighlight = { label: string; year: number; display: string };

export function hallOfFameLabel(achievements: CanonicalPlayerReveal['career']['achievements']) {
  const hall = achievements?.hallOfFame;
  if (!hall || typeof hall !== 'object' || !('inducted' in hall) || hall.inducted !== true) return '';
  const induction = 'induction' in hall ? hall.induction : null;
  const year = induction && typeof induction === 'object' && 'year' in induction ? induction.year : null;
  return typeof year === 'number' && Number.isInteger(year) && year > 0
    ? 'Hall of Fame · ' + year : 'Hall of Fame';
}

// Each appearance record already combines all teams in that season.
export function gamesPlayed({ career, seasons }: CanonicalPlayerReveal) {
  function total(field: string) {
    if (!seasons.length || seasons.length !== career.seasonCount) return null;
    let sum = 0;
    for (const season of seasons) {
      const count = season.positions?.[field];
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return null;
      sum += count;
    }
    return sum;
  }
  return { gamesAll: total('gamesAll'), gamesPitcher: total('gamesPitcher') };
}

// Rank raw values before formatting. For ties retain the earliest season.
export function cardHighlights({ playerType, seasons }: CanonicalPlayerReveal): CardHighlight[] {
  const results: CardHighlight[] = [];
  function best(label: string, read: (s: CanonicalPlayerReveal['seasons'][number]) => number | null | undefined,
    format = (n: number) => n.toLocaleString('en-US'), lowest = false) {
    let winner: { year: number; value: number } | undefined;
    for (const s of seasons) {
      const n = read(s);
      if (n == null || !Number.isFinite(n) || n < 0) continue;
      if (!winner || (lowest ? n < winner.value : n > winner.value)
        || (n === winner.value && s.season < winner.year)) winner = { year: s.season, value: n };
    }
    if (winner) results.push({ label, year: winner.year, display: format(winner.value) });
  }
  const rate = (n: number) => n.toFixed(3).replace(/^0/, '');
  const fixed = (n: number) => n.toFixed(2);
  if (playerType !== 'pitcher') {
    best('Hits', s => s.batting?.hits);
    best('HR', s => s.batting?.homeRuns);
    best('RBI', s => s.batting?.runsBattedIn);
    best('SB', s => s.batting?.stolenBases);
    best('AVG', s => (s.batting?.atBats ?? 0) >= 400 ? s.batting?.battingAverage : null, rate);
    best('OPS', s => (s.batting?.atBats ?? 0) >= 400 ? s.advanced?.ops : null, rate);
  }
  if (playerType !== 'hitter') {
    best('Wins', s => s.pitching?.wins);
    best('K', s => s.pitching?.strikeouts);
    best('Saves', s => s.pitching?.saves);
    best('IP', s => s.pitching?.outsPitched, n => Math.floor(n / 3) + '.' + n % 3);
    best('Lowest ERA', s => (s.pitching?.outsPitched ?? 0) >= 150 ? s.pitching?.earnedRunAverage : null, fixed, true);
    best('Lowest WHIP', s => (s.pitching?.outsPitched ?? 0) >= 150 ? s.pitching?.whip : null, fixed, true);
  }
  return results;
}
