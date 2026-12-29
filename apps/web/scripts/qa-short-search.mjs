import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Check the built application, including the two different rankings for "bo".
// No production traffic, gameplay selections, cookies or search history.
export async function verifyShortSearch(page, base) {
  const directory = '/api/players/search';
  const manifest = JSON.parse(await readFile(new URL('../.next/prerender-manifest.json', import.meta.url), 'utf8'));
  const paths = Object.keys(manifest.routes).filter(p => p.startsWith(directory + '/'));
  assert.equal(paths.length, 1378);
  assert.ok(paths.every(p => /^\/api\/players\/search\/v1-(guess-[a-z]{1,2}|lineup-[a-z]{2})$/.test(p)
    && manifest.routes[p].initialRevalidateSeconds === false));
  assert.equal(manifest.dynamicRoutes[directory + '/[key]'].fallback, false);

  const read = async suffix => {
    const response = await fetch(base + directory + suffix, { redirect: 'error', signal: AbortSignal.timeout(8000) });
    assert.equal(response.status, 200);
    assert.equal(response.headers.has('set-cookie'), false);
    return response.json();
  };
  for (const [key, query] of [['guess-b', '?q=B'], ['guess-bo', '?q=Bo'], ['lineup-bo', '?context=lineup&q=Bo']]) {
    assert.deepEqual(await read('/v1-' + key), await read(query));
  }
  const field = page.getByLabel('Guess the player', { exact: true });
  const seen = [];
  const observe = req => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith(directory)) seen.push(path);
  };
  page.on('request', observe);
  try {
    await field.fill('Bo');
    await page.getByRole('list', { name: 'Matching players' }).waitFor();
    assert.deepEqual(seen, [directory + '/v1-guess-bo']);
    await field.fill('');
  } finally {
    page.off('request', observe);
  }
}
