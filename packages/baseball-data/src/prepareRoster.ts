import type { Player } from '@initial-baseball/shared';

const displayNameOverrides: Readonly<Record<string, string>> = {
  'david americo ortiz arias': 'David Ortiz',
};
const suffixes = new Set(['jr', 'jr.', 'sr', 'sr.', 'ii', 'iii', 'iv', 'v']);
const surnameParticles = new Set(['da', 'de', 'del', 'della', 'der', 'di', 'dos', 'du', 'la', 'le', 'van', 'von']);

export function deriveBaseballDisplayName(player: Pick<Player, 'displayName' | 'fullName'>): string {
  const override = displayNameOverrides[normalizeName(player.fullName)]
    ?? displayNameOverrides[normalizeName(player.displayName)];

  if (override !== undefined) {
    return override;
  }

  const parts = player.displayName.trim().split(/\s+/).filter(Boolean);

  if (parts.length <= 2) {
    return player.displayName.trim();
  }

  const firstName = parts[0];
  const suffix = parts[parts.length - 1];

  if (firstName === undefined || suffix === undefined) {
    return player.displayName.trim();
  }

  const hasSuffix = suffixes.has(suffix.toLocaleLowerCase());
  const surnameEndIndex = hasSuffix ? parts.length - 2 : parts.length - 1;
  let surnameStartIndex = surnameEndIndex;

  while (surnameStartIndex > 1) {
    const precedingPart = parts[surnameStartIndex - 1];

    if (precedingPart === undefined || !surnameParticles.has(precedingPart.toLocaleLowerCase())) {
      break;
    }

    surnameStartIndex -= 1;
  }

  return [
    firstName,
    ...parts.slice(surnameStartIndex, surnameEndIndex + 1),
    ...(hasSuffix ? [suffix] : []),
  ].join(' ');
}

function normalizePlayerDisplayName(player: Player): Player {
  const displayName = deriveBaseballDisplayName(player);

  if (displayName === player.displayName) {
    return player;
  }

  return {
    ...player,
    displayName,
    aliases: deduplicateNames([player.displayName, ...player.aliases], displayName, player.fullName),
  };
}

function deduplicateNames(names: string[], displayName: string, fullName: string): string[] {
  const reserved = new Set([normalizeName(displayName), normalizeName(fullName)]);
  const seen = new Set<string>();

  return names.filter((name) => {
    const normalized = normalizeName(name);

    if (normalized.length === 0 || reserved.has(normalized) || seen.has(normalized)) {
      return false;
    }

    seen.add(normalized);
    return true;
  });
}

function normalizeName(value: string): string {
  return value
    .trim()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase();
}

export function prepareRoster(
  generatedPlayerRows: readonly Player[],
  teamHistoryOverrides: Readonly<Record<string, string>>,
  pitcherSaves: Readonly<Record<string, number>>,
): Player[] {
  return generatedPlayerRows.map(normalizePlayerDisplayName).map((row) => {
    const correctedTeams = teamHistoryOverrides[row.id];
    const player = correctedTeams === undefined ? row : { ...row, teamsDisplay: correctedTeams };
    if (player.careerStats?.kind !== 'pitcher') {
      return player;
    }

    const saves = pitcherSaves[player.id];

    return {
      ...player,
      careerStats: {
        ...player.careerStats,
        stats: {
          ...player.careerStats.stats,
          ...(saves === undefined ? {} : { SV: saves }),
        },
      },
    };
  });
}
