import assert from 'node:assert/strict';

const date = '2027-01-04';
const primary = 'daily-' + date + '-editorial-1a2b3c4d';

// Render the real server snapshot first, then let the account origin and
// gameplay Help portal resolve. Use the same isolated server, CSS and route
// shim as the legacy dropdown tests.
const fixture = `
  import { renderToString } from 'react-dom/server.browser';
  import { hydrateRoot } from 'react-dom/client';
  import { PlayerNavigation } from './app/components/PlayerNavigation';
  import { DailyBannerHelp } from './app/components/DailyBannerHelp';
  import { MoreToday, TodayProvider } from './app/components/TodayLineups';
  import { DiscoverResults } from './app/archive/DiscoverResults';

  const params = new URLSearchParams(location.search);
  const checking = params.has('account');
  const app = <TodayProvider origin={checking ? location.origin : null} cutoff={null}>
    <PlayerNavigation compact chooserAvailable archiveAvailable customAvailable
      createAvailable={!params.has('noCreate')} accountOrigin={location.origin} />
    {params.has('help') && <DailyBannerHelp>
      <button className="daily-how-to-trigger">How to play</button>
    </DailyBannerHelp>}
    <input aria-label="Guess" />
    <MoreToday puzzleId="${primary}" day="${date}" />
    {checking && <DiscoverResults origin={location.origin} initiallyGuest={false} cutoff={null}>List</DiscoverResults>}
  </TodayProvider>;
  const root = document.getElementById('root');
  root.innerHTML = renderToString(app);
  window.hydrateNav = () => { hydrateRoot(root, app); };
`;

const widths = [320, 360, 375, 390, 430, 1280];

async function measure(page, width) {
  await page.setViewportSize({ width, height: 844 });
  return page.locator('.player-navigation-compact').evaluate(nav => {
    const links = [...nav.querySelectorAll('a, button:not(.player-navigation-help button)')];
    const help = nav.querySelector('.player-navigation-help');
    const boxes = [...links, help].map(el => el.getBoundingClientRect());
    const current = nav.querySelector('[aria-current]');
    return {
      centers: boxes.map(r => r.left + r.width / 2),
      widths: boxes.map(r => r.width),
      fits: document.documentElement.scrollWidth <= innerWidth &&
        boxes.every((r, i) => r.width >= 44 && r.left >= 0 && r.right <= innerWidth &&
          (i === 0 || r.left >= boxes[i - 1].right)) &&
        links.every(a => a.offsetHeight === 44 && a.scrollWidth <= a.clientWidth),
      underline: current && getComputedStyle(current).borderBottomColor ===
        getComputedStyle(current).color && parseFloat(getComputedStyle(current).borderBottomWidth) > 0
        ? current.matches('button') ? 'Today' : current.textContent : null,
    };
  });
}

