// Trusted main only. Use the guarded contexts and the admitted pair. Never
// print browser errors, identities, payloads, answers, clipboard data or URLs.
import assert from 'node:assert/strict';
import { ORIGIN, assertQaDay } from './qa-hosted-account-guard.mjs';
import { RESOLVE, RESUME, active, dismissFirstDailyTutorial, gameResponse, gameplayStageReporter,
  next, resolved, statePath, terminalResult, verifyProgressList, visibleResume,
  waitForCompletedContext } from './qa-hosted-gameplay.mjs';

const timeout = 25000;
const primary = game => game.kind === 'primary';
const namedBase = game => '/api/daily/editions/' + game.puzzleId + '/competitive/';
const replay = game => primary(game) ? '/archive/original/' + game.puzzleDate + '/' + game.puzzleId : game.href;
const selection = game => '/results?dailyPuzzleId=' + game.puzzleId + '&date=' + game.puzzleDate
  + '&puzzleNumber=' + game.puzzleNumber;
const historical = game => primary(game) && game.puzzleDate < '2027-01-04';
const title = game => historical(game) ? 'Daily Nine #' + game.puzzleNumber : game.title;
const dateLabel = game => new Intl.DateTimeFormat('en-US', {
  month: game.puzzleDate < '2027-01-04' ? 'numeric' : 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
}).format(new Date(game.puzzleDate));

// Use deliberately different local hint depths. A swapped transcript must
// fail even when both games have identical rosters and zero-point scores.
const hints = game => primary(game) ? 1 : 2;
function verifyFacts(facts, game, count) {
  assert.ok(Array.isArray(facts) && facts.length === count && facts.every((fact, i) =>
    fact?.pitchNumber === i + 1 && fact.outcome === 'K' && fact.resolution === 'give_up'
    && fact.wrongGuesses === 0 && fact.hintsRevealed === (i ? 0 : hints(game))), 'Wrong game transcript');
}

export function verifyNamedScorecard(card, game, completedCount) {
  assert.ok(game.kind === 'ranked' && [0, 1, 9].includes(completedCount)
    && card?.puzzle?.id === game.puzzleId && card.puzzle.puzzleDate === game.puzzleDate
    && card.puzzle.puzzleNumber === game.puzzleNumber && card.rulesetVersion === 'points-v4'
    && card.revision === completedCount, 'Wrong named scorecard');
  verifyFacts(card.atBats, game, completedCount);
  assert.ok(completedCount === 9
    ? card.status === 'completed' && card.summary?.points === 0 && card.summary.strikeouts === 9
    : card.status === 'active' && card.hintBundle?.pitchNumber === completedCount + 1
      && card.hintBundle.revealedCount === 0, 'Wrong named progress');
}

export function verifyTodayShare(text, game) {
  const lines = text.split('\n');
  assert.ok(lines.length === 17 && lines[0] === title(game) + ' · ' + dateLabel(game)
    && lines[1] === 'by Initial Baseball' && !lines[2] && !lines[4] && !lines[15]
    && /^0 PTS(?: • AVG \d+\.\d)?(?: • \d{1,3}(?:st|nd|rd|th) Percentile)?$/.test(lines[3])
    && /^ *SCORE +AVG +Percentile$/.test(lines[5])
    && lines.slice(6, 15).every(line => /^[\p{Lu}0-9]{1,6}: +0 +(?:—|\d+\.\d) +(?:—|\d{1,3}(?:st|nd|rd|th))$/u.test(line))
    && lines[16] === ORIGIN + replay(game), 'Wrong share card');
}

async function follow(page, link, path) {
  assert.ok(await link.getAttribute('href') === path, 'Unexpected journey destination');
  await link.click({ timeout });
  await page.waitForURL(url => url.href === ORIGIN + path, { timeout, waitUntil: 'domcontentloaded' });
}

