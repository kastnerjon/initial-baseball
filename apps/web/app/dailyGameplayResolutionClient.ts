import type { DailyResolutionResponse } from './dailyRuntimeContracts';
import {
  createDailyGameplayRequestController,
  postDailyGameplayJson,
} from './dailyGameplayRequestController';

export type PendingDailyResolutionAction = 'guess' | 'give_up';

export type DailyGameplayResolutionAction =
  | { submittedPlayerId: string }
  | { giveUp: true };

type DailyGameplayResolutionClientCallbacks = {
  onPendingActionChange: (action: PendingDailyResolutionAction | null) => void;
  onErrorChange: (message: string | null, code?: string) => void;
};

type DailyGameplayResolutionRequest = {
  progressionToken: string;
  action: DailyGameplayResolutionAction;
  onSuccess: (response: DailyResolutionResponse) => void;
};

export type PostDailyResolutionJson = (
  path: string,
  body: Record<string, unknown>,
) => Promise<DailyResolutionResponse>;

export type DailyGameplayResolutionClient = {
  resolveAtBat(request: DailyGameplayResolutionRequest): Promise<boolean>;
  invalidate(): void;
  invalidateSilently(): void;
};

export function createDailyGameplayResolutionClient(
  callbacks: DailyGameplayResolutionClientCallbacks,
  postJson: PostDailyResolutionJson = (path, body) => postDailyGameplayJson<DailyResolutionResponse>(path, body),
  endpointPath = '/api/daily/resolve',
): DailyGameplayResolutionClient {
  const requestController = createDailyGameplayRequestController();

  return {
    resolveAtBat,
    invalidate,
    invalidateSilently,
  };

  function resolveAtBat({
    progressionToken,
    action,
    onSuccess,
  }: DailyGameplayResolutionRequest): Promise<boolean> {
    return requestController.request({
      onStart: () => {
        callbacks.onPendingActionChange('giveUp' in action ? 'give_up' : 'guess');
        callbacks.onErrorChange(null);
      },
      execute: () => postJson(endpointPath, { progressionToken, ...action }),
      onSuccess,
      onError: error => {
        const code = error instanceof Error ? error.message : '';
        callbacks.onErrorChange(code === 'reload_required' ? 'Refresh the page to continue with the updated game.'
          : code === 'game_expired' ? 'This Daily’s 30-day play window has ended. Your saved progress is preserved.'
          : code === 'account_admissions_paused' ? 'New account games are temporarily paused. Your saved games are still available.'
          : code === 'game_conflict' ? 'This game has saved progress on another device. Refresh to resume it.'
          : code === 'account_changed' ? 'Sign back into the original account to continue this game.'
          : code === 'browser_update_required' ? 'Update your browser or open this game in an up-to-date Safari, Chrome or Firefox to play.'
          : 'The Daily game could not complete that action. Please try again.', code);
      },
      onSettled: () => {
        callbacks.onPendingActionChange(null);
      },
    });
  }

  function invalidate(): void {
    requestController.invalidate();
    callbacks.onPendingActionChange(null);
  }

  function invalidateSilently(): void {
    requestController.invalidate();
  }
}
