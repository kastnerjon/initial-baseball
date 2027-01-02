import { getPacificDailyDateString } from './getPacificDailyDateString';

// The Today menu and dated Discover views can be enabled independently.
export function watchPacificDay(
  onDay: (day: string, rollover: boolean, recheck: () => void) => void,
  reset?: () => void,
) {
  let current = '';
  let timer: ReturnType<typeof setTimeout>;
  function clear() {
    clearTimeout(timer);
    current = '';
    reset?.();
  }
  function check(event?: Event) {
    if (document.visibilityState === 'hidden') { clear(); return; }
    const day = getPacificDailyDateString();
    if (day === current) return;
    const rollover = !!current && !event;
    clear();
    current = day;
    // Midnight in Los Angeles is 07:00 or 08:00 UTC, including DST transitions.
    const seven = Date.parse(day + 'T07:00:00Z') + 86400000;
    const midnight = getPacificDailyDateString(new Date(seven)) === day ? seven + 3600000 : seven;
    timer = setTimeout(check, Math.max(1, midnight - Date.now()));
    onDay(day, rollover, check);
  }
  check();
  window.addEventListener('pagehide', clear);
  window.addEventListener('pageshow', check);
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', check);
  return () => {
    clear();
    window.removeEventListener('pagehide', clear);
    window.removeEventListener('pageshow', check);
    window.removeEventListener('focus', check);
    document.removeEventListener('visibilitychange', check);
  };
}