// 0 = Play, 1 or 2 = current batter, 9 = completed. Never interpret an
// absent badge by itself as a verified zero. Check both actions and hrefs.
async function menu(page, pair, state, wait, justFinished = null) {
  const games = [pair.primary, pair.named];
  const count = games.filter(game => state[game.kind] !== 9).length;
  const badge = page.locator('.today-trigger > span');
  const more = page.locator('.today-footer > button.today-more');
  if (count) await badge.waitFor({ timeout });
  const opener = justFinished && count ? more : page.locator('button.today-trigger');
  await opener.click({ timeout });
  const panel = page.getByRole('dialog', { name: 'Today’s lineups', exact: true });
  const links = panel.getByRole('link');
  await links.nth(1).waitFor({ timeout });
  await wait(async () => {
    const rows = await links.evaluateAll(nodes => nodes.map(a => ({
      title: a.querySelector('span')?.firstChild?.textContent,
      detail: a.querySelector('small')?.innerText,
      action: a.querySelector('b')?.innerText.trim(), href: a.getAttribute('href'),
    })));
    return rows.length === 2 && games.every((game, i) => {
      const row = rows[i], at = state[game.kind], done = at === 9;
      // The open scorecard can precede the account list refresh. On a
      // subsequent page both recorded results must link to exact selections.
      return row.title === game.title && row.action === (done ? 'Results' : at ? 'Resume' : 'Play') + ' ›'
        && (row.href === (done ? selection(game) : game.href) || (game === justFinished && row.href === game.href))
        && (!at || done || row.detail?.endsWith('At bat ' + at + ' of 9'));
    });
  });
  assert.ok(await panel.locator('time').getAttribute('datetime') === pair.primary.puzzleDate
    && await panel.getByRole('status').count() === 0, 'Unreadable Today menu');
  assert.ok(count ? await badge.isVisible() && await badge.innerText() === String(count)
    && await badge.getAttribute('aria-label') === count + ' unfinished' : await badge.count() === 0,
  'Wrong unfinished count');
  assert.ok(await more.count() === (justFinished && count ? 1 : 0), 'Unexpected postgame action');
  return game => links.nth(primary(game) ? 0 : 1);
}

async function namedOpen(page, link, game, at) {
  const base = ORIGIN + namedBase(game), events = [];
  function observe(response) {
    if (response.request().method() === 'POST' && response.url().startsWith(base)) {
      events.push(response.url().slice(base.length) + '-' + response.status());
    }
  }
  page.on('response', observe);
  try {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url() === base + 'scorecard' && r.request().method() === 'POST'
        && r.status() === 200, { timeout }),
      follow(page, link, at === 9 ? replay(game) : game.href),
    ]);
    assert.ok(events.join(',') === (at === 0 ? 'scorecard-403,bootstrap-428,bootstrap-200,scorecard-200'
      : 'scorecard-200'), 'Unexpected named browser admission');
    verifyNamedScorecard(await response.json(), game, at === 9 ? 9 : at === 2 ? 1 : 0);
    const main = page.locator('main[data-featured-admission="named"][data-featured-play-mode="ranked"]');
    assert.ok(await main.getAttribute('data-featured-puzzle-id') === game.puzzleId
      && await main.getAttribute('data-featured-puzzle-date') === game.puzzleDate, 'Wrong named admission');
  } finally { page.off('response', observe); }
}

function verifyPrimary(context, game, owner, attempt) {
  const value = context.result;
  assert.ok(context.accountId === owner && value?.lineupId === game.puzzleId && value.lineupDate === game.puzzleDate
    && value.lineupNumber === game.puzzleNumber && value.rulesetVersion === 'points-v4'
    && value.resultKey === 'primary_signed:primary-signed-' + attempt
    && value.populationAdmitted === true && value.points === 0 && value.strikeouts === 9, 'Wrong account result');
  verifyFacts(value.atBats, game, 9);
}

async function primaryOpen(page, link, game, at, owner, attempt) {
  const [response, resume] = await Promise.all([
    page.waitForResponse(r => r.url() === ORIGIN + statePath(game.puzzleId) && r.request().method() === 'GET', { timeout }),
    at === 9 ? null : gameResponse(page, RESUME),
    follow(page, link, at === 9 ? replay(game) : game.href),
  ]);
  assert.ok(response.status() === 200, 'Missing primary context');
  const context = await response.json();
  if (at === 9) return verifyPrimary(context, game, owner, attempt);
  assert.ok(context.accountId === owner && context.primaryContinuityEnabled === true && context.result === null
    && resume.status() === 200, 'Wrong primary owner or continuity');
  const restored = await resume.json();
  assert.ok(restored.lineupId === game.puzzleId, 'Wrong primary puzzle');
  if (at === 2) {
    assert.ok(context.primaryCheckpoint?.attemptId === attempt && restored.attemptId === attempt
      && restored.kind === 'active' && restored.revision === 1, 'Wrong primary attempt');
    verifyFacts(restored.completedAtBats, game, 1);
  } else assert.ok(!context.primaryCheckpoint && restored.kind === 'missing', 'Unexpected previous attempt');
}

