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
    for (const flight of [false, true]) {
      const response = await fetch(url, {
        headers: flight ? { RSC: '1' } : {}, redirect: 'error', signal: AbortSignal.timeout(30000),
      });
      const type = response.headers.get('content-type')?.split(';')[0];
      if (response.status !== 200 || type !== (flight ? 'text/x-component' : 'text/html')) {
        throw new Error('Missing rendered home response, status ' + response.status);
      }
      const body = await response.text();
      if (!body.includes('initialProgressionToken') || !body.includes('initialHintBundle')) {
        throw new Error('Missing Daily bootstrap in rendered home');
      }
      checkPayload(type, body);
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
