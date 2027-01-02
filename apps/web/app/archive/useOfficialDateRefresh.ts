import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { watchPacificDay } from '../watchPacificDay';

// The browser can retire yesterday's Today label, but only a fresh server
// response can admit dates, lineups and actions for the existing URL.
export function useOfficialDateRefresh(serverDay: string) {
  const router = useRouter();
  const requested = useRef('');
  const [clock, setClock] = useState('');
  useEffect(() => {
    let reconnect: (() => void) | undefined;
    return watchPacificDay(day => {
      setClock(day);
      if (day <= serverDay) { requested.current = ''; return; }
      if (requested.current === day) return;
      function refresh() {
        requested.current = day;
        router.refresh();
      }
      if (navigator.onLine) refresh();
      else {
        reconnect = refresh;
        window.addEventListener('online', reconnect, { once: true });
      }
    }, () => {
      if (reconnect) window.removeEventListener('online', reconnect);
    });
  }, [serverDay, router]);
  return clock > serverDay;
}