async function identity(page, game) {
  const heading = page.locator('.compact-puzzle-identity');
  await heading.waitFor({ timeout });
  assert.ok((await heading.locator('h1').innerText()).trim() === (historical(game) ? 'Daily Nine' : game.title)
    && await heading.locator('time').getAttribute('datetime') === game.puzzleDate
    && await heading.locator('time').innerText() === dateLabel(game), 'Wrong gameplay heading');
}

const revealed = page => page.locator('.revealed-hint:visible');
async function localHints(page, game, wait) {
  let request = false;
  const listen = r => { if (r.method() === 'POST' && r.url().startsWith(ORIGIN + '/api/daily/')) request = true; };
  page.on('request', listen);
  try {
    assert.ok(await revealed(page).count() === 0, 'Unexpected previous hints');
    for (let i = 1; i <= hints(game); i++) {
      await page.getByRole('button', { name: 'Reveal hint', exact: true }).click({ timeout });
      await wait(async () => await revealed(page).count() === i);
    }
    await page.waitForTimeout(150);
    assert.ok(!request, 'Hint triggered gameplay request');
  } finally { page.off('request', listen); }
}

async function scorecard(page, game) {
  const score = page.getByRole('region', { name: 'Summary', exact: true }).locator('.completed-comparison-score');
  await score.waitFor({ timeout });
  assert.ok(await score.innerText() === '0', 'Wrong displayed score');
  const share = page.getByRole('region', { name: 'Share Result', exact: true });
  const text = share.locator('.share-text');
  await text.waitFor({ timeout });
  const rendered = await text.textContent();
  verifyTodayShare(rendered, game);
  const initials = await page.locator('.your-nine-completed .your-nine-stat-sheet tbody th').allTextContents();
  assert.ok(initials.length === 9 && initials.every((name, i) => rendered.split('\n')[6 + i].startsWith(name + ':')),
    'Share does not match the masked scorecard');
  await share.getByRole('button', { name: 'Copy', exact: true }).click({ trial: true, timeout });
}

