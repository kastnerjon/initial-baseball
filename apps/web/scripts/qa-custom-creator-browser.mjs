#!/usr/bin/env node
/** Staged creator UI acceptance. Browser mocks all issuance and search; never uses a database. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const modulePath = process.env.CUSTOM_CREATOR_BROWSER_QA_PLAYWRIGHT_MODULE;
assert.ok(modulePath && isAbsolute(modulePath) && modulePath.endsWith('/playwright/index.mjs'),
  'Set CUSTOM_CREATOR_BROWSER_QA_PLAYWRIGHT_MODULE to a QA-only absolute playwright/index.mjs path');
const { chromium } = await import(pathToFileURL(modulePath).href);
const root = fileURLToPath(new URL('../../../', import.meta.url));
const ownerCode = 'a'.repeat(43);
const puzzleId = 'custom-lineup-v2-00000000-0000-4000-8000-000000000001';
const widths = [320, 375, 390, 430, 768, 1280];
const candidates = [
  ['Derek Jeter', 1995, 2014, 'NYY'],
  ['Albert Pujols', 2001, 2022, 'STL, LAA, LAD'],
  ['Ken Griffey Jr.', 1989, 2010, 'SEA, CIN, CHW'],
  ['Ichiro Suzuki', 2001, 2019, 'SEA, NYY, MIA'],
  ['David Ortiz', 1997, 2016, 'MIN, BOS'],
  ['Chase Utley', 2003, 2018, 'PHI, LAD'],
  ['Mike Trout', 2011, 2026, 'LAA'],
  ['Bobby Abreu', 1996, 2014, 'HOU, PHI, NYY, LAA, LAD, NYM'],
  ['Alex Rodriguez', 1994, 2016, 'SEA, TEX, NYY'],
  ['Alex Gordon', 2007, 2020, 'KCR'],
].map(([displayName, firstYear, lastYear, teamsDisplay], i) => ({
  playerId: 'ibp_' + (i + 1).toString(16).padStart(20, '0'),
  displayName, metadata: { firstYear, lastYear, teamsDisplay },
}));

async function reservePort() {
  const server = createServer();
  await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
  const port = server.address().port;
  await new Promise(ok => server.close(ok));
  return port;
}

function stop(child) {
  if (!child?.pid || child.exitCode !== null) return;
  try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); }
}

async function serveLocally(port) {
  const child = spawn('pnpm', [
    '--filter', '@initial-baseball/web', 'exec', 'next', 'dev',
    '--hostname', '127.0.0.1', '--port', String(port),
  ], {
    cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    // Minimal allowlist: do not inherit parent production tokens, database URLs,
    // signing keys, or provider identity just because QA runs in a configured shell.
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      LANG: process.env.LANG,
      TMPDIR: process.env.TMPDIR,
      NEXT_TELEMETRY_DISABLED: '1',
      CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED: 'true',
      CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED: 'true',
      VERCEL: '', VERCEL_ENV: '',
    },
  });
  let log = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', chunk => { log = (log + chunk.toString()).slice(-3000); });
  }
  const url = 'http://127.0.0.1:' + port;
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline && child.exitCode === null) {
    try {
      const response = await fetch(url + '/create', { signal: AbortSignal.timeout(4000) });
      if (response.status === 200) return { child, url };
    } catch { /* Next is still compiling. */ }
    await delay(400);
  }
  stop(child);
  throw Error('Local Next.js did not start: ' + log);
}

function respond(route, data) {
  return route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(data), headers: { 'cache-control': 'private, no-store' },
  });
}

async function choose(page, player) {
  await page.getByRole('searchbox', { name: 'Find a player' }).fill(player.displayName);
  const item = page.locator('.custom-lineup-slot-search li button')
    .filter({ hasText: player.displayName }).first();
  await item.waitFor();
  const details = await item.innerText();
  assert.ok(details.includes(player.metadata.firstYear + '–' + player.metadata.lastYear));
  assert.ok(details.includes(player.metadata.teamsDisplay));
  await item.click();
}

