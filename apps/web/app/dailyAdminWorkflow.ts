import 'server-only';
import { requiredPreparedPrimaryStart } from './forwardPrimaryPolicy';
import { baseballPlayers, dailyEligiblePlayers } from '@initial-baseball/baseball-data';
import type { CanonicalPlayerReveal } from '@initial-baseball/baseball-data/runtime';
import {
  DAILY_AT_BAT_COUNT,
  DAILY_PUZZLE_EPOCH,
  DAILY_REPEAT_WINDOW_DAYS,
  DAILY_REVIEWED_DATA_VERSION,
  createCanonicalDailyEditorialCandidates,
  createCanonicalDailyLineupCandidates,
  createDailyEditorialHorizonService,
  createDailyPuzzleEditorialService,
  getDailyPuzzleNumber,
  resolvePublicDailyPuzzleSelection,
  replaceDailyPuzzleLineup,
  createProductionCanonicalDailySelector,
  rankPlayersByRecognizability,
  type DailyEditorialHorizonPuzzle,
  type DailyLineupCandidate,
  type DailyPlayerUsage,
  type DailyPuzzleRepository,
  type ProductionCanonicalDailySelector,
} from '@initial-baseball/daily';
import { normalizeGuess, searchCanonicalPlayers } from '@initial-baseball/engine';
import type { DailyPuzzleStatus, Player } from '@initial-baseball/shared';
import { buildDefaultDailyHints, type DefaultDailyHint } from './buildDefaultDailyHints';
import type { DailyAdminLifecycleAction } from './dailyAdminLifecycleActions';
import { createPlayerIdentity } from './dailyPuzzleAdapters';
import { DAILY_PUZZLE_OVERRIDES } from './dailyPuzzleOverrides';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { getCanonicalRuntime, resolveCanonicalPlayerId } from './serverCanonicalData';

export type { DailyAdminLifecycleAction } from './dailyAdminLifecycleActions';

export interface DailyAdminWorkflowDependencies {
  candidates: readonly DailyLineupCandidate[];
  reviewedDataVersion: string;
  selectProductionLineup: ProductionCanonicalDailySelector;
  getCurrentDailyDate: () => string;
  loadReveal: (canonicalPlayerId: string) => CanonicalPlayerReveal;
}

export type DailyAdminHistoricalLineup = {
  puzzleDate: string;
  puzzleNumber: number;
  status: DailyPuzzleStatus | 'fallback' | 'missing' | 'unverified';
  players: readonly { slot: number; displayName: string; yearsPlayedDisplay: string }[];
};

export type DailyAdminPlayerSearchResult = {
  canonicalPlayerId: string;
  displayName: string;
  yearsPlayedDisplay: string;
  playerType: Player['primaryRole'];
  primaryPosition: string;
  teamsDisplay: string;
  recognizabilityRank: number | null;
  revealReady: boolean;
  requiresYearDisambiguation: boolean;
};

export type DailyAdminPlayerPreview = DailyAdminPlayerSearchResult & {
  initials: string;
  hints: readonly DefaultDailyHint[];
  reveal: CanonicalPlayerReveal;
};

export type DailyAdminWorkflowErrorKind =
  | 'invalid-lineup'
  | 'not-future-puzzle'
  | 'not-current-scheduled-puzzle'
  | 'unknown-player';

export class DailyAdminWorkflowError extends Error {
  constructor(
    public readonly kind: DailyAdminWorkflowErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'DailyAdminWorkflowError';
  }
}

export interface DailyAdminWorkflow {
  getHorizon(startDate?: string, days?: number): Promise<readonly DailyEditorialHorizonPuzzle[]>;
  getHistory(endDate: string, days?: number): Promise<readonly DailyAdminHistoricalLineup[]>;
  ensureHorizon(input: {
    actorId: string;
    occurredAt: string;
    startDate?: string;
    days?: number;
  }): Promise<readonly DailyEditorialHorizonPuzzle[]>;
  searchPlayers(query: string): readonly DailyAdminPlayerSearchResult[];
  previewPlayer(canonicalPlayerId: string, puzzleDate: string): DailyAdminPlayerPreview | null;
  replaceSelection(input: {
    puzzleDate: string;
    slot: number;
    canonicalPlayerId: string;
    actorId: string;
    occurredAt: string;
  }): Promise<DailyEditorialHorizonPuzzle>;
  replaceLineup(input: {
    puzzleDate: string;
    canonicalPlayerIds: readonly string[];
    actorId: string;
    occurredAt: string;
    /** Owner-authorized current-day fallback reset; ordinary edits remain scheduled-only. */
    allowCurrentDraftReset?: boolean;
  }): Promise<DailyEditorialHorizonPuzzle>;
  transitionLifecycle(input: {
    puzzleDate: string;
    action: DailyAdminLifecycleAction;
    actorId: string;
    occurredAt: string;
  }): Promise<DailyEditorialHorizonPuzzle>;
}

