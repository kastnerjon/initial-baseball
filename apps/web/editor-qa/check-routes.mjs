import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('./.next/server/app-paths-manifest.json', import.meta.url), 'utf8'));
const expected = [
  '/.well-known/oauth-protected-resource/route',
  '/account/route',
  '/admin/daily/editions/batch/route',
  '/api/official-daily/mcp/route',
  '/api/official-daily/oauth/decision/route',
  '/oauth/consent/route',
];
// Next may emit its own error page for an otherwise route-only application.
assert.deepEqual(Object.keys(manifest).filter(path => path !== '/_not-found/page').sort(), expected);
const pages = JSON.parse(readFileSync(new URL('./.next/server/pages-manifest.json', import.meta.url), 'utf8'));
assert.deepEqual(Object.keys(pages).filter(path => !['/_app', '/_document', '/_error', '/404', '/500'].includes(path)), []);
const batchTrace = JSON.parse(readFileSync(new URL(
  './.next/server/app/admin/daily/editions/batch/route.js.nft.json', import.meta.url,
), 'utf8'));
for (const file of ['player-index.json', 'reveal-shard-manifest.json']) {
  assert.ok(batchTrace.files.some(path => path.endsWith('/canonical-runtime-payload/' + file)),
    'Batch deployment must include ' + file);
}
console.log('Editor QA build contains only the six approved editor routes and includes batch runtime data.');
