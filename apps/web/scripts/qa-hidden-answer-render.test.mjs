import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { checkRenderedHome, checkPayload } from './qa-hidden-answer-render.mjs';

const run = (change = {}, targetFlight = true) => checkRenderedHome((req, res) => {
  const flight = req.headers.rsc === '1';
  const override = flight === targetFlight ? change : {};
  res.writeHead(override.status ?? 200, {
    'Content-Type': override.type ?? (flight ? 'text/x-component' : 'text/html'),
  });
  res.end(override.body ?? 'initialProgressionToken initialHintBundle');
});

describe('request-rendered hidden answer check', () => {
  it('requires both representations', async () => {
    await run();
    for (const flight of [false, true]) {
      const wrongType = flight ? 'text/html' : 'text/x-component';
      for (const failure of [{ status: 500 }, { type: wrongType }, { body: 'error' },
        { body: 'initialProgressionToken initialHintBundle correctPlayerId' }]) {
        await expect(run(failure, flight)).rejects.toThrow();
      }
    }
  });
  it('rejects every private marker without printing the payload', () => {
    for (const marker of ['ibp_0123456789abcdef0123', 'chadwick:12345678', 'correctPlayerId',
      'revealShard', 'careerStats', 'dailyEligibilityTier']) {
      expect(() => checkPayload('home', marker)).toThrow('Private data in home');
    }
  });
});

it('fails the build even when Next handles uncaught exceptions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'daily-render-'));
  try {
    for (const name of ['qa-hidden-answer-build.mjs', 'qa-hidden-answer-render.mjs']) {
      copyFileSync(new URL('./' + name, import.meta.url), join(dir, name));
    }
    mkdirSync(join(dir, '.next/static/chunks'), { recursive: true });
    writeFileSync(join(dir, '.next/static/chunks/client.js'), '');
    mkdirSync(join(dir, 'node_modules/next'), { recursive: true });
    writeFileSync(join(dir, 'node_modules/next/index.js'), `
      process.on('uncaughtException', () => {});
      module.exports = () => ({
        prepare() {}, close() {},
        getRequestHandler: () => (req, res) => {
          res.setHeader('Content-Type', req.headers.rsc ? 'text/x-component' : 'text/html');
          res.end('initialProgressionToken initialHintBundle' +
            (req.headers.rsc && process.env.LEAK === 'yes' ? ' correctPlayerId' : ''));
        },
      });
    `);
    for (const [leak, status] of [['no', 0], ['yes', 1]]) {
      const result = spawnSync(process.execPath, ['qa-hidden-answer-build.mjs'], {
        cwd: dir, timeout: 4000,
        env: { ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED: 'true', LEAK: leak },
      });
      expect(result.status).toBe(status);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('scans both empty home and real recovery replay in HTML and Flight', async () => {
  const probe = (home = '', replay = 'initialProgressionToken initialHintBundle', date = '2027-01-02') =>
    checkRenderedHome((req,res) => {
      const flight = req.headers.rsc === '1';
      res.writeHead(200,{'Content-Type':flight?'text/x-component':'text/html'});
      const path = '/archive/original/' + date + '/daily-' + date + '-editorial-abcdef01';
      res.end(req.url === '/' ? (flight ? '"data-missing-primary":"2027-01-05"' : 'data-missing-primary="2027-01-05"')
        + ' Browse earlier lineups ' + (flight ? '"href":"' + path + '"' : 'href="' + path + '"') + home
        : req.url + ' ' + replay);
    }, new Date('2027-01-06T07:59:00Z'));
  await probe();
  await expect(probe('', undefined, '2027-01-05')).rejects.toThrow();
  await expect(probe('initialHintBundle')).rejects.toThrow();
  await expect(probe('correctPlayerId')).rejects.toThrow();
  await expect(probe('', 'initialProgressionToken')).rejects.toThrow();
  await expect(probe('', 'initialProgressionToken initialHintBundle revealShard')).rejects.toThrow();
});
