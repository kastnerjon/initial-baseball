import { checkPayload, checkRenderedHome } from './qa-hidden-answer-render.mjs';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const buildDirectory = resolve(process.cwd(), '.next');
const initialPayloadPaths = [
  resolve(buildDirectory, 'server/app/index.html'),
  resolve(buildDirectory, 'server/app/index.rsc'),
].filter(existsSync);
const clientChunkPaths = walkFiles(resolve(buildDirectory, 'static/chunks'))
  .filter((path) => path.endsWith('.js'));
const canonicalIdPattern = /ibp_[0-9a-f]{20}/;
const legacyIdPattern = /chadwick:[0-9a-f]{8}/;
const legacyPerClickHintRoutePattern = /["']\/api\/daily\/hint["']/;

const dynamic = process.env.ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED === 'true';
if (!clientChunkPaths.length) throw new Error('Missing client chunks');
if (!dynamic && initialPayloadPaths.length === 0) {
  throw new Error('Could not find the built initial page payload for hidden-answer QA.');
}

for (const path of initialPayloadPaths) {
  checkPayload(path, readFileSync(path, 'utf8'));
}

for (const path of clientChunkPaths) {
  const content = readFileSync(path, 'utf8');
  assertAbsent(path, content, canonicalIdPattern, 'embedded canonical player ID');
  assertAbsent(path, content, legacyIdPattern, 'embedded legacy player ID');
  assertAbsent(path, content, legacyPerClickHintRoutePattern, 'active per-click hint request');
}

if (dynamic) {
  const deadline = setTimeout(() => {
    console.error('Timed out checking rendered Daily home');
    process.exit(1);
  }, 90000);
  try {
    const { default: next } = await import('next');
    const app = next({ dev: false, dir: process.cwd(), hostname: '127.0.0.1' });
    try {
      await app.prepare();
      await checkRenderedHome(app.getRequestHandler());
    } finally {
      await app.close();
    }
  } catch {
    // Next installs an uncaughtException listener that can turn a rejected
    // top-level await into exit 0. Never let a failed probe pass postbuild.
    console.error('Rendered Daily hidden-answer verification failed.');
    process.exit(1);
  } finally {
    clearTimeout(deadline);
  }
}

const clientBytes = clientChunkPaths.reduce((total, path) => total + statSync(path).size, 0);
console.log(
  `Hidden-answer build QA passed for ${initialPayloadPaths.length + (dynamic ? 2 : 0)} initial payloads and ${clientChunkPaths.length} client chunks (${clientBytes} bytes).`,
);

function assertAbsent(path, content, pattern, label) {
  if (pattern.test(content)) {
    throw new Error(`Hidden-answer build QA found ${label} in ${path}.`);
  }
}

function walkFiles(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? walkFiles(path) : [path];
  });
}
