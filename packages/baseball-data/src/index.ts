import type { Player } from '@initial-baseball/shared';
import preparedPlayers from './generated/serving-players.json';

export { deriveBaseballDisplayName } from './prepareRoster';
export {
  applyPlayerAdminCorrection,
  buildPlayerAdminRecord,
  validatePlayerAdminCorrection,
  validatePlayerForAdmin,
  type PlayerAdminCorrection,
  type PlayerAdminPatch,
  type PlayerAdminRecord,
  type PlayerAdminValidationIssue,
} from './playerAdminRecords';

export type NormalizedPlayerRow = {
  externalSource: string;
  externalId: string;
  fullName: string;
  displayName: string;
  primaryRole: 'hitter' | 'pitcher' | 'two_way';
  primaryPosition: string;
  mainDecade: string;
  primaryTeam: string;
  teamsDisplay: string;
  dailyEligibilityTier: 'core' | 'extended' | 'none';
  dailyEligible: boolean;
};

export const baseballPlayers = preparedPlayers as unknown as Player[];
export const dailyEligiblePlayers = baseballPlayers.filter((player) => player.dailyEligible);
export const coreDailyEligiblePlayers = baseballPlayers.filter((player) => player.dailyEligibilityTier === 'core');
export const extendedDailyEligiblePlayers = baseballPlayers.filter((player) => player.dailyEligibilityTier === 'extended');
