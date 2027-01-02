#!/usr/bin/env node
/**
 * Non-destructive native Chromium acceptance of the shipped default-OFF routes.
 * Runs a built Next app locally, without Supabase, Auth or production settings.
 * The read-only leaderboard layout uses a local synthetic GET response; signed gameplay uses real local routes.
 * Does NOT prove hosted database, scoring submission, OAuth or mobile Safari behavior.
 */
import assert from 'node:assert/strict';
import { verifyWebKitOpening, watchOpeningReads } from './qa-daily-opening.mjs';
import { verifyShortSearch } from './qa-short-search.mjs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertNoImplicitNextEnvironmentFiles, createDefaultOffSmokeEnvironment } from './qa-default-off-browser-safety.mjs';

const playwrightPath = process.env.IB_DEFAULT_OFF_SMOKE_PLAYWRIGHT_MODULE;
assert.ok(playwrightPath && isAbsolute(playwrightPath)
  && playwrightPath.endsWith('/playwright/index.mjs'),
'IB_DEFAULT_OFF_SMOKE_PLAYWRIGHT_MODULE must be an absolute QA-only Playwright module');
const { chromium, webkit } = await import(pathToFileURL(playwrightPath).href);
const webRoot = fileURLToPath(new URL('../', import.meta.url));
const nextBinary = fileURLToPath(new URL('../node_modules/next/dist/bin/next', import.meta.url));

async function freePort() {
  const socket = createServer();
  await new Promise((resolve, reject) =>
    socket.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  return port;
}

function stop(child) {
  if (!child || child.exitCode !== null || !child.pid) return;
  try { process.kill(-child.pid, 'SIGTERM'); }
  catch { child.kill('SIGTERM'); }
}

async function startNext() {
  await assertNoImplicitNextEnvironmentFiles(webRoot);
  const port = await freePort();
  const base = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath,
    [nextBinary, 'start', '-H', '127.0.0.1', '-p', String(port)], {
      cwd: webRoot,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: createDefaultOffSmokeEnvironment(process.env, port),
    });
  // A random 200 on the reserved port is not proof that our own Next child
  // successfully bound it. Require this child's explicit startup readiness.
  // Never echo application logs: they may include signed state or puzzle hints.
  let childReady = false;
  let outputTail = '';
  child.stdout.on('data', chunk => {
    outputTail = (outputTail + chunk.toString()).slice(-2048);
    if (/(?:^|\r|\n)[^\r\n]*\bReady in\s+/.test(outputTail)) childReady = true;
  });
  child.stderr.resume();
  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) break;
    if (childReady) {
      try {
        const response = await fetch(base + '/', { signal: AbortSignal.timeout(1200) });
        if (response.status === 200 && child.exitCode === null && child.signalCode === null) {
          return { child, base };
        }
      } catch { /* Child has not begun responding yet. */ }
    }
    await delay(250);
  }
  stop(child);
  throw new Error('Default-OFF local Next app did not return HTTP 200');
}

async function assertPrimaryIdentity(page) {
  const date = await page.locator('.daily-masthead .compact-puzzle-meta time').getAttribute('datetime');
  assert.match(date ?? '', /^\d{4}-\d{2}-\d{2}$/, 'Official heading must retain its machine-readable date');
  await page.getByRole('heading', { name: date >= '2027-01-04' ? 'All Eras' : 'Daily Nine', exact: true }).waitFor();
}

// Assert the same reveal depth through the actual four permanent slots, not a redundant counter.
async function assertHintDepth(page, depth) {
  await page.waitForFunction(n => document.querySelectorAll('.refined-clue .hint-slot').length === 4
    && document.querySelectorAll('.refined-clue .revealed-hint').length === n
    && document.querySelectorAll('.refined-clue .masked-hint').length === 4 - n, depth);
  assert.equal(await page.locator('.at-bat-card-refined .hint-progress').count(), 0);
}

// Preserve the tutorial contract without changing the gameplay assertions below.
// A manual open proves that hydration has completed on returning visits.
async function assertTutorialSeen(page, verifyManual = false) {
  const help = page.locator('.daily-how-to-dialog');
  const trigger = page.getByRole('button', { name: 'How to play', exact: true });
  await trigger.waitFor({ state: 'visible' });
  assert.equal(await page.locator('.player-navigation-help .daily-how-to-trigger').count(), 1, 'Tutorial trigger belongs in banner');
  assert.equal(await page.evaluate(() =>
    localStorage.getItem('initial-baseball:how-to:daily-nine-points-v4-v1')), '1',
  'Successful first display must persist the points-v4 tutorial marker');
  assert.equal(await help.isVisible(), false, 'A seen tutorial must stay closed');
  if (verifyManual) {
    await trigger.click();
    await help.waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await help.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.matches('.daily-how-to-trigger'));
  }
}

