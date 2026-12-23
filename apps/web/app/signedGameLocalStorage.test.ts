import { describe, expect, it } from 'vitest';
import { scopedSignedGameStorage } from './signedGameLocalStorage';
import { getDailyModeStorage } from './dailyModeStorage';
describe('signed local gameplay partition', () => {
  it('isolates guest, both accounts and historical saves, including reset', () => {
    const rows = new Map<string,string>();
    const store = { getItem: (key: string) => rows.get(key) ?? null,
      setItem: (key: string, value: string) => { rows.set(key,value); },
      removeItem: (key: string) => { rows.delete(key); } };
    const id = 'daily-2026-12-23-editorial-abcdef01';
    const key = 'initial-baseball:daily:2026-12-23';
    const legacy = getDailyModeStorage('points-v4', store, id)!;
    const guest = getDailyModeStorage('points-v4', scopedSignedGameStorage(store,'guest'), id)!;
    const a = getDailyModeStorage('points-v4', scopedSignedGameStorage(store,'a'.repeat(64)), id)!;
    const b = getDailyModeStorage('points-v4', scopedSignedGameStorage(store,'b'.repeat(64)), id)!;
    legacy.setItem(key,'legacy');
    expect(guest.getItem(key)).toBeNull();
    expect(a.getItem(key)).toBeNull();
    guest.setItem(key,'guest');
    a.setItem(key,'a');
    b.setItem(key,'b');
    a.removeItem(key);
    expect(a.getItem(key)).toBeNull();
    expect(b.getItem(key)).toBe('b');
    expect(guest.getItem(key)).toBe('guest');
    expect(legacy.getItem(key)).toBe('legacy');
    expect(scopedSignedGameStorage(store,'')).toBeNull();
    expect(scopedSignedGameStorage(null,'guest')).toBeNull();
  });
});
