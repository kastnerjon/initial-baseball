import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { watchPacificDay } from '../watchPacificDay';

const RETRY_DELAY = 10_000;

// The browser can retire yesterday's Today label, but only a fresh server
// response can admit dates, lineups and actions for the existing URL.
export function useOfficialDateRefresh(serverDay: string) {
  const router = useRouter();
  const last = useRef({ day: '', next: 0 });
  const [clock, setClock] = useState('');
  useEffect(() => {
    let pending = '';
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      if (!pending || !navigator.onLine || document.visibilityState === 'hidden') return;
      clearTimeout(timer);
      const first = last.current.day !== pending;
      const now = Date.now();
      if (!first && now < last.current.next) {
        // Coalesce a burst of foreground and network events into one retry.
        timer = setTimeout(refresh, last.current.next - now);
        return;
      }
      last.current = { day: pending, next: now + RETRY_DELAY };
      // refresh() has no completion signal. Retry automatically once, then
      // require a new foreground or reconnect event until props catch up.
      if (first) timer = setTimeout(refresh, RETRY_DELAY);
      router.refresh();
    }
    function clear() {
      clearTimeout(timer);
      pending = '';
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
    }
    return watchPacificDay(day => {
      setClock(day);
      if (day <= serverDay) { last.current = { day: '', next: 0 }; return; }
      pending = day;
      window.addEventListener('online', refresh);
      window.addEventListener('focus', refresh);
      window.addEventListener('pageshow', refresh);
      refresh();
    }, clear);
  }, [serverDay, router]);
  return clock > serverDay;
}
