import assert from 'node:assert/strict';

// Use the real owner components with synthetic responses. Server-only library
// routes are represented by their title wrappers, with markup covered by Vitest.
const fixture = `
  import { createRoot } from 'react-dom/client';
  import { PlayerNavigation } from './app/components/PlayerNavigation';
  import { TodayProvider } from './app/components/TodayLineups';
  import { DailyGameplayHeader } from './app/components/DailyGameplayHeader';
  import { OfficialDateHeading } from './app/components/OfficialDateHeading';
  import AccountClient from './app/account/AccountClient';
  import MyCreationsClient from './app/account/creations/MyCreationsClient';
  const path = location.pathname;
  const game = new URLSearchParams(location.search).get('game');
  const discover = path === '/archive';
  const calendar = discover && new URLSearchParams(location.search).has('month');
  createRoot(document.getElementById('root')).render(<>
    <TodayProvider origin={null} cutoff={null}>
      <PlayerNavigation compact archiveAvailable createAvailable accountOrigin={location.origin} />
    </TodayProvider>
    {game ? <main className="page-shell"><section className="daily-card">
      <DailyGameplayHeader hideHelp howTo={<></>} identity={
        game === 'custom' || game === 'private' ? <div className="compact-puzzle-identity">
          <h1>{'A'.repeat(54)}</h1>
          {game === 'custom' && <p className="compact-puzzle-meta">Created by {'B'.repeat(24)}</p>}
        </div> : <OfficialDateHeading puzzleDate="2027-01-04" title={'W'.repeat(58)}
          primary={game === 'primary'} practice={game === 'practice'} />
      }/>
    </section></main> : path === '/account' ? <AccountClient/> : path === '/account/creations' ? <MyCreationsClient/> :
      <main className="page-shell"><section className={'daily-card player-library' + (discover ? ' official-discover' : '')}>
        <header className={'library-heading' + (calendar ? '' : discover ? ' player-section-label' : ' player-collection-heading')}>
          <h1>{calendar ? 'Daily Nine Archive' : discover ? 'Discover' : 'My Games'}</h1>
        </header>
      </section></main>}
  </>);
`;

export async function checkCompactHeadings({ browser, base, build, buildOptions, web }) {
  const bundle = await build({ ...buildOptions, stdin: { contents: fixture, loader: 'jsx', resolveDir: web } });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (url.pathname === '/fixture.js') return route.fulfill({
        contentType: 'application/javascript', body: bundle.outputFiles[0].text,
      });
      if (url.pathname === '/api/account/session') return route.fulfill({ json: { accountId: null, email: null } });
      if (url.pathname === '/api/account/creations') return route.fulfill({
        json: { accountScope: 'a'.repeat(64), creations: [], nextCursor: null },
      });
      if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503 });
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const [path, name, hidden] of [
      ['/archive', 'Discover', true], ['/account', 'My Account', true],
      ['/archive?tab=community', 'Discover', true],
      ['/archive?month=2026-12', 'Daily Nine Archive', false],
      ['/results', 'My Games', false], ['/account/creations', 'My Creations', false],
    ]) {
      await page.goto(base + path);
      await page.locator('.player-navigation-compact a[href="/account"]').waitFor();
      const heading = page.getByRole('heading', { level: 1, name, exact: true });
      await heading.waitFor({ state: 'attached' });
      assert.equal(await page.getByRole('heading', { level: 1 }).count(), 1, path);
      for (const width of [320, 375, 390, 430, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const result = await heading.evaluate(h => {
          const nav = document.querySelector('.player-navigation').getBoundingClientRect();
          const box = h.getBoundingClientRect();
          const parent = h.parentElement;
          return {
            hidden: getComputedStyle(parent).clipPath === 'inset(50%)' && parent.offsetHeight === 1,
            top: box.top - nav.bottom, left: box.left, size: getComputedStyle(h).fontSize,
            clear: [h, parent].every(el => getComputedStyle(el).boxShadow === 'none'
              && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)'),
            fits: document.documentElement.scrollWidth <= innerWidth,
          };
        });
        const label = name + ' at ' + width + ' ' + JSON.stringify(result);
        assert.equal(result.hidden, hidden, label);
        assert.ok(result.fits, label);
        if (hidden) continue;
        assert.ok(result.clear && Math.abs(result.top - 11) <= 1, label);
        if (width === 390) assert.ok(result.left === 14 && result.size === '21px', label);
      }
    }
    // Both the library and private report use the same width class. Only the
    // library has a separate masthead and should get the smaller gap below it.
    const content = page.locator('.creator-account-creations-page > .creator-account-content');
    assert.equal(await content.evaluate(el => getComputedStyle(el).paddingTop), '12px');
    const reportPadding = await content.evaluate(el => {
      const report = document.createElement('main');
      report.className = 'creator-account-page creator-account-creations-page';
      const body = document.createElement('div');
      body.className = 'creator-account-content ib-book';
      report.append(body);
      el.parentElement.after(report);
      const padding = getComputedStyle(body).paddingTop;
      report.remove();
      return padding;
    });
    assert.equal(reportPadding, '16px');
    for (const game of ['primary', 'practice', 'custom', 'private']) {
      await page.goto(base + '/?game=' + game);
      const title = page.getByRole('heading', { level: 1 });
      await title.waitFor();
      if (game === 'primary') assert.equal(await title.innerText(), 'All Eras');
      if (game === 'practice') assert.equal(await page.locator('time').innerText(), 'Jan 4, 2027');
      assert.equal(await page.locator('.compact-puzzle-practice').count(), Number(game === 'practice'));
      for (const width of [320, 375, 390, 430, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const row = await title.evaluate(h => {
          const box = h.getBoundingClientRect();
          const header = h.closest('header');
          const style = getComputedStyle(header);
          const meta = header.querySelector('.compact-puzzle-meta');
          const right = meta?.getBoundingClientRect();
          const nav = document.querySelector('.player-navigation').getBoundingClientRect();
          return {
            clear: style.clipPath === 'none' && style.boxShadow === 'none'
              && style.backgroundColor === 'rgba(0, 0, 0, 0)',
            fits: document.documentElement.scrollWidth <= innerWidth && h.scrollWidth <= h.clientWidth + 1
              && (!meta || (meta.scrollWidth <= meta.clientWidth + 1 && right.left > box.right
                && right.right <= innerWidth && right.top < box.top + 24)),
            inset: Math.round(box.top - nav.bottom), left: box.left, font: getComputedStyle(h).fontSize,
            meta: meta ? getComputedStyle(meta).fontSize : null,
          };
        });
        const label = game + ' at ' + width + ' ' + JSON.stringify(row);
        assert.ok(row.clear && row.fits && row.inset === 11, label);
        assert.equal(row.meta, game === 'private' ? null : '13px', label);
        if (width === 390) assert.ok(row.left === 14 && row.font === '21px', label);
      }
    }
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}