let child;
let browser;
try {
  const running = await startNext();
  child = running.child;
  const { base } = running;
  browser = await chromium.launch({ headless: true });
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
    context.setDefaultTimeout(10_000);
    context.setDefaultNavigationTimeout(20_000);
    try {
      // Disallow requests to analytics, remote APIs and any non-loopback origin.
      await context.route('**/*', route => {
        const requestUrl = new URL(route.request().url());
        return requestUrl.origin === base ? route.continue() : route.abort();
      });
      // A populated leaderboard is needed to exercise rank/name/score geometry.
      // Intercept only local read-only GETs; never fake gameplay or result submission.
      const leaderboardRead = '**/api/daily/leaderboard?*';
      const fixtureLeaders = [
        { rank: 1, displayName: 'Fixture leader', points: 34 },
        { rank: 2, displayName: 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW', points: 19.5 },
        { rank: 2, displayName: 'Tied fixture', points: 19.5 },
      ];
      await context.route(leaderboardRead, route => {
        const url = new URL(route.request().url());
        if (url.origin !== base || route.request().method() !== 'GET') return route.fallback();
        return route.fulfill({ json: { totalEntries: 3, leaders: fixtureLeaders, ownEntry: null } });
      });
      const page = await context.newPage();
      const pageErrors = [];
      let restoredHintRequestStatus = null;
      page.on('pageerror', error => pageErrors.push(error.message));
      page.on('response', response => {
        if (new URL(response.url()).pathname === '/api/daily/hints'
          && response.request().method() === 'POST') {
          restoredHintRequestStatus = response.status();
        }
      });
      const dismiss = watchOpeningReads(page);
      const home = await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
      assert.equal(home?.status(), 200, 'Default Daily home must return HTTP 200');
      await assertPrimaryIdentity(page);
      assert.equal(await page.locator('.official-date-selector').count(), 0, 'Default-OFF chooser must not expose a dropdown');
      await dismiss(viewport.width > 600);
      await assertTutorialSeen(page);
      if (viewport.width === 390) await verifyShortSearch(page, base);
      await page.locator('.game-shell').waitFor();
      const nav = page.getByRole('navigation', { name: 'Main navigation', exact: true });
      assert.equal(await page.getByRole('link', { name: 'Create a Lineup' }).count(), 0,
        'Unreleased Custom creation must not be advertised');
      assert.equal(await nav.getByRole('link', { name: 'Create', exact: true }).count(), 0,
        'Shared navigation must also hide unreleased creation');
      assert.equal(await nav.getByRole('link', { name: 'Today', exact: true }).getAttribute('href'), '/',
        'Default-OFF Today must retain the primary game');
      await nav.getByRole('link', { name: 'My Account', exact: true }).click();
      for (const name of ['My Games','In Progress','Completed']) {
        await page.getByRole('heading', { name, exact: true }).waitFor();
      }
      assert.equal(await page.getByRole('heading', { name: 'Shared With Me', exact: true }).count(), 0);
      await nav.getByRole('link', { name: 'Today', exact: true }).click();
      await assertPrimaryIdentity(page);
      assert.equal(await page.locator('.official-date-selector').count(), 0, 'Default-OFF chooser must not expose a dropdown');
      await assertTutorialSeen(page, true);

      // Real signed Daily hint consumption and browser persistence, no hosted DB.
      const beforeInitials = await page.locator('.initials-value').textContent();
      const beforeAtBat = await page.locator('.your-nine-at-bat').textContent();
      assert.ok(beforeAtBat, 'The initial Daily at-bat must be identifiable');
      await assertHintDepth(page, 0);
      assert.equal(await page.locator('.refined-clue .masked-hint').count(), 4, 'Four masked categories from the start');
      assert.equal(await page.locator('.revealed-hint').count(),0);
      assert.equal(await page.locator('.refined-guess-bar button').getAttribute('aria-label'),'Submit Guess');
      assert.equal(await page.getByText('Game recovery', { exact: true }).count(), 0, 'No normal-play reset');
      const leaderboard = page.locator('.active-leaderboard-disclosure');
      await leaderboard.locator('summary').waitFor();
      assert.equal(await leaderboard.getAttribute('open'), null, 'Leaderboard starts collapsed');
      await leaderboard.locator('summary').click();
      assert.notEqual(await leaderboard.getAttribute('open'), null, 'Leaderboard opens in place');
      const leaderboardPanel = leaderboard.locator('.daily-nine-leaderboard');
      await leaderboardPanel.getByText('Fixture leader', { exact: true }).waitFor();
      assert.deepEqual(await leaderboardPanel.locator('.daily-nine-leaderboard-rank').allTextContents(), ['1','2','2']);
      assert.deepEqual(await leaderboardPanel.locator('.daily-nine-leaderboard-score').allTextContents(), ['34 PTS','19.5 PTS','19.5 PTS']);
      assert.equal(await leaderboardPanel.locator('form').count(), 0, 'Active leaderboard stays read-only');
      assert.equal(await leaderboardPanel.locator('.daily-nine-leaderboard-count').textContent(), '3 named entries');
      for (const width of [320, 390, 430, 768, 1280]) {
        await page.setViewportSize({width,height:844});
        const tile = await leaderboardPanel.evaluate(panel => {
          const footer = panel.closest('.refined-game-footer');
          const bounds = panel.getBoundingClientRect();
          const head = panel.querySelector('h2').getBoundingClientRect();
          const rows = [...panel.querySelectorAll('.daily-nine-leaderboard-row')];
          return getComputedStyle(panel).backgroundColor === 'rgb(232, 236, 225)'
            && getComputedStyle(panel).borderTopWidth === '0px'
            && Math.abs(bounds.width - footer.getBoundingClientRect().width) <= 1
            && Math.abs(head.x + head.width / 2 - bounds.x - bounds.width / 2) <= 1
            && document.documentElement.scrollWidth <= innerWidth + 1
            && rows.every(row => {
              const [rank,name,score] = [...row.children].map(e => e.getBoundingClientRect());
              return row.scrollWidth <= row.clientWidth + 1
                && rank.right <= name.left + 1 && name.right <= score.left + 1
                && score.right <= bounds.right + 1;
            });
        });
        assert.ok(tile, 'borderless full-width leaderboard with nonoverlapping ranked rows at '+width);
      }
      await page.setViewportSize(viewport);
      await context.unroute(leaderboardRead);
      await leaderboard.locator('summary').focus();
      await page.keyboard.press('Enter');
      assert.equal(await leaderboard.getAttribute('open'), null, 'Leaderboard closes via keyboard');
      const geometry = await page.evaluate(() => {
        const actions=document.querySelector('.refined-actions').getBoundingClientRect();
        const tracker=document.querySelector('.your-nine-refined .your-nine-header').getBoundingClientRect();
        const clue=document.querySelector('.refined-clue').getBoundingClientRect();
        const guess=document.querySelector('.refined-guess-bar').getBoundingClientRect();
        const strikes=document.querySelector('.your-nine-refined > .at-bat-count').getBoundingClientRect();
        const avg=document.querySelector('.your-nine-current-average').getBoundingClientRect();
        const total=document.querySelector('.refined-game-total').getBoundingClientRect();
        const leaders=document.querySelector('.active-leaderboard-disclosure > summary').getBoundingClientRect();
        const status=document.querySelector('.your-nine-refined').getBoundingClientRect();
        const hint=document.querySelector('.refined-actions > .button-hint').getBoundingClientRect();
        const giveUp=document.querySelector('.refined-actions > .button-give-up').getBoundingClientRect();
        const submit=document.querySelector('.refined-guess-bar button').getBoundingClientRect();
        const statusText=document.querySelector('.your-nine-at-bat').getBoundingClientRect();
        const header=document.querySelector('.daily-gameplay-header-refined');
        const nav=document.querySelector('.player-navigation');
        return {equalButtons: Math.abs(submit.width-hint.width)<=1&&Math.abs(hint.width-giveUp.width)<=1&&Math.abs(submit.height-hint.height)<=1&&Math.abs(hint.height-giveUp.height)<=1,
          titleBand:Math.abs(header.getBoundingClientRect().top-nav.getBoundingClientRect().bottom)<=1&&getComputedStyle(header).backgroundColor==='rgb(232, 236, 225)'&&getComputedStyle(header).borderRadius==='0px',
          straightRule:getComputedStyle(document.querySelector('.your-nine-refined')).borderRadius==='0px'&&Math.abs(status.bottom-statusText.bottom-15)<=2&&tracker.height>=44&&getComputedStyle(document.querySelector('.active-leaderboard-disclosure > summary')).borderLeftWidth==='0px',
          pageFits:document.documentElement.scrollWidth<=innerWidth+1,
          ordered:tracker.bottom<=clue.top&&clue.bottom<=actions.top&&guess.right<=hint.left&&hint.right<=giveUp.left,
          centered:Math.abs(avg.x+avg.width/2-(status.x+status.width/2))<=1 && tracker.right<=avg.left+1 && avg.right<=strikes.left+1,
          footer:total.top>=actions.bottom&&Math.abs(total.y-leaders.y)<=1&&total.right<=leaders.left+1,
          dividers:getComputedStyle(document.querySelector('.your-nine-refined')).borderBottomWidth==='1px'&&getComputedStyle(document.querySelector('.refined-game-footer')).borderTopWidth==='1px',
          colors:getComputedStyle(document.querySelector('.refined-actions > .button-hint')).backgroundColor==='rgb(233, 196, 94)'&&getComputedStyle(document.querySelector('.refined-actions > .button-give-up')).backgroundColor==='rgb(238, 214, 208)',
          sameRow:Math.abs(guess.y+guess.height/2-(hint.y+hint.height/2))<=1};
      });
      const failed = ['pageFits', 'ordered', 'centered', 'sameRow', 'footer', 'dividers', 'colors',
        'equalButtons', 'titleBand', 'straightRule'].filter(key => geometry[key] !== true);
      assert.deepEqual(failed, [], 'Gameplay layout at ' + viewport.width + 'x' + viewport.height + ': ' + failed.join(', '));
      assert.equal(await page.locator('.refined-game-total strong').textContent(),'0');
      // Test visible text (not just its containing box), equal action geometry
      // and compact alignment across both responsive arrangements.
      for (const width of [320,360,374,375,384,389,390,430,480,768,1280]) {
        await page.setViewportSize({width,height:844});
        const layout = await page.evaluate(() => {
          const el = selector => document.querySelector(selector);
          const rect = selector => el(selector).getBoundingClientRect();
          const mid = r => r.y + r.height/2;
          const [submit,hint,giveUp]=['.refined-guess-bar button','.refined-actions > .button-hint','.refined-actions > .button-give-up'].map(rect);
          const input = el('.refined-guess-bar input');
          const inputStyle = getComputedStyle(input);
          const placeholder = document.createElement('canvas').getContext('2d');
          placeholder.font = inputStyle.fontWeight + ' ' + inputStyle.fontSize + ' ' + inputStyle.fontFamily;
          const available = input.clientWidth - parseFloat(inputStyle.paddingLeft) - parseFloat(inputStyle.paddingRight);
          const text = rect('.your-nine-at-bat'), arrow = rect('.your-nine-refined .your-nine-disclosure-icon');
          const avg = rect('.your-nine-current-average'), strikes = rect('.your-nine-refined .at-bat-count-label');
          const score = rect('.refined-game-total span'), leaders = rect('.refined-game-footer summary');
          const band = rect('.daily-gameplay-header-refined'), status = rect('.your-nine-refined');
          const title = rect('.compact-puzzle-identity'), tracker = rect('.your-nine-refined .your-nine-header');
          const clue = rect('.refined-clue');
          const inline = innerWidth >= 375;
          const fontSize = selector => getComputedStyle(el(selector)).fontSize;
          return {fits:document.documentElement.scrollWidth<=innerWidth+1,
            placeholder:available>=placeholder.measureText(input.placeholder).width && parseFloat(inputStyle.fontSize)>=16,
            labels:[el('.refined-guess-bar button'),el('.refined-actions > .button-hint'),el('.refined-actions > .button-give-up')].every(button=>{
              const style=getComputedStyle(button);
              const canvas=document.createElement('canvas').getContext('2d');
              canvas.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
              return button.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)>=canvas.measureText(button.textContent.trim()).width;
            }),
            buttons:Math.abs(submit.width-hint.width)<=1&&Math.abs(hint.width-giveUp.width)<=1
              && Math.abs(submit.height-hint.height)<=1&&Math.abs(hint.height-giveUp.height)<=1&&submit.height>=44&&submit.width>=44,
            gaps:Math.abs(giveUp.left-hint.right-8)<=1&&Math.abs(hint.y-giveUp.y)<=1
              && (inline ? Math.abs(hint.left-submit.right-8)<=1&&Math.abs(mid(submit)-mid(hint))<=1 : submit.bottom<=hint.top),
            status:arrow.left>=text.right-1&&arrow.left-text.right<=6&&Math.abs(mid(arrow)-mid(text))<=3
              && Math.abs(mid(text)-mid(avg))<=2&&Math.abs(mid(text)-mid(strikes))<=2
              && fontSize('.your-nine-at-bat')===fontSize('.your-nine-current-average')
              && fontSize('.your-nine-at-bat')===fontSize('.your-nine-refined .at-bat-count-label')
              && Math.abs(status.bottom-text.bottom-15)<=2&&Math.abs(text.top-band.bottom-14)<=2
              && tracker.height>=44&&tracker.top>=title.bottom-1&&tracker.bottom<=clue.top+1,
            footer:Math.abs(mid(score)-mid(leaders))<=1&&fontSize('.refined-game-total span')===fontSize('.refined-game-footer summary')};
        });
        assert.deepEqual(layout,{fits:true,placeholder:true,labels:true,buttons:true,gaps:true,status:true,footer:true},'compact aligned gameplay at '+width);
      }
      await page.setViewportSize(viewport);
      const guessBeforeConfirm = await page.locator('.refined-guess-bar').boundingBox();
      await page.getByRole('button', { name: 'Give up', exact: true }).click();
      await page.getByText('Are you sure?', {exact:true}).waitFor();
      assert.deepEqual(await page.locator('.refined-guess-bar').boundingBox(), guessBeforeConfirm, 'Confirmation does not move guess box');
      await page.getByRole('button', {name:'Cancel',exact:true}).click();
      assert.equal(await page.locator('.refined-give-up-panel').count(),0);
      assert.equal(await page.locator('.at-bat-progress-circle').count(),0,'no nine-circle strip during play');
      await page.getByRole('button', { name: 'Reveal hint', exact: true }).click();
      await assertHintDepth(page, 1);
      assert.equal(await page.locator('.refined-clue .hint-slot').count(), 4, 'Reveal retains four categories');
      const scorecard = page.locator('.your-nine-refined .your-nine-header');
      assert.equal(await scorecard.getAttribute('aria-expanded'),'false');
      const clueBefore = await page.locator('.refined-clue').boundingBox();
      await scorecard.click();
      assert.equal(await scorecard.getAttribute('aria-expanded'),'true');
      await page.locator('.your-nine-refined .your-nine-body').waitFor();
      const emptyPanel = page.locator('.your-nine-refined .your-nine-body');
      assert.equal(await emptyPanel.locator('[role=switch]').count(), 0);
      assert.doesNotMatch(await emptyPanel.innerText(), /Upcoming|DAILY #|GAME AVG|of 9 completed/i);
      assert.match(await emptyPanel.innerText(), /NOW BATTING/i);
      const clueExpanded = await page.locator('.refined-clue').boundingBox();
      assert.equal(clueExpanded.height,clueBefore.height,'expansion preserves clue size');
      assert.ok(clueExpanded.y>clueBefore.y,'scorecard opens above clues in normal flow');
      await scorecard.focus();
      await page.keyboard.press('Enter');
      assert.equal(await scorecard.getAttribute('aria-expanded'),'false');
      assert.deepEqual(await page.locator('.refined-clue').boundingBox(),clueBefore,'collapse restores clue geometry');
      const beforeHint = await page.locator('.revealed-hint .hint-value').first().textContent();
      assert.ok(beforeHint && beforeHint.trim(), 'First authorized hint should render');
      // Choose a guaranteed different player using only publicly shown initials
      // and two known public search inputs; never inspect the hidden answer.
      const incorrectCandidate = beforeInitials === 'BR' ? 'Hank Aaron' : 'Babe Ruth';
      const searchResponse = page.waitForResponse(response =>
        new URL(response.url()).pathname === '/api/players/search'
          && response.request().method() === 'GET', { timeout: 15_000 });
      await page.getByLabel('Guess the player', { exact: true }).fill(incorrectCandidate);
      assert.equal((await searchResponse).status(), 200, 'Canonical player search must succeed');
      const matching = page.getByRole('list', { name: 'Matching players', exact: true });
      await matching.getByRole('button', { name: incorrectCandidate, exact: true }).waitFor();
      assert.ok(await matching.evaluate(list => {
        const bounds = list.getBoundingClientRect();
        return bounds.left>=0&&bounds.right<=innerWidth+1&&list.scrollWidth<=list.clientWidth+1;
      }), 'Search choices stay readable and inside viewport');
      const actionBounds = await page.locator('.refined-actions').boundingBox();
      await matching.getByRole('button', { name: incorrectCandidate, exact: true }).click();
      assert.deepEqual(await page.locator('.refined-actions').boundingBox(),actionBounds,'Selecting a player preserves the control geometry');
      const signedIncorrectResponse = page.waitForResponse(response =>
        new URL(response.url()).pathname === '/api/daily/resolve'
          && response.request().method() === 'POST', { timeout: 15_000 });
      await page.getByRole('button', { name: 'Submit Guess', exact: true }).click();
      const incorrectResponse = await signedIncorrectResponse;
      assert.equal(incorrectResponse.status(), 200, 'Real signed incorrect guess must succeed');
      const incorrect = await incorrectResponse.json();
      assert.ok(incorrect?.result?.kind === 'incorrect'
        && incorrect.result.strikeCount === 1 && incorrect.reveal === null,
      'Real resolve must return one nonterminal strike without revealing the answer');
      await page.getByRole('img', { name: '1 of 3 strikes', exact: true }).waitFor();
      await page.getByText('2 strikes left.', { exact: true }).waitFor();
      await page.getByRole('region', { name: 'Wrong guesses for this at-bat', exact: true })
        .getByText(incorrectCandidate, { exact: true }).waitFor();
      await assertHintDepth(page, 1);
      // Observe durable save before navigating to avoid testing a React effect race.
      await page.waitForFunction(() => {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key?.startsWith('initial-baseball:daily:')) continue;
          try {
            const saved = JSON.parse(localStorage.getItem(key) ?? '');
            if (saved?.currentPitchIndex === 0
              && saved?.atBatState?.revealCount === 1
              && saved?.atBatState?.strikeCount === 1
              && saved?.atBatState?.wrongGuesses?.length === 1) return true;
          } catch { /* Ignore unrelated or corrupted local keys. */ }
        }
        return false;
      }, null, { timeout: 10_000 });
      // Register before navigation: earlier hint POSTs must never satisfy
      // the post-reload authorization proof.
      const resumedHintResponse = page.waitForResponse(response =>
        new URL(response.url()).pathname === '/api/daily/hints'
          && response.request().method() === 'POST', { timeout: 15_000 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await assertTutorialSeen(page);
      try {
        await assertHintDepth(page, 1);
      } catch {
        // State-only diagnostics: do not emit names, hint values or signed tokens.
        const state = await page.evaluate(() => {
          const text = document.body.textContent ?? '';
          return {
            revealedCount: document.querySelectorAll('.refined-clue .revealed-hint').length,
            restoring: text.includes('Restoring today'),
            restoreError: text.includes('The saved at-bat could not be restored'),
            follower: text.includes('active in another tab'),
            blocked: text.includes('could not be restored safely'),
          };
        });
        throw new Error('Signed Daily hint restore failed. State: '
          + JSON.stringify(state) + '; hint endpoint HTTP: '
          + String(restoredHintRequestStatus));
      }
      assert.equal((await resumedHintResponse).status(), 200,
        'The post-reload signed Daily hint recovery POST must succeed');
      assert.ok(await page.locator('.initials-value').textContent() === beforeInitials,
        'Reload must not change the active player');
      assert.equal(await page.locator('.your-nine-at-bat').textContent(), beforeAtBat,
      'Reload must not change the active at-bat');
      assert.ok(await page.locator('.revealed-hint .hint-value').first().textContent() === beforeHint,
        'Reload must preserve the exact authorized hint without exposing it in logs');
      assert.equal(await page.locator('.revealed-hint').count(), 1,
        'Reload must not replay or duplicate previous hints');
      await page.getByRole('img', { name: '1 of 3 strikes', exact: true }).waitFor();
      const restoredWrongGuesses = page.getByRole('region', {
        name: 'Wrong guesses for this at-bat', exact: true,
      });
      assert.equal(await restoredWrongGuesses.locator('li').count(), 1,
        'Reload must retain exactly one wrong guess');
      assert.ok(await restoredWrongGuesses.locator('li').textContent() === incorrectCandidate,
        'Reload must preserve the selected public wrong guess without logging it');
      await page.getByRole('button', { name: 'Reveal hint', exact: true }).click();
      await assertHintDepth(page, 2);
      await page.getByRole('img', { name: '1 of 3 strikes', exact: true }).waitFor();
      assert.equal(await page.locator('.revealed-hint').count(), 2,
        'Second authorized hint should render, not just increment progress');



      // Continue with distinct, well-known public players whose initials cannot
      // match the visible current batter. Never inspect private answer material.
      const publicIncorrectPool = [
        { name: 'Babe Ruth', initials: 'BR' },
        { name: 'Hank Aaron', initials: 'HA' },
        { name: 'Derek Jeter', initials: 'DJ' },
        { name: 'Willie Mays', initials: 'WM' },
      ];
      const remainingWrongGuesses = publicIncorrectPool
        .filter(candidate => candidate.initials !== beforeInitials
          && candidate.name !== incorrectCandidate)
        .slice(0, 2);
      assert.equal(remainingWrongGuesses.length, 2,
        'Public pool must supply two more distinct definitely incorrect names');
      let authorizedTerminalPlayer = null;
      for (const [index, candidate] of remainingWrongGuesses.entries()) {
        const searchResponse = page.waitForResponse(response =>
          new URL(response.url()).pathname === '/api/players/search'
            && response.request().method() === 'GET', { timeout: 15_000 });
        await page.getByLabel('Guess the player', { exact: true }).fill(candidate.name);
        assert.equal((await searchResponse).status(), 200,
          'Further public canonical player search must succeed');
        await page.getByRole('list', { name: 'Matching players', exact: true })
          .getByRole('button', { name: candidate.name, exact: true }).click();
        const signedGuessResponse = page.waitForResponse(response =>
          new URL(response.url()).pathname === '/api/daily/resolve'
            && response.request().method() === 'POST', { timeout: 15_000 });
        await page.getByRole('button', { name: 'Submit Guess', exact: true }).click();
        const response = await signedGuessResponse;
        assert.equal(response.status(), 200,
          'Further Daily guess must receive an authorized signed response');
        const resolution = await response.json();
        if (index === 0) {
          assert.equal(resolution?.result?.kind, 'incorrect',
            'Second incorrect guess must remain nonterminal');
          assert.equal(resolution?.result?.strikeCount, 2,
            'Second incorrect guess must count exactly two strikes');
          assert.equal(resolution?.reveal, null,
            'Second incorrect guess must not reveal the hidden answer');
          await page.getByRole('img', { name: '2 of 3 strikes', exact: true }).waitFor();
          await page.getByRole('region', {
            name: 'Wrong guesses for this at-bat', exact: true,
          }).getByText(candidate.name, { exact: true }).waitFor();
          assert.equal(await page.getByRole('region', {
            name: 'Wrong guesses for this at-bat', exact: true,
          }).locator('li').count(), 2, 'Second guess must make two wrong-guess entries');
          await assertHintDepth(page, 2);
        } else {
          assert.equal(resolution?.result?.kind, 'strikeout',
            'Third incorrect guess must resolve a real strikeout');
          assert.equal(resolution?.result?.strikeCount, 3,
            'Third incorrect guess must finish with exactly three strikes');
          assert.equal(resolution?.result?.outcome, 'K',
            'A signed three-strike resolution must record a K');
          assert.ok(resolution?.reveal && typeof resolution.reveal === 'object',
            'Only a terminal strikeout may supply the authorized reveal');
          assert.ok(typeof resolution.reveal.playerId === 'string'
            && typeof resolution.reveal.displayName === 'string',
          'A signed terminal reveal must identify its public player');
          authorizedTerminalPlayer = { playerId: resolution.reveal.playerId,
            displayName: resolution.reveal.displayName };
          await page.getByRole('button', { name: 'Next At Bat', exact: true }).waitFor();
        }
      }
      const revealCard = page.locator('.at-bat-card-resolved-tiles');
      await revealCard.waitFor();
      assert.equal(await page.locator('.your-nine-at-bat').textContent(), 'At bat 1 of 9');
      assert.equal(await revealCard.locator('.pitch-meta').count(), 0, 'No duplicate score or strikes on reveal');
      assert.equal(await revealCard.locator('.refined-reveal-outcome--k').textContent(), 'Strikeout');
      assert.equal(await revealCard.locator('.refined-reveal-outcome').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(238, 214, 208)');
      assert.equal(await revealCard.locator('.refined-reveal-outcome').evaluate(e=>getComputedStyle(e).textTransform),'uppercase');
      const season = revealCard.locator('.player-season-stats');
      const career = revealCard.getByRole('button', {name:'Full career stats',exact:true});
      assert.deepEqual(await revealCard.locator('.completed-comparison-label').allTextContents(),
        ['Your Score','Avg Score','Percentile']);
      assert.equal(await career.getAttribute('aria-expanded'), 'false');
      await career.click();
      await season.waitFor({state:'visible'});
      assert.equal(await career.getAttribute('aria-expanded'), 'true');
      await career.focus();
      await page.keyboard.press('Enter');
      await season.waitFor({state:'hidden'});
      assert.equal(await career.getAttribute('aria-expanded'), 'false');
      const revealViewport = page.viewportSize();
      for (const width of [320,390,430,768,1280]) {
        await page.setViewportSize({width,height:700});
        const fits = await page.evaluate(() => {
          const card = document.querySelector('.at-bat-card-resolved-tiles');
          const header = document.querySelector('.your-nine-refined .your-nine-header');
          const grids = [...card.querySelectorAll('.refined-career-grid')];
          const badge = card.querySelector('.refined-reveal-outcome').getBoundingClientRect();
          const name = card.querySelector('.player-reveal-name').getBoundingClientRect();
          const controls = card.querySelector('.at-bat-detail-controls').getBoundingClientRect();
          const scores = card.querySelector('.at-bat-summary-metrics').getBoundingClientRect();
          return document.documentElement.scrollWidth <= innerWidth + 1
            && header.getBoundingClientRect().bottom <= card.getBoundingClientRect().top + 1
            && name.top >= badge.bottom && name.top - badge.bottom < 12
            && controls.height >= 44 && controls.top >= scores.bottom
            && card.querySelector('.button-next-at-bat').getBoundingClientRect().top >= controls.bottom
            && grids.length > 0 && grids.every(grid => {
              const stats = [...grid.children];
              return stats.length === 8 && new Set(stats.map(e=>e.offsetTop)).size === 2
                && stats.every(e=>e.scrollWidth<=e.clientWidth+1);
            })
            && getComputedStyle(card).borderTopWidth === '0px';
        });
        assert.ok(fits,'Resolved layout stays readable and borderless at '+width);
      }
      if (revealViewport) await page.setViewportSize(revealViewport);
      await page.getByRole('button', { name: 'Next At Bat', exact: true }).click();
      await page.getByText('At bat 2 of 9', {exact:true})
        .waitFor({ timeout: 15_000 });
      assert.equal(await page.locator('.your-nine-stat-row th[aria-label^="At-bat 1:"]').count(), 1,
        'Completed first at-bat must be retained');
      const live = page.locator('.your-nine-refined');
      await live.locator('.your-nine-header[aria-expanded=false]').click();
      const liveTable = live.getByRole('table', {name:'At-bat scores'});
      await liveTable.waitFor();
      assert.deepEqual(await liveTable.locator('thead th').allTextContents(),['Player','PTS','AVG','PCT']);
      assert.equal(await liveTable.locator('tbody .your-nine-stat-row').count(),1);
      assert.equal(await liveTable.locator('.your-nine-answer').count(),0);
      const liveButton = liveTable.locator('.ab-toggle');
      await liveTable.locator('.your-nine-beat').click();
      await liveTable.locator('.ab-detail').waitFor();
      assert.equal(await liveButton.getAttribute('aria-expanded'),'true');
      const liveSize=page.viewportSize();
      for(const width of [320,390,1280]){
        await page.setViewportSize({width,height:844});
        assert.ok(await liveTable.evaluate(table=>{
          const last = table.querySelector('.your-nine-beat');
          const button = table.querySelector('.ab-toggle');
          const arrow = getComputedStyle(last,'::after');
          return document.documentElement.scrollWidth <= innerWidth+1
            && table.scrollWidth <= table.clientWidth+2
            && last.scrollWidth <= last.clientWidth+1
            && getComputedStyle(button,'::after').content === 'none'
            && arrow.content!=='none' && parseFloat(arrow.right)<16
            && Math.abs(last.getBoundingClientRect().right-table.getBoundingClientRect().right)<3
            && button.getBoundingClientRect().height>=44;
        }), 'Active scorecard and trailing chevron fit at '+width);
      }
      if(liveSize) await page.setViewportSize(liveSize);
      await liveButton.press('Enter');
      assert.equal(await liveTable.locator('.ab-detail').count(),0);
      await live.locator('.your-nine-header').click();
      await assertHintDepth(page, 0);
      await page.getByRole('img', { name: '0 of 3 strikes', exact: true }).waitFor();
      assert.equal(await page.getByRole('region', {
        name: 'Wrong guesses for this at-bat', exact: true,
      }).count(), 0, 'New at-bat must not inherit the previous wrong guess');
      assert.equal(await page.locator('.revealed-hint').count(), 0,
        'New at-bat must not inherit previously revealed hints');
      await page.waitForFunction(() => {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key?.startsWith('initial-baseball:daily:')) continue;
          try {
            const saved = JSON.parse(localStorage.getItem(key) ?? '');
            if (saved?.currentPitchIndex === 1
              && saved?.pendingAdvance === null
              && saved?.atBatState?.revealCount === 0
              && saved?.gameState?.completedAtBats?.length === 1
              && saved.gameState.completedAtBats[0]?.resolution === 'strikeout'
              && saved.gameState.completedAtBats[0]?.wrongGuesses === 3
              && saved.gameState.completedAtBats[0]?.outcome === 'K') return true;
          } catch { /* Ignore unrelated local keys. */ }
        }
        return false;
      }, null, { timeout: 10_000 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await assertTutorialSeen(page);
      await assertHintDepth(page, 0);
      assert.equal(await page.locator('.your-nine-at-bat').textContent(), 'At bat 2 of 9',
      'Reload must preserve advancement to the exact next at-bat');
      assert.equal(await page.locator('.your-nine-stat-row th[aria-label^="At-bat 1:"]').count(), 1,
        'Reload must preserve the earlier terminal result');
      assert.equal(await page.locator('.revealed-hint').count(), 0,
        'Reload must not expose prior at-bat hints on the next player');

      // Complete the remaining eight at-bats using only real signed Daily
      // give-up/resolve transitions. The browser may display revealed answers,
      // but this runner never reads or logs them, or any signed credentials.
      // Count requests only. The loopback fixture need not have a statistics provider.
      const resultReads = [];
      const isPair = request => {
        const url = new URL(request.url());
        return url.pathname === '/api/daily/comparison/at-bat'
          && url.searchParams.get('pitch') === 'all' && url.searchParams.get('include') === 'completed';
      };
      page.on('request', request => {
        if (isPair(request)) resultReads.push('paired');
        if (new URL(request.url()).pathname === '/api/daily/comparison/completed') resultReads.push('separate');
      });
      for (let atBat = 2; atBat <= 9; atBat++) {
        await page.getByText(`At bat ${atBat} of 9`, {exact:true}).waitFor({ timeout: 15_000 });
        await assertHintDepth(page, 0);
        if (atBat === 2) {
          const maskedHeight = (await page.locator('.refined-clue').boundingBox()).height;
          // Keep the ordinary reserved-height contract, but distinguish
          // intrinsic long career clues from gratuitous layout shifts.
          // Geometry only: never log clue strings or signed state.
          const readTiles = () => page.locator('.refined-clue .hint-slot').evaluateAll(tiles =>
            tiles.map(tile => {
              const rect = tile.getBoundingClientRect();
              const style = getComputedStyle(tile);
              const label = tile.querySelector('.hint-label');
              const content = tile.querySelector('.hint-slot-content');
              const px = value => parseFloat(value) || 0;
              const required = label.getBoundingClientRect().height + content.getBoundingClientRect().height
                + px(style.rowGap) + px(style.paddingTop) + px(style.paddingBottom)
                + px(style.borderTopWidth) + px(style.borderBottomWidth);
              return { top: rect.top, height: rect.height, required,
                fits: content.scrollHeight <= content.clientHeight + 1
                  && content.scrollWidth <= content.clientWidth + 1
                  && [...content.querySelectorAll('.hint-value, .hint-stat-tile, dt, dd')]
                    .every(e => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1) };
            }));
          const maskedTiles = await readTiles();
          for (let n = 1; n <= 4; n++) {
            await page.getByRole('button', { name: 'Reveal hint', exact: true }).click();
            await assertHintDepth(page, n);
            assert.equal(await page.locator('.refined-clue .revealed-hint').count(), n,
              'Only earned values are shown in the permanent categories');
          }
          assert.ok(await page.getByRole('button', {name:'All Hints Revealed',exact:true}).isDisabled());
          const revealedHeight = (await page.locator('.refined-clue').boundingBox()).height;
          const earnedTiles = await readTiles();
          assert.equal(earnedTiles.length, maskedTiles.length);
          const rows = [];
          for (const [i, tile] of maskedTiles.entries()) {
            const existing = rows.find(row => Math.abs(row.top - tile.top) <= 1);
            if (existing) existing.indices.push(i);
            else rows.push({ top: tile.top, indices: [i] });
          }
          let requiredGrowth = 0;
          for (const row of rows) {
            const reserved = Math.max(...row.indices.map(i => maskedTiles[i].height));
            const intrinsic = Math.max(...row.indices.map(i => earnedTiles[i].required));
            const expected = Math.max(reserved, intrinsic);
            requiredGrowth += expected - reserved;
            for (const i of row.indices) {
              assert.ok(earnedTiles[i].fits, 'Revealed hint must not clip or overflow');
              assert.ok(Math.abs(earnedTiles[i].height - expected) <= 2,
                'Ordinary hint tiles retain height; long hints expand only as required: '
                + JSON.stringify({ slot: i, reserved, intrinsic, actual: earnedTiles[i].height }));
            }
          }
          assert.ok(Math.abs(revealedHeight - maskedHeight - requiredGrowth) <= 2 * rows.length,
            'Clue height may grow only for intrinsic long hint content: '
            + JSON.stringify({ maskedHeight, revealedHeight, requiredGrowth }));
          const statHint = page.locator('.revealed-hint').filter({ has: page.locator('.hint-label', { hasText: /^Stats$/ }) });
          assert.equal(await statHint.count(), 1, 'Fourth earned clue is Stats');
          assert.ok(await statHint.locator('.hint-stat-tile').count() > 0
            || await statHint.locator('.hint-value').count() === 1, 'Render authorized stats or verbatim fallback');
          const initialViewport=page.viewportSize();
          for (const width of [320,390,430,768,1280]) {
            await page.setViewportSize({width,height:700});
            const layout=await page.evaluate(()=>{
              const card=document.querySelector('.refined-clue');
              const initials=card.querySelector('.initials-block').getBoundingClientRect();
              const hints=card.querySelector('.hint-list').getBoundingClientRect();
              const guess=document.querySelector('.refined-guess-bar').getBoundingClientRect();
              return {fits:document.documentElement.scrollWidth<=innerWidth+1,
                separated:initials.bottom<=hints.top+1,
                centered:Math.abs((initials.left+initials.right)-(hints.left+hints.right))<=2,
                hintsFit:[...card.querySelectorAll('.hint-value')].every(e=>e.scrollWidth<=e.clientWidth+1),
                statsFit:[...card.querySelectorAll('.hint-stat-tile')].every(e=>e.scrollWidth<=e.clientWidth+1),
                guessBelow:guess.top>=card.getBoundingClientRect().bottom};
            });
            assert.ok(layout.fits&&layout.separated&&layout.centered&&layout.hintsFit&&layout.statsFit&&layout.guessBelow,'all earned hints stay readable at '+width);
          }
          if(initialViewport) await page.setViewportSize(initialViewport);
        }
        const terminalResponse = page.waitForResponse(response =>
          new URL(response.url()).pathname === '/api/daily/resolve'
            && response.request().method() === 'POST', { timeout: 15_000 });
        await page.getByRole('button', { name: 'Give up', exact: true }).click();
        await page.getByRole('button', { name: 'Yes, give up', exact: true }).click();
        assert.equal((await terminalResponse).status(), 200,
          `At-bat ${atBat} must receive authoritative signed terminal admission`);
        await page.getByRole('button', {
          name: atBat === 9 ? 'View Results' : 'Next At Bat', exact: true,
        }).click();
        if (atBat < 9) {
          await page.getByText(`At bat ${atBat + 1} of 9`, {exact:true}).waitFor({ timeout: 15_000 });
          assert.equal(await page.locator(`.your-nine-stat-row th[aria-label^="At-bat ${atBat}:"]`).count(), 1,
          'The resolved at-bat must not be lost when advancing');
        }
      }
      const resultSummary = page.getByRole('region', {name:'Summary', exact:true});
      await resultSummary.waitFor({ timeout: 15_000 });
      assert.equal(await page.getByText('Game recovery', { exact: true }).count(), 0, 'No completed-game reset');
      const completedNine = page.getByRole('region', { name: 'Your results' });
      const completedToggle = completedNine.getByRole('button', {name:'Your results', exact:true});
      assert.equal(await completedToggle.getAttribute('aria-expanded'),'false');
      await completedToggle.click();
      const boxScore=completedNine.getByRole('table',{name:'At-bat scores'});
      await boxScore.waitFor();
      assert.equal(await boxScore.locator('tbody tr').count(), 9,
        'A finished Daily must display every resolved at-bat row');
      assert.equal(await completedNine.locator('.your-nine-ab').count(),0,'Batting order needs no duplicate numbering');
      await completedNine.getByRole('region',{name:'Final score distribution',exact:true}).waitFor();
      assert.equal(await page.getByRole('region',{name:'At-Bat Score Distribution',exact:true}).count(),0);
      const finishedPoints = await resultSummary.locator('.completed-comparison-score').textContent();
      assert.ok(finishedPoints && Number.isFinite(Number(finishedPoints)),
        'The finished Daily must display an authoritative points total');
      assert.equal(await resultSummary.locator('.completed-comparison-tile').count(),3);
      assert.equal(await resultSummary.locator('.completed-comparison-points-unit').isVisible(),false,
        'Final Score displays only the numeric value');
      assert.equal(await resultSummary.locator('.completed-comparison-average-status').count(),0);
      assert.deepEqual(await boxScore.locator('thead th').allTextContents(),['Player','PTS','AVG','PCT']);
      assert.equal(await boxScore.getByRole('button').count(),0,'No interactive player rows');
      assert.equal(await completedNine.locator('.your-nine-track,.your-nine-average-marker,.your-nine-distribution').count(),0);
      const maskedInitials=await boxScore.locator('tbody th').allTextContents();
      const originalMetrics=await boxScore.locator('tbody td').allTextContents();
      assert.ok(maskedInitials.every(s=>s.length>0),'All completed initials present');
      assert.equal(await boxScore.locator('.your-nine-answer').count(),0);
      const revealToggle = completedNine.getByRole('switch',{name:'Reveal players'});
      assert.equal(await completedNine.locator('.your-nine-answer').count(),0);
      await revealToggle.click();
      assert.ok(await completedNine.locator('.your-nine-answer').count()>0,'Reveal authorized completed names');
      assert.deepEqual(await boxScore.locator('tbody td').allTextContents(),originalMetrics,'Reveal preserves results');
      const resultViewport=page.viewportSize();
      for (const width of [320,375,390,430,768,1280]) {
        await page.setViewportSize({width,height:844});
        const layout=await page.evaluate(()=>{
          const shell=document.querySelector('.game-shell-completed-refined');
          const cards=[...shell.querySelectorAll('.completed-comparison-tile')];
          const table=shell.querySelector('.your-nine-stat-sheet');
          const headers=[...table.querySelectorAll('thead th')];
          const rows=[...table.querySelectorAll('tbody tr')];
          const histogram=shell.querySelector('.your-nine-completed .score-distribution-panel');
          return document.documentElement.scrollWidth<=innerWidth+1
            && cards.length===3&&cards.every(e=>e.scrollWidth<=e.clientWidth+1&&getComputedStyle(e).borderTopWidth==='0px')
            && table.scrollWidth<=table.clientWidth+2&&headers.length===4
            && rows.length===9&&rows.every(e=>{
              const cells=[...e.cells];
              return cells.length===4&&cells.every((cell,i)=>{
                const r=cell.getBoundingClientRect(),h=headers[i].getBoundingClientRect();
                return r.width>0&&cell.scrollWidth<=cell.clientWidth+1
                  && Math.abs(r.left-h.left)<=1&&Math.abs(r.right-h.right)<=1;
              });
            })
            && histogram.getBoundingClientRect().top>=rows.at(-1).getBoundingClientRect().bottom
            && getComputedStyle(histogram).backgroundColor==='rgb(232, 236, 225)';
        });
        assert.ok(layout,'Completed rows, revealed names, summary and histogram fit at '+width);
      }
      if(resultViewport) await page.setViewportSize(resultViewport);
      await revealToggle.click();
      assert.deepEqual(await boxScore.locator('tbody th').allTextContents(),maskedInitials,'Hide restores initials');
      assert.equal(await boxScore.locator('.your-nine-answer').count(),0);
      const shareSection=page.getByRole('region',{name:'Share Result',exact:true});
      assert.equal(await shareSection.getByRole('button',{name:'Share Result',exact:true}).count(),0,
        'Share is permanently visible without a disclosure');
      assert.equal(await shareSection.getByRole('heading',{name:'Share Result',exact:true}).count(),1);
      const shareCopy=shareSection.getByRole('button',{name:'Copy',exact:true});
      await shareCopy.waitFor();
      assert.ok(await shareSection.locator('.share-text').isVisible(),'Share text is visible immediately');
      const shareText=await shareSection.locator('.share-text').textContent();
      const completedSpacing=await page.evaluate(()=>{
        const band=document.querySelector('.daily-gameplay-header-refined').getBoundingClientRect();
        const metrics=document.querySelector('.refined-results-summary .completed-comparison-metrics').getBoundingClientRect();
        const summary=document.querySelector('.refined-results-summary').getBoundingClientRect();
        const comparison=document.querySelector('.refined-results-summary .completed-comparison').getBoundingClientRect();
        return {above:metrics.top-band.bottom,below:summary.bottom-comparison.bottom};
      });
      assert.ok(Math.abs(completedSpacing.above-14)<=2&&Math.abs(completedSpacing.below-14)<=2,
        'Completed score tiles retain the same 14px spacing as gameplay status');
      assert.ok(shareText&&!shareText.includes(authorizedTerminalPlayer.displayName),'Share stays spoiler-free');
      const published = await page.locator('.compact-puzzle-meta time').innerText();
      const gameTitle = await page.locator('.compact-puzzle-identity h1').innerText();
      const firstLine = shareText.split('\n')[0];
      assert.ok(firstLine.startsWith(gameTitle + (gameTitle === 'Daily Nine' ? ' #' : ' · '))
        && firstLine.endsWith(' · ' + published), 'Copy must use the visible primary and its publication date');
      assert.equal(await resultSummary.getByRole('heading',{name:'Summary',exact:true}).count(),0,
        'No visible redundant Summary heading; labeled region remains');
      // Expanded share text contains a long, unbroken archive URL. It may scroll
      // inside its own pre, but must never widen the results grid or displace Copy.
      for (const width of [320,375,390,430,768,1280]) {
        await page.setViewportSize({width,height:844});
        const shareFits=await page.evaluate(()=>{
          const shell=document.querySelector('.game-shell-completed-refined');
          const region=shell.querySelector('[aria-label="Share Result"]');
          const card=region.querySelector('.share-card');
          const pre=card.querySelector('.share-text');
          const panel=card.querySelector('.share-card-panel');
          const copy=panel.querySelector('.share-copy-inline');
          const lead=pre.querySelector('.share-text-lead');
          const copyRect=copy.getBoundingClientRect(),preRect=pre.getBoundingClientRect(),leadRect=lead.getBoundingClientRect();
          const section=shell.querySelector('.refined-results-summary');
          const inside=(child,parent)=>{
            const c=child.getBoundingClientRect(),p=parent.getBoundingClientRect();
            return c.width>0&&c.left>=p.left-1&&c.right<=p.right+1;
          };
          return document.documentElement.scrollWidth<=innerWidth+1
            && inside(region,shell)&&inside(card,region)&&inside(pre,card)&&inside(copy,panel)
            && Math.abs(card.getBoundingClientRect().right-section.getBoundingClientRect().right)<=1
            && Math.abs(preRect.left-card.getBoundingClientRect().left)<=1
            && Math.abs(preRect.right-card.getBoundingClientRect().right)<=1
            && copyRect.top>=preRect.top&&copyRect.bottom<=preRect.bottom
            && copyRect.width>=44&&copyRect.height>=44&&leadRect.right<=copyRect.left
            && card.querySelector('.share-copy-status').getBoundingClientRect().height<=1
            && getComputedStyle(pre).overflowX==='auto';
        });
        assert.ok(shareFits,'Always-visible share panel and inline Copy stay in the results column at '+width);
      }
      if(resultViewport) await page.setViewportSize(resultViewport);
      assert.equal(await shareSection.locator('.share-text').textContent(),shareText,
        'Responsive containment preserves the full share text');
      // Mock the browser clipboard locally, never submit or print share content.
      await page.evaluate(()=>{
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
          writeText:async text=>{window.__qaShareCopied=text;}
        }});
      });
      await shareCopy.focus();
      await page.keyboard.press('Enter');
      await shareSection.getByRole('button',{name:'Copied!',exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>window.__qaShareCopied),shareText,'Copy preserves exact spoiler-free payload');
      assert.ok(await shareSection.getByRole('status').getByText('Result copied. No answers included.').isVisible());
      await page.evaluate(()=>{
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
          writeText:async()=>{throw new Error('QA clipboard denied');}
        }});
      });
      await shareSection.getByRole('button',{name:'Copied!',exact:true}).click();
      await shareSection.getByText('Could not copy. Select the text above to copy it manually.').waitFor();
      assert.equal(await shareSection.locator('.share-text').textContent(),shareText);
      await page.evaluate(()=>{delete navigator.clipboard;delete window.__qaShareCopied;});
      // Final local persistence is independent of any hosted scoring backend.
      // Never print stored game state: it may contain signed checkpoints.
      await page.waitForFunction(() => {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key?.startsWith('initial-baseball:daily:')) continue;
          try {
            const saved = JSON.parse(localStorage.getItem(key) ?? '');
            if (saved?.currentPitchIndex === 9
              && saved?.gameState?.completedAtBats?.length === 9
              && saved?.gameState?.status === 'completed') return true;
          } catch { /* Ignore unrelated or corrupted local keys. */ }
        }
        return false;
      }, null, { timeout: 10_000 });
      assert.deepEqual(resultReads, ['paired'], 'One paired comparison on terminal reveal and finish');
      await Promise.all([
        page.waitForRequest(isPair, { timeout: 15_000 }),
        page.reload({ waitUntil: 'domcontentloaded' }),
      ]);
      await assertTutorialSeen(page);
      await resultSummary.waitFor({ timeout: 15_000 });
      await completedToggle.waitFor();
      assert.equal(await completedToggle.getAttribute('aria-expanded'),'false');
      await completedToggle.click();
      await boxScore.waitFor();
      assert.equal(await boxScore.locator('tbody tr').count(), 9,
        'Reload must retain all nine resolved at-bat rows');
      assert.equal(await resultSummary.locator('.completed-comparison-score').textContent(),
        finishedPoints, 'Reload must preserve the exact completed points total');
      assert.equal(await page.locator('.your-nine-refined .your-nine-at-bat').count(),
        0, 'Completed Daily must not reopen an unfinished at-bat after reload');

      assert.deepEqual(resultReads, ['paired', 'paired'], 'One more paired comparison on reopen');

      // A separate, empty browser context verifies a real correct answer using
      // ONLY a prior server-authorized terminal reveal (never hidden source data).
      assert.ok(authorizedTerminalPlayer, 'Signed K must contain a public terminal player');
      const correctContext = await browser.newContext({ viewport, serviceWorkers: 'block' });
      correctContext.setDefaultTimeout(10_000);
      correctContext.setDefaultNavigationTimeout(20_000);
      try {
        await correctContext.route('**/*', route => {
          const url = new URL(route.request().url());
          return url.origin === base ? route.continue() : route.abort();
        });
        const correctPage = await correctContext.newPage();
        let jsErrors = 0;
        correctPage.on('pageerror', () => { jsErrors++; });
        assert.equal((await correctPage.goto(base + '/', { waitUntil: 'domcontentloaded' }))?.status(),
          200, 'Independent Daily session must load');
        await correctPage.getByRole('button', { name: 'Got it', exact: true }).click();
        await assertHintDepth(correctPage, 0);
        assert.ok((await correctPage.locator('.initials-value').textContent()) === beforeInitials,
          'Second isolated session must begin on the same immutable player');
        const freshSearch = correctPage.waitForResponse(response =>
          new URL(response.url()).pathname === '/api/players/search'
            && response.request().method() === 'GET', { timeout: 15_000 });
        await correctPage.getByLabel('Guess the player', { exact: true })
          .fill(authorizedTerminalPlayer.displayName);
        const candidateResponse = await freshSearch;
        assert.equal(candidateResponse.status(), 200, 'Public canonical search must succeed');
        const candidates = (await candidateResponse.json())?.results;
        const index = Array.isArray(candidates) ? candidates.slice(0, 5)
          .findIndex(x => x?.playerId === authorizedTerminalPlayer.playerId) : -1;
        assert.ok(index >= 0, 'The already-revealed public player must appear in search');
        await correctPage.getByRole('list', { name: 'Matching players', exact: true })
          .getByRole('button').nth(index).click();
        const signedCorrect = correctPage.waitForResponse(response =>
          new URL(response.url()).pathname === '/api/daily/resolve'
            && response.request().method() === 'POST', { timeout: 15_000 });
        await correctPage.getByRole('button', { name: 'Submit Guess', exact: true }).click();
        const correctResponse = await signedCorrect;
        assert.equal(correctResponse.status(), 200, 'Real signed correct guess must succeed');
        const correct = await correctResponse.json();
        assert.equal(correct?.result?.kind, 'correct', 'Correct guess must resolve correctly');
        assert.equal(correct?.result?.outcome, 'HR', 'Zero hints must yield a home run');
        assert.ok(correct?.reveal?.playerId === authorizedTerminalPlayer.playerId,
          'Signed correct result must match the previously authorized terminal player');
        await correctPage.getByRole('button', { name: 'Next At Bat', exact: true }).click();
        await correctPage.getByText('At bat 2 of 9', {exact:true})
          .waitFor({ timeout: 15_000 });
        await correctPage.getByRole('img', { name: '0 of 3 strikes', exact: true }).waitFor();
        await correctPage.waitForFunction(() => {
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key?.startsWith('initial-baseball:daily:')) continue;
            try {
              const saved = JSON.parse(localStorage.getItem(key) ?? '');
              if (saved?.currentPitchIndex === 1 && saved?.gameState?.completedAtBats?.length === 1
                && saved.gameState.completedAtBats[0]?.resolution === 'correct'
                && saved.gameState.completedAtBats[0]?.wrongGuesses === 0
                && saved.gameState.completedAtBats[0]?.outcome === 'HR') return true;
            } catch { /* No secret logging. */ }
          }
          return false;
        }, null, { timeout: 10_000 });
        assert.equal(jsErrors, 0, 'Fresh correct-guess context must remain error-free');
      } finally { await correctContext.close(); }

      // Both identity flags remain OFF, including when a later source PR adds
      // GET/POST routes. No signed browser cookie or private DB is available.
      const challenge = 'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
      const displayUrl = base + '/api/custom-lineup/challenges/' + challenge
        + '/completion/display';
      const hiddenGet = await context.request.get(displayUrl, { timeout: 15_000 });
      assert.equal(hiddenGet.status(), 404, 'Completion display GET must remain default-OFF');
      const hiddenPost = await context.request.post(displayUrl, {
        data: { mode: 'named', displayName: 'QA Guest' },
        headers: { origin: base }, timeout: 15_000,
      });
      assert.equal(hiddenPost.status(), 404, 'Completion display POST must remain default-OFF');

      for (const path of ['/create', '/account']) {
        const response = await context.request.get(base + path, { timeout: 15_000 });
        assert.equal(response.status(), 404, path + ' must remain default-OFF');
      }
      const classic = await context.request.get(base + '/classic', { maxRedirects: 0, timeout: 15_000 });
      assert.ok([307, 308].includes(classic.status()),
        'Disabled Classic must redirect rather than become another game');
      assert.equal(new URL(classic.headers().location, base).pathname, '/');
      assert.deepEqual(pageErrors, [], 'No uncaught JavaScript errors during navigation');
    } finally {
      await context.close();
    }
  }
  await verifyWebKitOpening(webkit, base, assertTutorialSeen);
  console.log('PASS Daily initial tutorial: deferred reads, dismissal and focus in Chromium and WebKit');
  console.log('PASS default-OFF native Chromium: Daily real three-strike K plus fresh-context correct HR, nine completed at-bats, default-OFF routes, mobile/desktop viewports');
  console.log('Hosted Supabase, scoring, OAuth and physical-device acceptance are NOT established.');
} finally {
  await browser?.close();
  stop(child);
}

// Isolated mounted UI, separate from the real default-OFF checks above.
const { verifyForegroundTaps } = await import('./qa-foreground-taps.mjs');
await verifyForegroundTaps([chromium, webkit]);
