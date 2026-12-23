/** No fallback to another account's or pre-cutover local save. Scope is
 * server-derived display partition only, not a gameplay credential. */
type Store = Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export function scopedSignedGameStorage(storage: Store | null, scope: string): Store | null {
  if (!storage || (scope !== 'guest' && !/^[a-f0-9]{64}$/.test(scope))) return null;
  const key = (value: string) => 'initial-baseball:signed-save:v1:' + scope + ':' + value;
  return {
    getItem: value => storage.getItem(key(value)),
    setItem: (value, data) => storage.setItem(key(value), data),
    removeItem: value => storage.removeItem(key(value)),
  };
}
