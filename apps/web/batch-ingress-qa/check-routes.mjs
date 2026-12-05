import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(new URL('./.next/' + path, import.meta.url), 'utf8'));
const manifest = read('server/app-paths-manifest.json');
assert.deepEqual(
  Object.keys(manifest).filter(path => path !== '/_not-found/page').sort(),
  ['/admin/daily/editions/batch/route'],
);
const pages = read('server/pages-manifest.json');
assert.deepEqual(
  Object.keys(pages).filter(path => !['/_app', '/_document', '/_error', '/404', '/500'].includes(path)),
  [],
);
const trace = read('server/app/admin/daily/editions/batch/route.js.nft.json');
for (const file of ['player-index.json', 'reveal-shard-manifest.json']) {
  assert.ok(trace.files.some(path => path.endsWith('/canonical-runtime-payload/' + file)),
    'Batch deployment must include ' + file);
}
const routes = read('routes-manifest.json');
const rewrites = routes.rewrites;
if (Array.isArray(rewrites)) assert.equal(rewrites.length, 0);
else {
  assert.equal(rewrites.beforeFiles.length, 0);
  assert.equal(rewrites.afterFiles.length, 0);
  assert.equal(rewrites.fallback.length, 0);
}
console.log('Batch ingress contains one application route, no rewrites and the required runtime data.');
