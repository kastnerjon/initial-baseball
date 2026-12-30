import type {
  CanonicalAdvancedLine,
  CanonicalBattingLine,
  CanonicalPitchingLine,
  CanonicalPlayerReveal,
} from '@initial-baseball/baseball-data/runtime';

import { cardHighlights, hallOfFameLabel, gamesPlayed, type CardHighlight } from './playerCardStats';

export type RevealStatKind = 'hitter' | 'pitcher';
export type RevealStatValues = Record<string, number | string>;

export type CanonicalRevealStatLine = {
  kind: RevealStatKind;
  stats: RevealStatValues;
};

export type CanonicalRevealViewModel = {
  playerId: string;
  hallOfFame?: string;
  highlights?: CardHighlight[];
  displayName: string;
  playerType: 'hitter' | 'pitcher' | 'two-way';
  primaryPosition: string | null;
  yearsPlayedDisplay: string;
  teamIds: string[];
  career: {
    lines: CanonicalRevealStatLine[];
    regularSeasonPeaks?: CanonicalPlayerReveal['career']['regularSeasonPeaks'];
  };
  seasons: Array<{
    season: number;
    teamIds: string[];
    lines: CanonicalRevealStatLine[];
  }>;
};

export function createCanonicalRevealViewModel(
  reveal: CanonicalPlayerReveal,
): CanonicalRevealViewModel {
  return {
    playerId: reveal.playerId,
    hallOfFame: hallOfFameLabel(reveal.career.achievements),
    highlights: cardHighlights(reveal),
    displayName: reveal.displayName,
    playerType: reveal.playerType,
    primaryPosition: reveal.career.primaryPosition,
    yearsPlayedDisplay: `${reveal.career.firstSeason}–${reveal.career.lastSeason}`,
    teamIds: displayTeamIds(reveal.career.teamIdentities, reveal.career.teamIds),
    career: {
      lines: buildStatLines({
        playerType: reveal.playerType,
        games: gamesPlayed(reveal),
        batting: reveal.career.batting,
        pitching: reveal.career.pitching,
        advanced: reveal.career.advanced,
      }),
      ...(reveal.career.regularSeasonPeaks
        ? { regularSeasonPeaks: reveal.career.regularSeasonPeaks } : {}),
    },
    seasons: reveal.seasons.map((season) => ({
      season: season.season,
      teamIds: displayTeamIds(season.teamIdentities, season.teamIds),
      lines: buildStatLines({
        playerType: reveal.playerType,
        games: season.positions,
        batting: season.batting,
        pitching: season.pitching,
        advanced: season.advanced,
      }),
    })),
  };
}

function displayTeamIds(
  teamIdentities: Array<{ abbreviation: string }> | undefined,
  sourceTeamIds: string[],
): string[] {
  const abbreviations = teamIdentities?.map((team) => team.abbreviation);
  return abbreviations?.length ? [...abbreviations] : [...sourceTeamIds];
}

function buildStatLines({
  playerType,
  games,
  batting,
  pitching,
  advanced,
}: {
  playerType: CanonicalPlayerReveal['playerType'];
  games: Record<string, number | null> | null;
  batting: CanonicalBattingLine | null;
  pitching: CanonicalPitchingLine | null;
  advanced: CanonicalAdvancedLine | null;
}): CanonicalRevealStatLine[] {
  if (playerType === 'hitter') {
    return [{ kind: 'hitter', stats: { G: value(games?.gamesAll), ...formatBatting(batting, advanced) } }];
  }
  if (playerType === 'pitcher') {
    return [{ kind: 'pitcher', stats: { G: value(games?.gamesPitcher), ...formatPitching(pitching) } }];
  }
  return [
    { kind: 'hitter', stats: { G: value(games?.gamesAll), ...formatBatting(batting, advanced) } },
    { kind: 'pitcher', stats: { G: value(games?.gamesPitcher), ...formatPitching(pitching) } },
  ];
}

function formatBatting(
  batting: CanonicalBattingLine | null,
  advanced: CanonicalAdvancedLine | null,
): RevealStatValues {
  return {
    AB: value(batting?.atBats),
    '2B': value(batting?.doubles),
    '3B': value(batting?.triples),
    BB: value(batting?.walks),
    H: value(batting?.hits),
    HR: value(batting?.homeRuns),
    BA: rate(batting?.battingAverage),
    R: value(batting?.runs),
    RBI: value(batting?.runsBattedIn),
    SB: value(batting?.stolenBases),
    OBP: rate(advanced?.onBasePercentage),
    SLG: rate(advanced?.sluggingPercentage),
    OPS: rate(advanced?.ops),
  };
}

function formatPitching(pitching: CanonicalPitchingLine | null): RevealStatValues {
  return {
    W: value(pitching?.wins),
    H: value(pitching?.hitsAllowed),
    ER: value(pitching?.earnedRuns),
    BB: value(pitching?.walksAllowed),
    L: value(pitching?.losses),
    SV: value(pitching?.saves),
    ERA: fixed(pitching?.earnedRunAverage, 2),
    WHIP: fixed(pitching?.whip, 2),
    K: value(pitching?.strikeouts),
    IP: innings(pitching?.outsPitched),
  };
}

function value(input: number | null | undefined): number | string {
  return input ?? '—';
}

function rate(input: number | null | undefined): string {
  if (input === null || input === undefined) {
    return '—';
  }
  return input.toFixed(3).replace(/^0/, '');
}

function fixed(input: number | null | undefined, digits: number): string {
  return input === null || input === undefined ? '—' : input.toFixed(digits);
}

function innings(outs: number | null | undefined): string {
  if (outs === null || outs === undefined) {
    return '—';
  }
  return `${Math.floor(outs / 3)}.${outs % 3}`;
}
