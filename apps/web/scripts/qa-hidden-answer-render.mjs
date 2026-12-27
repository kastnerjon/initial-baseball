import { createServer } from 'node:http';
import { once } from 'node:events';

export function checkPayload(label, content) {
  for (const pattern of [/ibp_[0-9a-f]{20}/, /chadwick:[0-9a-f]{8}/,
    /correctPlayerId|revealShard|careerStats|dailyEligibilityTier/]) {
    if (pattern.test(content)) throw new Error('Private data in ' + label);
  }
}

export async function checkRenderedHome(handler, now = new Date()) {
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
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles',
      year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    let expectedPath;
    for (const flight of [false, true]) {
      let body = await read('', flight);
      // A gap must still exercise signed gameplay in both representations.
      let path = '';
      if (body.includes('data-missing-primary')) {
        const marker = flight ? '"data-missing-primary":"' + day + '"' : 'data-missing-primary="' + day + '"';
        const link = (flight ? /"href":"(\/archive\/original\/(\d{4}-\d{2}-\d{2})\/(daily-\2-editorial-[a-f0-9]{8}))"/
          : /href="(\/archive\/original\/(\d{4}-\d{2}-\d{2})\/(daily-\2-editorial-[a-f0-9]{8}))"/).exec(body);
        if (!body.includes(marker) || !body.includes('Browse earlier lineups') || !link || link[2] >= day
          || body.includes('initialProgressionToken') || body.includes('initialHintBundle')) {
          throw new Error('Invalid missing Daily response');
        }
        path = link[1];
        body = await read(path.slice(1), flight);
        if (!body.includes(link[3])) throw new Error('Unexpected recovery replay');
      }
      if (flight && path !== expectedPath) throw new Error('Inconsistent Daily responses');
      expectedPath = path;
      if (!body.includes('initialProgressionToken') || !body.includes('initialHintBundle')) {
        throw new Error('Missing Daily bootstrap in rendered home');
      }
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
