import { getPacificDailyDateString } from './getPacificDailyDateString';

// Preserve the one reviewed recovery in gameplay and historical metadata.
export function validPrimaryPreparationDate(date: string, revision: number, timestamp: string): boolean {
  const prepared = getPacificDailyDateString(new Date(timestamp));
  return prepared < date || (date === '2026-12-27' && revision === 1 && prepared === date);
}
