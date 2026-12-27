import { createServer } from 'node:http';
import { once } from 'node:events';

export function checkPayload(label, content) {
  for (const pattern of [/ibp_[0-9a-f]{20}/, /chadwick:[0-9a-f]{8}/,
    /correctPlayerId|revealShard|careerStats|dailyEligibilityTier/]) {
    if (pattern.test(content)) throw new Error('Private data in ' + label);
  }
}

export async function checkRenderedHome(handler) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    async function read(path, flight) {
      const response = await fetch(url + path, {
        headers: flight ? { RSC: '1' } : {}, redirect: 'error', signal: AbortSignal.timeout(30000),
      });
      const type = response.headers.get('content-type')?.split(';')[0];
      if (response.status !== 200 || type !== (flight ? 'text/x-component' : 'text/html')) {
        throw new Error('Missing rendered home response, status ' + response.status);
      }
      const body = await response.text();
      checkPayload(type, body);
      return body;
    }
    for (const flight of [false, true]) {
      let body = await read('', flight);
      // A confirmed empty Dec 27 must still pass both home scans AND an actual
      // fully signed gameplay render. No synthetic bootstrap or skipped checks.
      const marker = flight ? '"data-missing-primary":"2026-12-27"' : 'data-missing-primary="2026-12-27"';
      if (body.includes(marker) && body.includes('Browse earlier lineups')
          && !body.includes('initialProgressionToken') && !body.includes('initialHintBundle')) {
        const id = 'daily-2026-12-26-editorial-35173ae0';
        body = await read('archive/original/2026-12-26/' + id, flight);
        if (!body.includes(id)) throw new Error('Unexpected recovery replay');
      }
      if (!body.includes('initialProgressionToken') || !body.includes('initialHintBundle')) {
        throw new Error('Missing Daily bootstrap in rendered home');
      }
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