async function run() {
  let server;
  let browser;
  let issued = 0;
  let attempted = 0;
  let rateLimitedOnce = false;
  let unavailableOnce = false;
  let immutableConflictOnce = false;
  let malformedSuccessOnce = false;
  let disconnectedOnce = false;
  let signInOnce = false;
  const browserErrors = [];
  try {
    server = await serveLocally(await reservePort());
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'],
      ...(process.env.CUSTOM_CREATOR_BROWSER_QA_CHROMIUM_EXE
        ? { executablePath: process.env.CUSTOM_CREATOR_BROWSER_QA_CHROMIUM_EXE } : {}),
    });
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    });
    page.on('pageerror', error => browserErrors.push(error.message));
    await page.route('**/api/players/search?*', route => {
      const params = new URL(route.request().url()).searchParams;
      assert.equal(params.get('context'), 'lineup');
      const q = params.get('q')?.toLowerCase() ?? '';
      return respond(route, { results: q === 'many' ? candidates : candidates.filter(p => p.displayName.toLowerCase().includes(q)) });
    });
    await page.route('**/api/custom-lineup/create', route => {
      attempted++;
      const body = route.request().postDataJSON();
      if (body.canonicalPlayerIds.length === 9) {
        assert.deepEqual(Object.keys(body).sort(), ['canonicalPlayerIds', 'hintTypes', 'title']);
        assert.deepEqual(body.hintTypes, ['position', 'teams', 'debut_year', 'stats']);
      } else {
        assert.deepEqual(Object.keys(body).sort(), ['canonicalPlayerIds', 'title']);
      }
      assert.equal(body.title, 'Browser QA ' + body.canonicalPlayerIds.length);
      assert.equal(new Set(body.canonicalPlayerIds).size, body.canonicalPlayerIds.length);
      const expected = candidates.slice(0, body.canonicalPlayerIds.length).map(p => p.playerId);
      if (expected.length > 1) {
        expected.unshift(expected.pop());
      }
      assert.deepEqual(body.canonicalPlayerIds, expected, 'Incorrect issued batting order');
      if (body.canonicalPlayerIds.length === 6 && !rateLimitedOnce) {
        rateLimitedOnce = true;
        return route.fulfill({
          status: 429, contentType: 'application/json',
          headers: { 'retry-after': '60', 'cache-control': 'private, no-store' },
          body: JSON.stringify({ error: 'creation_limit_reached' }),
        });
      }
      if (body.canonicalPlayerIds.length === 5 && !immutableConflictOnce) {
        immutableConflictOnce = true;
        return route.fulfill({
          status: 409, contentType: 'application/json',
          headers: { 'cache-control': 'private, no-store' },
          body: JSON.stringify({ error: 'immutable_conflict' }),
        });
      }
      if (body.canonicalPlayerIds.length === 7 && !unavailableOnce) {
        unavailableOnce = true;
        return route.fulfill({
          status: 503, contentType: 'application/json',
          headers: { 'cache-control': 'private, no-store' },
          body: JSON.stringify({ error: 'creation_unavailable' }),
        });
      }
      if (body.canonicalPlayerIds.length === 3 && !malformedSuccessOnce) {
        malformedSuccessOnce = true;
        // A successful-looking response whose body cannot be read is ambiguous.
        return route.fulfill({
          status: 201, contentType: 'application/json',
          headers: { 'cache-control': 'private, no-store' },
          body: '{"puzzleId":',
        });
      }
      if (body.canonicalPlayerIds.length === 4 && !disconnectedOnce) {
        disconnectedOnce = true;
        // Browser sees an unavailable transport; no server response is delivered.
        return route.abort('failed');
      }
      if (body.canonicalPlayerIds.length === 9 && !signInOnce) {
        signInOnce = true;
        return route.fulfill({ status: 401, contentType: 'application/json',
          body: JSON.stringify({ error: 'sign_in_required' }) });
      }
      issued++;
      return route.fulfill({
        status: 201, contentType: 'application/json',
        headers: { 'cache-control': 'private, no-store' },
        body: JSON.stringify({ puzzleId }),
      });
    });

    for (let n = 3; n <= 9; n++) {
      const response = await page.goto(server.url + '/create', { waitUntil: 'networkidle' });
      assert.equal(response.status(), 200);
      assert.equal(await page.locator('.custom-lineup-slots > li').count(), 1);
      assert.equal(await page.locator('#custom-lineup-length').inputValue(), '9');
      assert.equal(await page.getByRole('button', { name: 'Save & share' }).isDisabled(), true);
      await page.locator('#custom-lineup-length').selectOption(String(n));
      const search = page.getByRole('searchbox', { name: 'Find a player' });
      const nameField = page.getByLabel('Lineup name');
      const hints = page.locator('.custom-lineup-hint-choices');
      const save = page.getByRole('button', { name: 'Save & share' });
      const assertLayout = async () => {
        const [count, playerSearch, hintGrid, name, saveButton] = await Promise.all([
          page.getByLabel('Number of players').boundingBox(), search.boundingBox(),
          hints.boundingBox(), nameField.boundingBox(), save.boundingBox(),
        ]);
        assert.ok(count && playerSearch && hintGrid && name && saveButton);
        const heading = page.getByRole('heading', { level: 1, name: 'Create a Lineup', exact: true });
        assert.equal(await heading.evaluate(h => getComputedStyle(h).clipPath), 'inset(50%)');
        assert.equal(await page.getByRole('heading', { level: 1 }).count(), 1);
        assert.equal(await page.locator('.custom-lineup-public-creator > header').count(), 0);
        assert.equal(await page.getByText('Build a 3–9 player lineup to share with friends.').count(), 0);
        const gap = await page.locator('.custom-lineup-public-creator').evaluate(builder =>
          builder.querySelector('section').getBoundingClientRect().top - builder.getBoundingClientRect().top);
        assert.ok(Math.abs(gap - 12) <= 1, 'First controls should follow the bar by 12px, got ' + gap);
        assert.equal(await page.locator('.custom-lineup-step-heading > span').count(), 0);
        assert.ok(count.y < playerSearch.y && playerSearch.y < hintGrid.y);
        const [picker, nameGroup, action] = await Promise.all([
          page.locator('.custom-lineup-slot-picker').boundingBox(),
          page.locator('.custom-lineup-name').boundingBox(),
          page.locator('.custom-nine-create-action > p').first().boundingBox(),
        ]);
        assert.ok(picker && nameGroup && action);
        assert.ok(hintGrid.y - (picker.y + picker.height) >= 39,
          'Player selection and hints need clear section separation');
        assert.ok(nameGroup.y - (hintGrid.y + hintGrid.height) >= 39,
          'Hints and naming need clear section separation');
        assert.ok(saveButton.y - (name.y + name.height) >= 39,
          'Naming and Save & share need clear separation');
        assert.ok(action.y - (saveButton.y + saveButton.height) >= 12,
          'Helper text needs breathing room below the primary action');
        assert.ok(count.width >= 44 && count.width <= 80 && count.height >= 44);
        assert.ok(name.height >= 44);
        assert.ok(Math.abs(name.x - saveButton.x) <= 1 && Math.abs(name.width - saveButton.width) <= 1,
          'Name and Save & share must align');
      };
      await assertLayout();
      if (n === 3) {
        for (const width of widths) {
          await page.setViewportSize({ width, height: 844 });
          await assertLayout();
        }
      }
      assert.equal(await page.locator('.custom-lineup-slots [data-inline-search] input[type="search"]').count(), 1);
      assert.equal(await page.getByRole('link', { name: 'Back to Daily Nine' }).count(), 0);
      assert.equal(await page.getByRole('heading', { name: 'Batting order' }).count(), 0);
      assert.equal(await page.getByText('0 of ' + n, { exact: true }).count(), 0);
      const legend = await page.locator('.custom-lineup-hint-choices legend').boundingBox();
      assert.ok(legend && legend.height >= 20, 'Choose hints step must be visible');
      assert.equal(await page.getByRole('heading', { name: 'Choose players' }).count(), 1);
      assert.equal(await page.getByRole('heading', { name: 'Name your lineup' }).count(), 1);
      if (n === 3) {
        const firstHint = page.getByLabel('Hint 1', { exact: true });
        assert.equal(await firstHint.locator('option:checked').textContent(), 'Decade');
        await firstHint.selectOption({ label: 'Debut year' });
        await firstHint.selectOption({ label: 'Decade' });
      }
      if (n === 6) {
        await page.setViewportSize({ width: 390, height: 844 });
        await search.fill('many');
        const matches = page.getByRole('list', { name: 'Matching players' });
        await matches.waitFor();
        assert.equal(await matches.getByRole('listitem').count(), 10);
        assert.equal(await matches.evaluate(list => list.scrollHeight > list.clientHeight), true);
        assert.ok((await page.getByRole('list', { name: 'Batting order' }).boundingBox()).y < 844,
          'A long result list pushed the batting order below the mobile viewport');
      }
      for (let i = 0; i < n; i++) {
        await choose(page, candidates[i]);
        if (i < n - 1) {
          assert.equal(await search.inputValue(), '');
          await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Find a player');
          assert.equal(await page.locator('.custom-lineup-slots > li[data-inline-search]').getAttribute('data-lineup-slot'), String(i + 1));
        }
        if (i === 0 && n > 1) {
          await search.fill(candidates[0].displayName);
          const duplicate = page.locator('.custom-lineup-slot-search li button')
            .filter({ hasText: candidates[0].displayName }).first();
          await duplicate.waitFor();
          assert.equal(await duplicate.isDisabled(), true, 'Duplicate player not blocked');
        }
      }
      if (n === 3) {
        await page.setViewportSize({ width: 390, height: 844 });
        const roster = page.locator('.custom-lineup-slots');
        const career = roster.locator('.custom-lineup-career-years').first();
        assert.equal(await career.evaluate(el => getComputedStyle(el).display), 'inline');
        assert.ok((await career.innerText()).includes('–'));
        await roster.evaluate(list => list.scrollIntoView({ block: 'center' }));
        assert.equal(await roster.locator('.custom-lineup-drag-handle').count(), 0);
        const secondHandle = page.getByLabel('Actions for slot 2: ' + candidates[1].displayName);
        const from = await secondHandle.boundingBox();
        const to = await roster.locator(':scope > li').first().boundingBox();
        assert.ok(from && to && from.width >= 44 && from.height >= 44);
        const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
        const end = { x: start.x, y: to.y + to.height / 2 };
        const touch = await page.context().newCDPSession(page);
        try {
          await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
          await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
          await roster.locator(':scope > li[data-lineup-slot="0"][data-drop-target]').waitFor();
          await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } finally {
          await touch.detach();
        }
        const moved = page.getByLabel('Actions for slot 1: ' + candidates[1].displayName);
        await moved.waitFor();
        assert.equal(await roster.locator('details[open]').count(), 0, 'Dragging must not open an action tray');
        await moved.press('ArrowDown');
        await page.getByLabel('Actions for slot 2: ' + candidates[1].displayName).waitFor();

        await page.getByLabel('Actions for slot 2: ' + candidates[1].displayName).click();
        const tray = await roster.locator('.custom-lineup-action-tray:visible').boundingBox();
        const list = await roster.boundingBox();
        assert.ok(tray && list && tray.width >= list.width - 12, 'Actions must span the compact roster row interior');
        await page.getByRole('button', { name: 'Replace', exact: true }).click();
        const cancelReplacement = page.getByRole('button', { name: 'Cancel replacement' });
        await cancelReplacement.waitFor();
        assert.equal(await page.locator('.custom-lineup-slots > li[data-lineup-slot="1"] input[type="search"]').count(), 1);
        for (const width of widths) {
          await page.setViewportSize({ width, height: 844 });
          const target = await cancelReplacement.boundingBox();
          assert.ok(target && target.width >= 44 && target.height >= 44,
            'Replacement cancel target must be at least 44px at width=' + width);
        }
        await cancelReplacement.click();
        assert.equal(await search.count(), 0, 'Cancel replacement must restore a complete lineup');
        const originalSlot = page.getByRole('button', { name: 'Change player in slot 2' });
        assert.ok((await originalSlot.innerText()).includes(candidates[1].displayName));
        await originalSlot.click();
        await search.press('Escape');
        assert.equal(await search.count(), 0, 'Escape must restore the original player');
        await originalSlot.click();
        await choose(page, candidates[9]);
        await page.getByLabel('Actions for slot 2: ' + candidates[9].displayName).click();
        await page.getByRole('button', { name: 'Replace', exact: true }).click();
        await choose(page, candidates[1]);
        await page.getByLabel('Actions for slot 3: ' + candidates[2].displayName).click();
        await page.getByRole('button', { name: 'Remove', exact: true }).click();
        await choose(page, candidates[2]);
      }
      if (n > 1) {
        await page.getByLabel('Actions for slot ' + n + ': ' + candidates[n - 1].displayName).click();
        await page.getByLabel('Move player in slot ' + n).selectOption('0');
        assert.ok((await page.locator('.custom-lineup-slots > li').first().innerText())
          .includes(candidates[n - 1].displayName));
      }
      assert.equal(await search.count(), 0, 'A complete lineup must not leave a standalone search');
      assert.equal(await save.isDisabled(), true, 'Complete unnamed lineup must not be issued');
      await nameField.fill('ab');
      assert.equal(await save.isDisabled(), true, 'Invalid name must not enable issuance');
      await nameField.fill('Browser QA ' + n);
      assert.equal(await save.isEnabled(), true);
      for (const width of widths) {
        await page.setViewportSize({ width, height: 844 });
        const size = await page.evaluate(() => ({
          client: document.documentElement.clientWidth,
          scroll: document.documentElement.scrollWidth,
        }));
        assert.ok(size.scroll <= size.client + 1,
          'Overflow at N=' + n + ', width=' + width + ': ' + JSON.stringify(size));
      }
      if (n === 3) {
        const hintLabels = [1, 2, 3, 4].map(i => page.getByLabel('Hint ' + i, { exact: true }));
        for (const width of [320, 1280]) {
          await page.setViewportSize({ width, height: 844 });
          const positions = await Promise.all(hintLabels.map(hint => hint.boundingBox()));
          assert.ok(positions.every(p => p && p.height >= 44));
          for (let i = 1; i < positions.length; i++) {
            assert.ok(positions[i].y >= positions[i - 1].y + positions[i - 1].height + 4,
              'Hint selectors must stack in reveal order at every viewport');
            assert.ok(Math.abs(positions[i].x - positions[0].x) <= 1 && Math.abs(positions[i].width - positions[0].width) <= 1,
              'Hint rows must align');
          }
          const labels = await page.locator('.custom-lineup-hint-choices label').evaluateAll(elements =>
            elements.map(el => ({ text: el.textContent, width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height })));
          assert.deepEqual(labels.map(el => el.text), ['Hint 1', 'Hint 2', 'Hint 3', 'Hint 4']);
          assert.ok(labels.every(el => el.width >= 60 && el.height >= 16), 'All hint numbers must be visibly labelled');
          await hintLabels[1].focus();
          await page.keyboard.press('Shift+Tab');
          for (const hint of hintLabels) {
            const ring = await hint.evaluate(el => {
              const style = getComputedStyle(el);
              return {
                visible: el.matches(':focus-visible'),
                width: style.outlineWidth,
                style: style.outlineStyle,
              };
            });
            assert.deepEqual(ring, { visible: true, width: '2px', style: 'solid' },
              'Keyboard focus ring missing from a hint selector at width=' + width);
            await page.keyboard.press('Tab');
          }
        }
      }
      if (n === 6) {
        await page.getByRole('button', { name: 'Save & share' }).click();
        const limitError = page.locator('.custom-nine-create-action [role="alert"]');
        await limitError.waitFor();
        assert.match(await limitError.innerText(), /creation limit/i);
        assert.equal(await page.getByRole('button', { name: 'Save & share' }).isEnabled(), true);
        assert.equal(await page.getByText('Challenge issued.').count(), 0);
        assert.equal(await page.getByText(ownerCode, { exact: true }).count(), 0);
        assert.ok((await page.locator('.custom-lineup-slots > li').first().innerText())
          .includes(candidates[n - 1].displayName), 'Rate limit erased the creator draft');
      }
      if (n === 7 || n === 3 || n === 4) {
        const attemptsBefore = attempted;
        await page.getByRole('button', { name: 'Save & share' }).click();
        const warning = page.locator('.custom-nine-create-action [role="alert"]');
        await warning.waitFor();
        assert.match(await warning.innerText(), /could not confirm whether your lineup was created/i);
        assert.match(await warning.innerText(), /a retry may create a second challenge/i);
        assert.equal(attempted, attemptsBefore + 1,
          'Ambiguous issuance must not trigger an automatic duplicate request');
        assert.equal(await page.getByRole('button', { name: 'Save & share' }).isEnabled(), true);
        assert.equal(await page.getByText('Challenge issued.').count(), 0);
        assert.ok((await page.locator('.custom-lineup-slots > li').first().innerText())
          .includes(candidates[n - 1].displayName),
          'Ambiguous issuance must preserve ordered editable selections');
        assert.equal(await page.getByText(ownerCode, { exact: true }).count(), 0,
          'Ambiguous issuance must not pretend to have recovered the owner code');
      }
      if (n === 5) {
        const attemptsBefore = attempted;
        await page.getByRole('button', { name: 'Save & share' }).click();
        const rejection = page.locator('.custom-nine-create-action [role="alert"]');
        await rejection.waitFor();
        assert.match(await rejection.innerText(), /challenge could not be issued/i);
        assert.doesNotMatch(await rejection.innerText(), /could not confirm whether/i);
        assert.equal(attempted, attemptsBefore + 1,
          'Definitive immutable conflict must not automatically retry');
        assert.equal(await page.getByRole('button', { name: 'Save & share' }).isEnabled(), true);
        assert.equal(await page.getByText(ownerCode, { exact: true }).count(), 0);
        assert.ok((await page.locator('.custom-lineup-slots > li').first().innerText())
          .includes(candidates[n - 1].displayName), '409 rejection erased the draft');
      }
      if (n === 9) {
        await page.getByLabel('Hint 1', { exact: true }).selectOption('debut_year');
        await page.getByLabel('Hint 3', { exact: true }).selectOption('debut_year');
        assert.equal(await page.getByLabel('Hint 1', { exact: true }).inputValue(), 'position');
        await page.getByRole('button', { name: 'Save & share' }).click();
        await page.getByRole('link', { name: 'Sign in to save this lineup' }).waitFor();
        await page.reload({ waitUntil: 'networkidle' });
        assert.equal(await page.locator('#custom-lineup-puzzle-title').inputValue(), 'Browser QA 9');
        assert.equal(await page.getByLabel('Hint 3', { exact: true }).inputValue(), 'debut_year');
        assert.ok((await page.locator('.custom-lineup-slots > li').first().innerText())
          .includes(candidates[8].displayName), 'Sign-in gate erased the ordered draft');
      }
      await page.getByRole('button', { name: 'Save & share' }).click();
      await page.getByText('Challenge issued.').waitFor();
      assert.equal(await page.getByRole('button', { name: 'Save & share' }).isDisabled(), true);
      const links = await page.locator('a[href]').evaluateAll(nodes => nodes.map(n => n.getAttribute('href')));
      assert.ok(links.some(h => h?.includes('/custom/' + puzzleId)), 'Friend URL missing');
      assert.ok(links.every(h => !h?.includes(ownerCode)), 'Owner code leaked in friend URL');
      assert.equal(await page.getByText(ownerCode, { exact: true }).count(), 0, 'Owner code must not be displayed');
      const shareUrl = await page.locator('#custom-lineup-share-url').inputValue();
      assert.equal(new URL(shareUrl).pathname, '/custom/' + puzzleId);
      assert.ok(!shareUrl.includes(ownerCode), 'Private owner code leaked into friend share input');
      for (const width of widths) {
        await page.setViewportSize({ width, height: 844 });
        const size = await page.evaluate(() => ({
          client: document.documentElement.clientWidth,
          scroll: document.documentElement.scrollWidth,
        }));
        assert.ok(size.scroll <= size.client + 1,
          'Post-issuance overflow at N=' + n + ', width=' + width + ': ' + JSON.stringify(size));
      }
      console.log('PASS ' + n + ' slots: pre/post-issue six-width layout, search, move and owner isolation');
    }
    assert.equal(issued, 7);
    assert.equal(attempted, 13,
      'Auth, rate limits, conflicts and ambiguous results must preserve manual retry');
    assert.equal(unavailableOnce, true);
    assert.equal(immutableConflictOnce, true);
    assert.equal(malformedSuccessOnce, true);
    assert.equal(disconnectedOnce, true);
    assert.equal(rateLimitedOnce, true);
    assert.equal(signInOnce, true);
    assert.deepEqual(browserErrors, []);
    console.log('PASS all 3–9, definitive 409, 429 retry and ambiguous 503/unreadable-201/failed-fetch manual retry: local mocked browser acceptance only');
  } finally {
    if (browser) await browser.close();
    if (server) stop(server.child);
  }
}
await run();
