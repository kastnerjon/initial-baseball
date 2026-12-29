import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

// Check the built application on loopback, including both rankings for "bo".
export async function verifyShortSearch(page, base) {
  const directory = '/player-suggestions/';
  const live = '/api/players/search';
  const paths = await readdir(new URL('../public/player-suggestions/', import.meta.url));
  assert.equal(paths.length, 1378);
  assert.ok(paths.every(p => /^v1-(guess-[a-z]{1,2}|lineup-[a-z]{2})\.json$/.test(p)));
  const manifest = JSON.parse(await readFile(new URL('../.next/prerender-manifest.json', import.meta.url), 'utf8'));
  assert.ok(!Object.keys(manifest.routes).some(p => p.startsWith(directory) || p.startsWith(live + '/')));

  const read = async (path, status = 200) => {
    const response = await fetch(base + path, { redirect: 'error', signal: AbortSignal.timeout(8000) });
    assert.equal(response.status, status);
    if (status !== 200) return;
    assert.equal(response.headers.has('set-cookie'), false);
    return response.json();
  };
  for (const [key, query] of [['guess-b', '?q=B'], ['guess-bo', '?q=Bo'], ['lineup-bo', '?context=lineup&q=Bo']]) {
    assert.deepEqual(await read(directory + 'v1-' + key + '.json'), await read(live + query));
  }
  await read(directory + 'v1-lineup-b.json', 404);
  const field = page.getByLabel('Guess the player', { exact: true });
  const seen = [];
  const observe = req => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith(directory) || path.startsWith(live)) seen.push(path);
  };
  page.on('request', observe);
  try {
    await field.fill('Bo');
    await page.getByRole('list', { name: 'Matching players' }).waitFor();
    assert.deepEqual(seen, [directory + 'v1-guess-bo.json']);
    await field.fill('');
  } finally {
    page.off('request', observe);
  }
}