export async function checkCompactNavigation({ browser, base, firstPath, build, buildOptions, web }) {
  const bundle = await build({ ...buildOptions, stdin: { contents: fixture, loader: 'jsx', resolveDir: web } });
  const custom = '/custom/custom-lineup-v2-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
  const identity = { puzzleDate: date, puzzleNumber: 253 };
  const rows = [
    { ...identity, puzzleId: primary, title: 'All Eras', kind: 'primary', difficulty: 'Easy' },
    { ...identity, puzzleId: firstPath.split('/').at(-1), title: 'Modern', kind: 'ranked', difficulty: 'Medium' },
  ];
  const unexpected = [];
  const context = await browser.newContext({ serviceWorkers: 'block', hasTouch: true });
  context.setDefaultTimeout(5000);
  try {
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (url.pathname === '/api/daily/today' && route.request().method() === 'GET') {
        return route.fulfill({ json: { date, rows } });
      }
      if (url.pathname.startsWith('/api/')) { unexpected.push(url.pathname); return route.abort(); }
      if (url.pathname === '/fixture.js') {
        return route.fulfill({ contentType: 'application/javascript', body: bundle.outputFiles[0].text });
      }
      return route.continue();
    });
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date(date + 'T12:00:00Z'));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const reference = new Map();
    for (const [path, active] of [
      ['/?help', 'Today'], [firstPath + '?help', 'Today'], [custom, 'Discover'], [custom + '?help', 'Discover'],
      ['/daily/main/' + date, 'Today'], ['/archive/original/' + date + '/' + primary, 'Today'],
      ['/archive', 'Discover'], ['/create', 'Create'], ['/account', 'Account'],
      ['/results', 'Account'], ['/?help&noCreate', 'Today'], ['/archive?noCreate', 'Discover'],
    ]) {
      await page.goto(base + path);
      const withHelp = path.includes('?help');
      const withoutCreate = path.includes('noCreate');
      const nav = page.locator('.player-navigation-compact');
      const before = new Map();
      // The account page itself is withheld until the origin is known.
      if (path === '/account') assert.equal(await nav.count(), 0);
      else {
        assert.equal(await nav.locator('.player-navigation-brand').getAttribute('href'), '/');
        assert.equal(await nav.locator('a[href="/results"]').count(), 1);
        for (const width of widths) before.set(width, await measure(page, width));
      }
      await page.evaluate(() => window.hydrateNav());
      await nav.locator('a[href="/account"]').waitFor();
      if (withHelp) await nav.getByRole('button', { name: 'How to play' }).waitFor();
      const today = nav.getByRole('button', { name: /Today/ });
      await today.waitFor();
      assert.equal(await nav.locator('button').count(), 1 + Number(withHelp));
      assert.deepEqual(await nav.locator('a').allTextContents(), withoutCreate
        ? ['IB', 'Discover', 'Account'] : ['IB', 'Discover', 'Create', 'Account']);
      for (const width of widths) {
        const label = path + ' at ' + width;
        const row = await measure(page, width);
        if (before.has(width)) {
          assert.deepEqual(row.centers, before.get(width).centers, 'hydration shifted ' + label);
          assert.ok(before.get(width).fits, 'server layout ' + label);
        }
        const key = width + '/' + row.centers.length;
        if (!reference.has(key)) reference.set(key, row.centers);
        assert.deepEqual(row.centers, reference.get(key), 'route shifted ' + label);
        assert.ok(row.fits, 'targets and overflow ' + label);
        assert.equal(row.underline, active, 'active underline ' + label);
        assert.equal(row.widths[0], 44);
        assert.equal(row.widths.at(-1), 44);
        const middle = row.widths.slice(1, -1);
        assert.ok(Math.max(...middle) - Math.min(...middle) < 1, 'unequal links ' + label);
        if (withHelp) {
          const button = await nav.getByRole('button', { name: 'How to play' }).boundingBox();
          assert.ok(button.width >= 44 && button.height >= 44, 'Help target ' + label);
        }
      }
      if (path === '/create') {
        // Reproduce a short page growing to a scrollable list and shrinking again.
        for (const width of [1280, 960, 360]) {
          const short = await measure(page, width);
          await page.evaluate(() => { document.body.style.minHeight = '150vh'; });
          const tall = await measure(page, width);
          // The Linux CI runner must actually exercise classic scrollbars.
          // Local systems with overlay scrollbars have no width change to detect.
          if (process.platform === 'linux') {
            assert.ok(await page.evaluate(() => document.documentElement.clientWidth < innerWidth),
              'test needs a classic scrollbar at ' + width);
          }
          assert.deepEqual(tall.centers, short.centers, 'scrollbar shifted the header at ' + width);
          assert.ok(tall.fits);
          await page.evaluate(() => { document.body.style.minHeight = ''; });
          assert.deepEqual(await measure(page, width), short, 'header did not return at ' + width);
        }
      }
      await page.setViewportSize({ width: 320, height: 844 });
      for (const control of await nav.locator('a, button').all()) {
        await page.keyboard.press('Tab');
        assert.ok(await control.evaluate(el => el.matches(':focus-visible') &&
          getComputedStyle(el).outlineStyle !== 'none'), 'keyboard focus ' + path);
      }
      if (path === '/?help') {
        const input = page.getByRole('textbox', { name: 'Guess' });
        const dialog = page.getByRole('dialog');
        await input.fill('unfinished');
        for (const width of widths) {
          await page.setViewportSize({ width, height: 844 });
          await today.focus();
          await page.keyboard.press('Enter');
          const links = dialog.getByRole('link');
          await links.nth(1).waitFor();
          assert.equal(await links.count(), 2);
          assert.match(await links.first().innerText(), /All Eras/);
          assert.equal(await links.last().getAttribute('href'), firstPath + '?date=' + date);
          assert.ok(await links.evaluateAll(items => items.every(el => el.getBoundingClientRect().height >= 44)));
          assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth &&
            el.getBoundingClientRect().left >= 0 && el.getBoundingClientRect().right <= innerWidth));
          await page.keyboard.press('Escape');
          await dialog.waitFor({ state: 'hidden' });
          assert.ok(await today.evaluate(el => el === document.activeElement));
        }
        await page.setViewportSize({ width: 375, height: 844 });
        await today.tap();
        await dialog.waitFor();
        await today.tap();
        await dialog.waitFor({ state: 'hidden' });
        await today.tap();
        await dialog.waitFor();
        await page.touchscreen.tap(10, 800);
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(await input.inputValue(), 'unfinished');
      }
    }
    // Native events can run a microtask between listeners. A scripted
    // dispatchEvent alone does not cover reconnect in a real browser.
    await page.addInitScript(() => {
      const request = window.fetch;
      window.accountReads = 0;
      window.fetch = (path, options) => {
        if (path !== '/api/account/results/discover') return request(path, options);
        window.accountReads++;
        return Promise.resolve(Response.json({ error: 'authentication_required' }, { status: 401 }));
      };
    });
    await page.goto(base + '/archive?account');
    await page.evaluate(() => window.hydrateNav());
    const more = page.locator('.today-more');
    await more.waitFor();
    assert.equal(await page.evaluate(() => window.accountReads), 1);
    await context.setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);
    await context.setOffline(false);
    await page.waitForFunction(() => window.accountReads >= 2);
    await more.waitFor();
    assert.equal(await page.evaluate(() => window.accountReads), 2, 'one shared account read per reconnect');

    // Hold the replacement across midnight, then remove the focused Retry.
    const replacement = Promise.withResolvers();
    const retry = Promise.withResolvers();
    const responses = [replacement.promise, retry.promise];
    await page.route('**/api/daily/today', async route => {
      const response = responses.shift();
      if (!response) { unexpected.push('extra catalog read'); return route.abort(); }
      return route.fulfill(await response);
    });
    await more.click();
    const panel = page.getByRole('dialog');
    await panel.getByRole('link').last().focus();
    await page.clock.setFixedTime(new Date('2027-01-05T08:00:00Z'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await panel.getByText(/Checking today/).waitFor();
    const inside = () => panel.evaluate(el => el.contains(document.activeElement));
    assert.ok(await inside(), 'focus lost on rollover');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    assert.ok(await inside(), 'focus escaped loading dialog');
    replacement.resolve({ status: 503, json: {} });
    await panel.getByRole('button', { name: 'Try again' }).focus();
    await page.keyboard.press('Enter');
    await panel.getByText(/Checking today/).waitFor();
    assert.ok(await inside(), 'focus lost on retry');
    retry.resolve({ json: { date: '2027-01-05', rows: [] } });
    await panel.getByText(/No lineups/).waitFor();
    await page.keyboard.press('Tab');
    assert.ok(await inside());
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    assert.ok(await page.locator('.today-trigger').evaluate(el => el === document.activeElement));
    assert.deepEqual(unexpected, [], 'opening Today must not start a game');
    assert.deepEqual(errors, []);
    console.log('PASS compact player navigation across routes, hydration, scrolling, Help and Create availability.');
  } finally {
    await context.close();
  }
}