let defaultDependencies: DailyAdminWorkflowDependencies | null = null;

export function createDailyAdminWorkflow(
  repository: DailyPuzzleRepository,
  dependencies?: DailyAdminWorkflowDependencies,
): DailyAdminWorkflow {
  const resolvedDependencies = dependencies ?? getDefaultDependencies();
  const horizonService = createDailyEditorialHorizonService(repository);
  const editorialService = createDailyPuzzleEditorialService(repository);
  const candidatesById = new Map(
    resolvedDependencies.candidates.map(candidate => [candidate.canonicalPlayerId, candidate]),
  );
  const visibleNameCounts = countVisibleNames(resolvedDependencies.candidates);
  const searchCandidates = resolvedDependencies.candidates.map(candidate => ({
    id: candidate.canonicalPlayerId,
    displayName: candidate.player.displayName,
    fullName: candidate.player.fullName,
    aliases: candidate.player.aliases,
    primaryPosition: candidate.player.primaryPosition,
    firstYear: candidate.player.firstYear,
    lastYear: candidate.player.lastYear,
    teamsDisplay: candidate.player.teamsDisplay,
    playerType: candidate.player.primaryRole,
  }));

  return {
    async getHorizon(startDate = getDefaultStartDate(resolvedDependencies), days) {
      return horizonService.getHorizon({
        startDate,
        ...(days === undefined ? {} : { days }),
        candidates: resolvedDependencies.candidates,
        usageHistory: await getUsageHistory(repository, startDate, resolvedDependencies),
      });
    },

    async getHistory(endDate, days = 30) {
      if (!Number.isInteger(days) || days < 1 || days > 30) {
        throw new Error('Daily admin history pages must contain between 1 and 30 days.');
      }
      const parsedEnd = Date.parse(`${endDate}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate)
        || !Number.isFinite(parsedEnd)
        || new Date(parsedEnd).toISOString().slice(0, 10) !== endDate
        || endDate < DAILY_PUZZLE_EPOCH
        || endDate > resolvedDependencies.getCurrentDailyDate()) {
        throw new Error('Daily admin history date is outside the available Daily range.');
      }
      const startDate = addDays(endDate, -(days - 1)) < DAILY_PUZZLE_EPOCH
        ? DAILY_PUZZLE_EPOCH
        : addDays(endDate, -(days - 1));
      const records = await repository.listByDateRange(startDate, endDate);
      const cutoff = requiredPreparedPrimaryStart();
      const recordsByDate = new Map(records.map(record => [record.puzzleDate, record]));
      return enumerateDates(startDate, endDate).reverse().map(puzzleDate => {
        const record = recordsByDate.get(puzzleDate) ?? null;
        if (cutoff && puzzleDate >= cutoff && record?.status !== 'scheduled') {
          return { puzzleDate, puzzleNumber: getDailyPuzzleNumber(puzzleDate), players: [],
            status: !record || record.status === 'draft' ? 'missing' as const : 'unverified' as const };
        }
        const decision = resolvePublicDailyPuzzleSelection(puzzleDate, record);
        // Drafts and pre-editorial-era records were never the public lineup.
        const useEditorial = record !== null && (
          decision.kind === 'editorial' || decision.kind === 'archived-unavailable'
        );
        if (useEditorial) {
          return {
            puzzleDate,
            puzzleNumber: record.puzzleNumber,
            status: record.status,
            players: [...record.selections]
              .sort((left, right) => left.slot - right.slot)
              .map(selection => {
                const player = candidatesById.get(selection.canonicalPlayerId)?.player;
                return {
                  slot: selection.slot,
                  displayName: player?.displayName ?? 'Player unavailable',
                  yearsPlayedDisplay: player?.yearsPlayedDisplay ?? '—',
                };
              }),
          };
        }
        return {
          puzzleDate,
          puzzleNumber: getDailyPuzzleNumber(puzzleDate),
          status: 'fallback' as const,
          players: resolvedDependencies.selectProductionLineup(puzzleDate).map((selection, index) => ({
            slot: index + 1,
            displayName: selection.player.displayName,
            yearsPlayedDisplay: selection.player.yearsPlayedDisplay,
          })),
        };
      });
    },

    async ensureHorizon({
      actorId,
      occurredAt,
      startDate = getDefaultStartDate(resolvedDependencies),
      days,
    }) {
      return horizonService.ensureHorizon({
        startDate,
        actorId,
        occurredAt,
        reviewedDataVersion: resolvedDependencies.reviewedDataVersion,
        candidates: resolvedDependencies.candidates,
        usageHistory: await getUsageHistory(repository, startDate, resolvedDependencies),
        ...(days === undefined ? {} : { days }),
      });
    },

    searchPlayers(query) {
      return searchCanonicalPlayers(query, searchCandidates).flatMap(result => {
        const candidate = candidatesById.get(result.playerId);
        return candidate === undefined
          ? []
          : [toPlayerSearchResult(candidate, result.requiresYearDisambiguation ?? false)];
      });
    },

    previewPlayer(canonicalPlayerId, puzzleDate) {
      const candidate = candidatesById.get(canonicalPlayerId);
      if (candidate === undefined) return null;

      return {
        ...toPlayerSearchResult(
          candidate,
          (visibleNameCounts.get(normalizeGuess(candidate.player.displayName)) ?? 0) > 1,
        ),
        initials: createPlayerIdentity(candidate.player, puzzleDate).initials,
        hints: buildDefaultDailyHints(candidate.player),
        reveal: resolvedDependencies.loadReveal(canonicalPlayerId),
      };
    },

    async replaceSelection(input) {
      assertFuturePuzzle(input.puzzleDate, resolvedDependencies);
      if (!candidatesById.has(input.canonicalPlayerId)) {
        throw new DailyAdminWorkflowError(
          'unknown-player',
          `Canonical Daily candidate ${input.canonicalPlayerId} is unavailable.`,
        );
      }

      return horizonService.replaceSelection({
        ...input,
        candidates: resolvedDependencies.candidates,
        usageHistory: await getUsageHistory(repository, input.puzzleDate, resolvedDependencies),
      });
    },

    async replaceLineup(input) {
      const currentDailyDate = resolvedDependencies.getCurrentDailyDate();
      const isCurrentScheduledCorrection = input.puzzleDate === currentDailyDate;
      if (!isCurrentScheduledCorrection) {
        assertFuturePuzzle(input.puzzleDate, resolvedDependencies);
      }

      if (input.canonicalPlayerIds.length !== DAILY_AT_BAT_COUNT) {
        throw new DailyAdminWorkflowError(
          'invalid-lineup',
          `Daily lineup must contain exactly ${DAILY_AT_BAT_COUNT} canonical player IDs.`,
        );
      }
      if (new Set(input.canonicalPlayerIds).size !== DAILY_AT_BAT_COUNT) {
        throw new DailyAdminWorkflowError('invalid-lineup', 'Daily lineup contains duplicate canonical players.');
      }
      for (const canonicalPlayerId of input.canonicalPlayerIds) {
        if (!candidatesById.has(canonicalPlayerId)) {
          throw new DailyAdminWorkflowError(
            'unknown-player',
            `Canonical Daily candidate ${canonicalPlayerId} is unavailable.`,
          );
        }
      }

      if (isCurrentScheduledCorrection) {
        const current = await repository.getByDate(input.puzzleDate);
        if (current?.status === 'scheduled') {
          await editorialService.correctScheduledLineup(input);
        } else if (current?.status === 'draft' && input.allowCurrentDraftReset === true) {
          // Reuse the reviewed pure mutation and save against the *same* revision
          // that was checked as draft. A concurrent schedule must reject this
          // reset rather than turn a scheduled puzzle back into fallback.
          const updated = replaceDailyPuzzleLineup(current, input);
          await repository.save(updated, { expectedRevision: current.revision });
        } else {
          throw new DailyAdminWorkflowError(
            'not-current-scheduled-puzzle',
            `Daily puzzle ${input.puzzleDate} must be scheduled, or be a draft with an explicit same-day reset.`,
          );
        }
      } else {
        await editorialService.replaceLineup(input);
      }

      const [puzzle] = await horizonService.getHorizon({
        startDate: input.puzzleDate,
        days: 1,
        candidates: resolvedDependencies.candidates,
        usageHistory: await getUsageHistory(repository, input.puzzleDate, resolvedDependencies),
      });
      if (puzzle === undefined) throw new Error(`Daily puzzle not available for ${input.puzzleDate}.`);
      return puzzle;
    },

    async transitionLifecycle(input) {
      const transitionInput = {
        puzzleDate: input.puzzleDate,
        actorId: input.actorId,
        occurredAt: input.occurredAt,
      };

      if (input.action === 'schedule') {
        const current = await repository.getByDate(input.puzzleDate);
        const isCurrentScheduledPuzzle = input.puzzleDate === resolvedDependencies.getCurrentDailyDate()
          && current?.status === 'scheduled';
        if (!isCurrentScheduledPuzzle) await editorialService.schedule(transitionInput);
      }
      if (input.action === 'publish') await editorialService.publish(transitionInput);
      if (input.action === 'archive') await editorialService.archive(transitionInput);

      const [puzzle] = await horizonService.getHorizon({
        startDate: input.puzzleDate,
        days: 1,
        candidates: resolvedDependencies.candidates,
        usageHistory: await getUsageHistory(repository, input.puzzleDate, resolvedDependencies),
      });
      if (puzzle === undefined) {
        throw new Error(`Daily puzzle not available for ${input.puzzleDate}.`);
      }
      return puzzle;
    },
  };
}

function getDefaultDependencies(): DailyAdminWorkflowDependencies {
  defaultDependencies ??= {
    candidates: buildCanonicalCandidates(),
    reviewedDataVersion: DAILY_REVIEWED_DATA_VERSION,
    selectProductionLineup: createProductionCanonicalDailySelector(
      DAILY_PUZZLE_OVERRIDES,
      resolveCanonicalPlayerId,
    ),
    getCurrentDailyDate: getPacificDailyDateString,
    loadReveal: canonicalPlayerId => getCanonicalRuntime().getReveal(canonicalPlayerId),
  };
  return defaultDependencies;
}

function buildCanonicalCandidates(): DailyLineupCandidate[] {
  const automaticCandidates = createCanonicalDailyLineupCandidates(
    rankPlayersByRecognizability(dailyEligiblePlayers),
    resolveCanonicalPlayerId,
  );
  return createCanonicalDailyEditorialCandidates(
    automaticCandidates,
    baseballPlayers,
    resolveCanonicalPlayerId,
  );
}

function toPlayerSearchResult(
  candidate: DailyLineupCandidate,
  requiresYearDisambiguation: boolean,
): DailyAdminPlayerSearchResult {
  return {
    canonicalPlayerId: candidate.canonicalPlayerId,
    displayName: candidate.player.displayName,
    yearsPlayedDisplay: candidate.player.yearsPlayedDisplay,
    playerType: candidate.player.primaryRole,
    primaryPosition: candidate.player.primaryPosition,
    teamsDisplay: candidate.player.teamsDisplay,
    recognizabilityRank: candidate.recognizabilityRank,
    revealReady: candidate.revealReady,
    requiresYearDisambiguation,
  };
}

function countVisibleNames(candidates: readonly DailyLineupCandidate[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    const key = normalizeGuess(candidate.player.displayName);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function assertFuturePuzzle(
  puzzleDate: string,
  dependencies: DailyAdminWorkflowDependencies,
): void {
  if (puzzleDate <= dependencies.getCurrentDailyDate()) {
    throw new DailyAdminWorkflowError(
      'not-future-puzzle',
      `Daily puzzle ${puzzleDate} is not a future editorial puzzle.`,
    );
  }
}

async function getUsageHistory(
  repository: DailyPuzzleRepository,
  startDate: string,
  dependencies: DailyAdminWorkflowDependencies,
): Promise<DailyPlayerUsage[]> {
  const historyStartDate = addDays(startDate, -DAILY_REPEAT_WINDOW_DAYS);
  const historyEndDate = addDays(startDate, -1);
  const persistedRecords = await repository.listByDateRange(historyStartDate, historyEndDate);
  const persistedDates = new Set(persistedRecords.map(record => record.puzzleDate));
  const cutoff = requiredPreparedPrimaryStart();
  const baseline = enumerateDates(historyStartDate, historyEndDate)
    .filter(date => !persistedDates.has(date) && (!cutoff || date < cutoff))
    .flatMap(date => dependencies.selectProductionLineup(date).map(selection => ({
      canonicalPlayerId: selection.canonicalPlayerId,
      dailyDate: date,
    })));
  const persisted = persistedRecords.flatMap(record => record.selections.map(selection => ({
    canonicalPlayerId: selection.canonicalPlayerId,
    dailyDate: record.puzzleDate,
  })));
  return [...baseline, ...persisted];
}

function getDefaultStartDate(dependencies: DailyAdminWorkflowDependencies): string {
  return addDays(dependencies.getCurrentDailyDate(), 1);
}

function enumerateDates(startDate: string, endDate: string): string[] {
  if (startDate > endDate) return [];
  const dates: string[] = [];
  for (let date = startDate; date <= endDate; date = addDays(date, 1)) dates.push(date);
  return dates;
}

function addDays(value: string, days: number): string {
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(timestamp)) {
    throw new Error(`Invalid Daily administration date: ${value}.`);
  }
  const date = new Date(timestamp);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
