import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createFileSystemCanonicalRuntimeAccessor } from '@initial-baseball/baseball-data/runtime';
import { prepareCanonicalPlayerSearch } from '@initial-baseball/engine';
import { buildCanonicalSearchCandidates } from '../app/canonicalSearchCandidates.ts';

// Plain files keep these paths out of Next's per-instance prerender manifest.
// Generate only the fixed alphabet, never user text, hints or puzzle bindings.
const runtime = createFileSystemCanonicalRuntimeAccessor(fileURLToPath(
  new URL('../../../packages/baseball-data/reports/canonical-runtime-payload/', import.meta.url)));
const search = prepareCanonicalPlayerSearch(buildCanonicalSearchCandidates(runtime));
const directory = new URL('../public/player-suggestions/', import.meta.url);
mkdirSync(directory, { recursive: true });

const fields = new Set(['playerId', 'acceptedPlayerIds', 'displayName', 'fullName', 'metadata', 'requiresYearDisambiguation']);
const metadata = new Set(['playerType', 'primaryPosition', 'firstYear', 'lastYear', 'teamsDisplay']);
function emit(query, mode) {
  const results = search(query, { preferExactNames: mode === 'lineup' });
  assert.ok(results.length <= 10);
  for (const row of results) {
    assert.ok(Object.keys(row).every(key => fields.has(key)));
    assert.ok(Object.keys(row.metadata ?? {}).every(key => metadata.has(key)));
  }
  writeFileSync(new URL('v1-' + mode + '-' + query + '.json', directory), JSON.stringify({ results }));
}

const alphabet = 'abcdefghijklmnopqrstuvwxyz';
for (const a of alphabet) {
  emit(a, 'guess');
  for (const b of alphabet) {
    emit(a + b, 'guess');
    emit(a + b, 'lineup');
  }
}
assert.equal(readdirSync(directory).length, 1378, 'Unexpected file in generated suggestions');
