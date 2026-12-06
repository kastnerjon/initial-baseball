import { describe, it, expect } from 'vitest';
import { checkRenderedHome, checkPayload } from './qa-hidden-answer-render.mjs';

const run = (change = {}) => checkRenderedHome((req, res) => {
  const flight = req.headers.rsc === '1';
  const override = flight ? change : {};
  res.writeHead(override.status ?? 200, {
    'Content-Type': override.type ?? (flight ? 'text/x-component' : 'text/html'),
  });
  res.end(override.body ?? 'initialProgressionToken initialHintBundle');
});

describe('request-rendered hidden answer check', () => {
  it('requires both representations', async () => {
    await run();
    for (const failure of [{ status: 500 }, { type: 'text/html' }, { body: 'error' },
      { body: 'initialProgressionToken initialHintBundle correctPlayerId' }]) {
      await expect(run(failure)).rejects.toThrow();
    }
  });
  it('rejects every private marker without printing the payload', () => {
    for (const marker of ['ibp_0123456789abcdef0123', 'chadwick:12345678', 'correctPlayerId',
      'revealShard', 'careerStats', 'dailyEligibilityTier']) {
      expect(() => checkPayload('home', marker)).toThrow('Private data in home');
    }
  });
});
