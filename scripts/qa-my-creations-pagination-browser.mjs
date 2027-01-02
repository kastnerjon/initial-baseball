#!/usr/bin/env node
/** Mounted production component with synthetic loopback HTTP only; no Auth or DB proof. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const playwrightPath = process.env.IB_DEFAULT_OFF_SMOKE_PLAYWRIGHT_MODULE;
assert.ok(playwrightPath && isAbsolute(playwrightPath)
  && playwrightPath.endsWith('/playwright/index.mjs'),
'IB_DEFAULT_OFF_SMOKE_PLAYWRIGHT_MODULE must be an absolute QA-only Playwright module');
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const webRoot = fileURLToPath(new URL('../apps/web/', import.meta.url));
const webRequire = createRequire(new URL('../apps/web/package.json', import.meta.url));
// Reuse the existing Vitest -> Vite -> esbuild toolchain, without a runtime dependency.
const vitestRequire = createRequire(webRequire.resolve('vitest/package.json'));
const viteRequire = createRequire(vitestRequire.resolve('vite'));
const { build } = viteRequire('esbuild');
const bundle = await build({
  stdin: {
    contents: `import React from 'react';
      import { createRoot } from 'react-dom/client';
      import App from './app/account/creations/MyCreationsClient';
      import Account from './app/account/AccountClient';
      import { CreatorReport } from './app/components/CreatorReport';
      createRoot(document.getElementById('root')).render(location.pathname === '/account' ? <Account emailOtpEnabled={location.hash === '#email-otp'} oauthProviders={location.hash === '#social' ? ['google', 'azure', 'custom:yahoo'] : ['google']} /> : location.pathname.startsWith('/account/creations/') ? <CreatorReport puzzleId={location.pathname.split('/').pop()} /> : <App />);`,
    resolveDir: webRoot, loader: 'tsx',
  },
  bundle: true, write: false, platform: 'browser', format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"' },
});
assert.equal(bundle.outputFiles.length, 1, 'Expected one in-memory component bundle');
const styles = ['styles.css', 'daily-score-distributions.css', 'account/creator-account.css', 'player-surfaces.css'].map(path =>
  readFileSync(new URL('../apps/web/app/' + path, import.meta.url), 'utf8')).join('\n');
const server = createServer((request, response) => {
  response.setHeader('cache-control', 'no-store');
  if (request.method === 'GET' && request.url === '/app.js') {
    response.setHeader('content-type', 'application/javascript');
    response.end(bundle.outputFiles[0].text);
  } else if (request.method === 'GET' && request.url === '/app.css') {
    response.setHeader('content-type', 'text/css');
    response.end(styles);
  } else if (request.method === 'GET' && ['/', '/account', '/account/creations/' + puzzleId(0)].includes(request.url)) {
    response.setHeader('content-type', 'text/html');
    response.end('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/app.css"></head>'
      + '<body><div id="root"></div><script src="/app.js"></script></body></html>');
  } else {
    response.writeHead(404).end();
  }
});
server.requestTimeout = 10_000;
server.headersTimeout = 10_000;

const puzzleId = index => 'custom-lineup-v2-123e4567-e89b-42d3-a456-'
  + index.toString(16).padStart(12, '0');
const creation = index => ({
  puzzleId: puzzleId(index), title: 'Synthetic lineup ' + index,
  issuedAt: '2026-11-10T12:00:00Z', listed: index % 2 === 0, plays: 2, average: 2,
});

async function assertLayout(page) {
  const layout = await page.locator('main').evaluate(main => ({
    fits: document.documentElement.scrollWidth <= innerWidth,
    targets: [...main.querySelectorAll('button, input:not([type=hidden]), a, summary, select')]
      .filter(node => node.getClientRects().length > 0).every(node => node.getBoundingClientRect().height >= 44),
  }));
  assert.deepEqual(layout, { fits: true, targets: true });
}

let browser;
try {
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Loopback fixture startup timed out')), 5_000);
    server.once('error', error => { clearTimeout(timeout); reject(error); });
    server.listen(0, '127.0.0.1', () => { clearTimeout(timeout); resolve(); });
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object', 'Fixture must bind loopback');
  const base = 'http://127.0.0.1:' + address.port;
  browser = await chromium.launch({ headless: true, timeout: 20_000 });
  let scenarios = 0;
  for (const width of [390, 1280]) {
    for (const switched of [false, true]) {
      for (const empty of [false, true]) {
        const context = await browser.newContext({
          viewport: { width, height: 900 }, serviceWorkers: 'block',
        });
        context.setDefaultTimeout(10_000);
        context.setDefaultNavigationTimeout(15_000);
        try {
          let reports = 0;
          let firstRequests = 0;
          let olderRequests = 0;
          await context.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin !== base) return route.abort();
            if (url.pathname === '/api/account/creator-report') {
              reports++;
              assert.equal(route.request().headers()['x-creator-context'], 'page');
              assert.equal(route.request().headers()['x-creator-lineup'], puzzleId(0));
              return route.fulfill({ json: {
                title: creation(0).title, issuedAt: creation(0).issuedAt, username: null, average: 2, listed: true,
                total: 2, players: [{ name: 'Fixture Batter', average: 2, chart: {total:2,bars:[{points:4,count:1,selected:false},{points:0,count:1,selected:false}]} }],
                leaders: [{ rank: 1, name: 'Ace', points: 4 }, { rank: 2, name: null, points: 0 }],
              } });
            }
            if (url.pathname !== '/api/account/creations') return route.continue();
            assert.equal(route.request().method(), 'GET', 'Pagination must remain read-only');
            const older = url.searchParams.has('cursor');
            if (older) {
              assert.equal(url.search, '?cursor=synthetic-cursor', 'Retain exact cursor');
              olderRequests++;
            } else firstRequests++;
            return route.fulfill({ json: {
              accountScope: (older && switched ? 'b' : 'a').repeat(64),
              creations: older ? (empty ? [] : [creation(40)])
                : Array.from({ length: 40 }, (_, index) => creation(index)),
              nextCursor: older ? null : 'synthetic-cursor',
            } });
          });
          const page = await context.newPage();
          const pageErrors = [];
          page.on('pageerror', () => pageErrors.push('uncaught component error'));
          assert.equal((await page.goto(base, { waitUntil: 'domcontentloaded' }))?.status(), 200);
          await page.getByRole('button', { name: 'Show older lineups', exact: true }).waitFor();
          assert.equal(await page.locator('li').count(), 40, 'First page must show 40 rows');
          assert.match(await page.locator('li').first().innerText(), /Public/);
          assert.match(await page.locator('li').nth(1).innerText(), /Link only/);
          await assertLayout(page);
          assert.equal(reports, 0);

          await page.getByRole('button', { name: 'Show older lineups', exact: true }).click();
          if (switched) {
            await page.getByRole('link', { name: 'Reload your creations', exact: true }).waitFor();
            assert.equal(await page.locator('li').count(), 0, 'Account switch must clear all rows');
            assert.equal(await page.getByRole('link', { name: 'Reload your creations' })
              .getAttribute('href'), '/account/creations');
          } else {
            await page.waitForFunction(count => document.querySelectorAll('li').length === count,
              empty ? 40 : 41);
            const olderRow = page.locator('li').filter({ hasText: 'Synthetic lineup 40' });
            assert.equal(await olderRow.count(), empty ? 0 : 1);
            if (!empty) assert.equal(await olderRow.getByRole('link')
              .getAttribute('href'), '/account/creations/' + puzzleId(40));
            assert.equal(await page.getByRole('link', { name: 'Reload your creations' }).count(), 0);
          }
          await page.getByRole('button', { name: /Show older lineups|Loading older lineups/ })
            .waitFor({ state: 'detached' });
          assert.equal(firstRequests, 1, 'One initial read per fresh browser context');
          assert.equal(olderRequests, 1, 'One later-page read per click');
          if (!switched && !empty) {
            const href = await page.locator('li').first().getByRole('link').getAttribute('href');
            assert.equal(href, '/account/creations/' + puzzleId(0));
            const report = await context.newPage();
            report.on('pageerror', () => pageErrors.push('uncaught report error'));
            assert.equal((await report.goto(base + href))?.status(), 200);
            await report.getByRole('heading', { name: creation(0).title, exact: true }).waitFor();
            assert.match(await report.locator('main').innerText(), /Public/);
            assert.equal(await report.getByRole('table', {name:'Lineup'}).count(), 0);
            const lineup = report.locator('summary').filter({ hasText: 'Lineup' });
            for (const narrow of [320, 375, 430, width]) {
              await page.setViewportSize({width:narrow, height:900});
              await report.setViewportSize({width:narrow, height:900});
              await assertLayout(page);
              await assertLayout(report);
            }
            await lineup.press('Enter');
            await report.getByText('Fixture Batter').waitFor();
            await report.getByText('Anonymous').waitFor();
            await report.getByRole('heading', { name: 'Lineup', exact: true }).waitFor();
            await report.getByRole('table', {name:'Lineup'}).getByText('2.0/4', { exact: true }).waitFor();
            await assertLayout(report);
            const slot = report.getByRole('button', { name: /Fixture Batter, score distribution/ });
            await report.getByText('2.0/4', {exact:true}).last().click();
            await report.getByRole('region', {name:/Fixture Batter/}).waitFor();
            await assertLayout(report);
            await slot.press('Enter');
            await report.getByRole('region', {name:/Fixture Batter/}).waitFor({state:'detached'});
            assert.equal(reports, 1);
            await report.getByRole('button', { name: 'Share', exact: true }).click();
            assert.equal(await report.getByRole('link', { name: 'Open friend link' })
              .getAttribute('href'), '/custom/' + puzzleId(0));
          }
          assert.deepEqual(pageErrors, [], 'Component must not throw');
          scenarios++;
        } finally { await context.close(); }
      }
    }
  }
  assert.equal(scenarios, 8);
  for (const width of [320, 390, 1280]) {
    for (const state of ['guest', 'social', 'email-otp', 'signed-in']) {
      const signedIn = state === 'signed-in';
      const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
      try {
        await context.route('**/*', route => {
          const url = new URL(route.request().url());
          if (url.origin !== base) return route.abort();
          if (url.pathname === '/api/account/session') return route.fulfill({ json: { accountId: signedIn ? 'synthetic' : null, ...(url.searchParams.get('view')==='identity'?{email:signedIn?'synthetic@example.test':null}:{}) } });
          return route.continue();
        });
        const page = await context.newPage();
        await page.goto(base + (state === 'email-otp' ? '/account#email-otp' : state === 'social' ? '/account#social' : '/account'));
        if (signedIn) {
          await page.getByRole('link', { name: /My Creations/ }).waitFor();
          await page.getByText('synthetic@example.test',{exact:true}).waitFor();
          assert.equal(await page.getByRole('link', { name: 'My Creations' }).getAttribute('href'), '/account/creations');
          assert.equal(await page.getByRole('link', { name: 'My Games (this device)' }).getAttribute('href'), '/results');
          assert.equal(await page.locator('form').getAttribute('action'), '/api/account/auth/signout');
        } else {
          await page.getByRole('button', { name: 'Continue with Google' }).waitFor();
          assert.equal(await page.getByRole('link', { name: 'My Games (this device)' }).getAttribute('href'), '/results');
          assert.equal(await page.getByRole('button', { name: 'Continue with Google' }).getAttribute('value'), 'google');
          for (const [name, value] of [['Continue with Microsoft', 'azure'], ['Continue with Yahoo', 'custom:yahoo']]) {
            const button = page.getByRole('button', { name, exact: true });
            assert.equal(await button.count(), state === 'social' ? 1 : 0);
            if (state === 'social') {
              assert.equal(await button.getAttribute('value'), value);
              assert.equal(await button.getAttribute('name'), 'provider');
            }
          }
          if (state === 'email-otp') {
            assert.equal(await page.locator('form[action="/api/account/auth/start"]').count(), 2);
            assert.equal(await page.locator('form[action="/api/account/auth/verify"] input[name=token]').getAttribute('pattern'), '[0-9]{6}');
            assert.equal(await page.locator('form[method=post]').count(), 3);
          } else {
            assert.equal(await page.locator('form[method=post]').count(), 1);
            assert.equal(await page.locator('form[action="/api/account/auth/start"]').count(), 1);
            assert.equal(await page.locator('input[name="email"], input[name="token"]').count(), 0);
          }
        }
        await assertLayout(page);
      } finally { await context.close(); }
    }
  }
  console.log('PASS Account: default Google, opted-in social providers, opt-in email, and signed-in presentation at 320px/390px/1280px.');
  console.log('PASS My Creations: 8 mounted Chromium pagination/account-switch scenarios at 390px/1280px.');
  console.log('Synthetic loopback HTTP only; hosted Auth, Supabase and physical-device acceptance are NOT established.');
} finally {
  try { await browser?.close(); }
  finally {
    server.closeAllConnections();
    if (server.listening) await new Promise((resolve, reject) =>
      server.close(error => error ? reject(error) : resolve()));
  }
}
