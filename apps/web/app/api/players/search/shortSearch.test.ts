import { expect, it, vi } from 'vitest';
import { GET as live } from './route';
import { generateStaticParams, GET } from './[key]/route';

vi.mock('../../../serverCanonicalData', () => ({
  getCanonicalSearchCandidates: () => [
    { id: '1', displayName: 'Bob Adams', aliases: [] },
    { id: '2', displayName: 'Player Two', aliases: ['Bo'] },
    { id: '3', displayName: 'Bob Adams', aliases: [], firstYear: 1982 },
  ],
}));

function get(key: string) {
  // The static handler cannot honor selectors or identity outside its path.
  return GET(new Request('https://example.test/api/players/search/' + key + '?context=lineup&q=bad', {
    headers: { cookie: 'example=unrelated' },
  }), { params: Promise.resolve({ key }) });
}

it('prepares exactly the allowed search paths with the same public JSON as live search', async () => {
  const params = generateStaticParams();
  expect(params).toHaveLength(26 + 2 * 26 * 26);
  expect(new Set(params.map(row => row.key)).size).toBe(params.length);
  for (const { key } of params) {
    const [, mode, text] = key.split('-');
    expect(key).toMatch(/^v1-(guess-[a-z]{1,2}|lineup-[a-z]{2})$/);
    const path = 'https://example.test/api/players/search?' + (mode === 'lineup' ? 'context=lineup&' : '');
    const response = await get(key);
    expect(response.status).toBe(200);
    expect(response.headers.has('set-cookie')).toBe(false);
    expect(await response.text()).toBe(await live(new Request(path + 'q=' + text!.toUpperCase())).text());
  }
  expect((await (await get('v1-guess-bo')).json()).results[0].playerId).toBe('1');
  expect((await (await get('v1-lineup-bo')).json()).results[0].playerId).toBe('2');
});

it.each(['', 'v1-lineup-b', 'v1-guess-b o', 'v1-guess-b.o', 'v1-guess-B', 'v1-guess-bob',
  'v1-guess-é', 'v1-guess-1', 'v2-guess-bo', 'v1-guess-bo.json'])('rejects unsupported key %j', async key => {
  expect((await get(key)).status).toBe(404);
});
