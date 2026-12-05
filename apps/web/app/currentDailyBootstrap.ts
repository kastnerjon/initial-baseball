import type { DailyBootstrapRulesetVersion, DailyRuntimeService } from './dailyRuntimeContracts';
import { getPacificDailyDateString } from './getPacificDailyDateString';

/** Today ingress only; prior-date signed progression is deliberately unaffected. */
export async function loadCurrentDailyBootstrap(
  runtime: Pick<DailyRuntimeService, 'getBootstrap'>,
  ruleset: DailyBootstrapRulesetVersion,
  today: () => string = getPacificDailyDateString,
) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const date = today();
    const bootstrap = await runtime.getBootstrap(date, ruleset);
    if (date === today()) {
      if (bootstrap.puzzle.puzzleDate !== date) throw new Error('Daily date mismatch.');
      return bootstrap;
    }
  }
  throw new Error('Daily date changed during bootstrap.');
}
