// Navigation only. Never carry a guess, score, account ID or credential.
const key = 'ib:custom-return:v1';
const lifetime = 15 * 60 * 1000;
export function isCustomReturnPath(path: unknown): boolean {
  return typeof path === 'string' && /^\/custom\/custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(path);
}
export function rememberCustomReturn(path: string) {
  try {
    sessionStorage.removeItem(key);
    if (isCustomReturnPath(path)) sessionStorage.setItem(key, JSON.stringify({path, at:Date.now()}));
  } catch { /* Storage is optional for sign-in. */ }
}
export function takeCustomReturn() {
  try {
    const raw = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    if (!raw || raw.length > 160) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('path' in value) || !('at' in value)
      || typeof value.path !== 'string' || !isCustomReturnPath(value.path) || typeof value.at !== 'number' || !Number.isSafeInteger(value.at)) return null;
    const age = Date.now() - value.at;
    if (age < 0 || age >= lifetime) return null;
    return {path:value.path, expires:value.at + lifetime};
  } catch { return null; }
}