async function playOrder({ request, pair, context, login, navigate, wait, binding, json, setStage }, first, second, email, owners) {
  const report = gameplayStageReporter(setStage);
  const stage = label => report((primary(first) ? 'Primary first ' : 'Named first ') + label);
  stage('binding and isolated accounts');
  assertQaDay(request); await binding();
  const device = await context(primary(first)), other = await context(!primary(first));
  try {
    const owner = await login(device, email);
    assert.ok(owner && !owners.has(owner) && await login(other, email) === owner, 'Wrong synthetic owner');
    owners.add(owner);
    const page = await device.newPage(), viewer = await other.newPage();
    const readAccount = () => json(other, statePath(pair.primary.puzzleId), owner);
    const readProgress = () => json(other, '/api/account/results/discover', owner);
    const state = { primary: 0, ranked: 0 };
    let attempt, justFinished = null;
    const open = async game => {
      const link = (await menu(page, pair, state, wait, justFinished))(game);
      justFinished = null;
      const at = state[game.kind];
      if (at === 9) {
        await follow(page, link, selection(game));
        const row = page.locator('details.my-result[open]');
        await row.waitFor({ timeout });
        const status = await row.locator('.my-result-status').innerText();
        assert.ok(await row.locator('summary strong').innerText() === title(game)
          && await row.locator('summary time').getAttribute('datetime') === game.puzzleDate
          && await row.locator('tbody tr:visible').count() === 9
          && (primary(game) ? status === 'Saved to your account' : status.endsWith('Saved on this device')),
        'Wrong selected result');
      }
      const destination = at === 9 ? page.getByRole('link', { name: 'Open scorecard', exact: true }) : link;
      if (primary(game)) await primaryOpen(page, destination, game, at, owner, attempt);
      else await namedOpen(page, destination, game, at);
      await identity(page, game);
      if (at === 9) return scorecard(page, game);
      if (at === 0 && game === first) await dismissFirstDailyTutorial(page);
      await active(page, at || 1, 9, wait);
      assert.ok(await revealed(page).count() === (at === 1 ? hints(game) : 0), 'Wrong restored hint depth');
    };
    async function advance(game, pitch) {
      assertQaDay(request);
      const result = terminalResult(await resolved(page, primary(game) ? RESOLVE : namedBase(game) + 'resolve', []));
      assert.ok(result.outcome === 'K' && result.revealedCount === (pitch === 1 ? hints(game) : 0), 'Wrong reveal');
      await next(page).click({ timeout });
      if (pitch < 9) await active(page, pitch + 1, 9, wait);
    }

    stage('fresh My Games and Today');
    await navigate(page, '/results');
    for (const game of [first, second]) {
      stage(primary(game) ? 'primary local hint' : 'named local hints');
      await open(game); await localHints(page, game, wait);
      state[game.kind] = 1;
    }
    verifyProgressList(await readProgress(), owner);
    for (const game of [first, second]) {
      stage(primary(game) ? 'primary hint restoration and first action' : 'named hint restoration and first action');
      await open(game); await advance(game, 1);
      state[game.kind] = 2;
    }
    stage('only primary progress on another device');
    const saved = await readAccount();
    assert.ok(saved.accountId === owner && saved.primaryCheckpoint?.kind === 'active'
      && saved.primaryCheckpoint.revision === 1 && saved.primaryCheckpoint.attemptId, 'Missing primary checkpoint');
    attempt = saved.primaryCheckpoint.attemptId;
    verifyProgressList(await readProgress(), owner, { id: pair.primary.puzzleId, date: request.date, at: 2, total: 9 });
    await navigate(viewer, '/results');
    await visibleResume(viewer, pair.primary.href, 9, { date: request.date });
    await menu(viewer, pair, { primary: 2, ranked: 0 }, wait);
    await viewer.keyboard.press('Escape');

    for (const game of [first, second]) {
      stage(game === first ? 'resume first game' : 'More of today’s lineups resumes second game');
      await open(game);
      stage(primary(game) ? 'primary completion and share' : 'named completion and share');
      for (let pitch = 2; pitch <= 9; pitch++) await advance(game, pitch);
      await scorecard(page, game);
      if (primary(game)) verifyPrimary(await waitForCompletedContext(wait, readAccount), game, owner, attempt);
      state[game.kind] = 9; justFinished = game;
    }
    stage('zero unfinished and two device results');
    await menu(page, pair, state, wait, justFinished);
    await page.keyboard.press('Escape'); justFinished = null;
    await navigate(page, '/results');
    const rows = page.locator('details.my-result');
    await rows.nth(1).waitFor({ timeout });
    assert.ok(await rows.count() === 2 && await page.locator('.games-shelf li,.games-shelf [role=status]').count() === 0,
      'Wrong device history');
    for (const game of [first, second]) {
      stage(primary(game) ? 'return to exact primary scorecard' : 'return to exact named scorecard');
      await open(game);
    }
    stage('only primary completion on another device');
    verifyProgressList(await readProgress(), owner);
    await navigate(viewer, '/results');
    const remote = viewer.locator('ul.games-completed[aria-label="Your account results"] details.my-result');
    await remote.waitFor({ timeout });
    assert.ok(await remote.locator('a').getAttribute('href') === replay(pair.primary)
      && await viewer.locator('.games-shelf li,.games-shelf [role=status]').count() === 0, 'Wrong remote history');
    await menu(viewer, pair, { primary: 9, ranked: 0 }, wait);
    assertQaDay(request); await binding();
  } finally { await Promise.all([device.close(), other.close()]); }
}

export async function runTodayJourney(options) {
  const { request, pair: { primary: main, named }, gameEmails } = options;
  assert.ok(request.mode === 'today-pair' && main.puzzleId === request.lineupId && named.puzzleId === request.namedId
    && main.puzzleDate === request.date && named.puzzleDate === request.date && gameEmails.player !== gameEmails.other,
  'Unexpected Today pair');
  const owners = new Set();
  await playOrder(options, main, named, gameEmails.player, owners);
  await playOrder(options, named, main, gameEmails.other, owners);
}
