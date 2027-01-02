import assert from 'node:assert/strict';

// Same isolated server and production styles as the navigation fixture.
const fixture = `
  import { createRoot } from 'react-dom/client';
  import { DiscoverBrowser, parseStatus } from './app/archive/DiscoverStatus';
  import { DiscoverResults } from './app/archive/DiscoverResults';
  import { DiscoverSearchControls } from './app/archive/DiscoverSearchControls';
  import { AllLineups } from './app/archive/AllLineups';
  import { CommunityDiscover } from './app/archive/CommunityDiscover';
  const rows = [{date:'2027-01-01',title:'Daily Nine',href:'/daily/main/2027-01-01',status:'Play / resume',
    identity:{puzzleDate:'2027-01-01',puzzleNumber:250,puzzleId:'daily-2027-01-01-editorial-0123abcd'}}];
  const root = createRoot(document.getElementById('root'));
  // Reflect server props on router.replace without remounting account verification.
  function render() {
    const params = new URLSearchParams(location.search);
    const status = parseStatus(params.get('status'));
    const community = params.get('tab') === 'community';
    const pick = !community && params.get('pick') === '1' && (!status || status === 'unplayed');
    root.render(<main className="page-shell"><section className="daily-card player-library official-discover">
      <DiscoverBrowser ranked selected={community?'community':'all'} initial={status} pick={pick}>
        <DiscoverResults origin={location.origin} cutoff="2026-12-24" initiallyGuest={false}>
          {community ? <CommunityDiscover controls /> : <>
            <DiscoverSearchControls all controls initialOrder="newest" initialText="" status={status} />
            <section className="official-library" aria-label="All lineups">
              <AllLineups rows={rows} filter={{order:'newest'}} afterDate={null} throughDate={null}
                progressFilter={pick?'unplayed':status} />
            </section>
          </>}
        </DiscoverResults>
      </DiscoverBrowser>
    </section></main>);
  }
  window.addEventListener('routechange',render);
  render();
`;

export async function checkDiscoverPicks({ browser, base, build, buildOptions, web }) {
  const bundle = await build({ ...buildOptions, stdin:{ contents:fixture, loader:'jsx', resolveDir:web } });
  const context = await browser.newContext({ serviceWorkers:'block' });
  context.setDefaultTimeout(5000);
  const asOf = '2027-01-01T01:00:00Z';
  const items = [1,2].map(n => ({ title:'Lineup '+n, creator:'Test', atBats:9, plays:0, weekPlays:0, average:null,
    puzzleId:'custom-lineup-v2-123e4567-e89b-42d3-a456-42661417408'+n, publishedAt:asOf,
    creatorKey:'123e4567-e89b-42d3-a456-426614174088' }));
  const eligible = ['/custom/'+items[0].puzzleId,'/daily/main/2027-01-01'];
  const reads = [];
  try {
    await context.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== base || request.method() !== 'GET') return route.abort();
      if (url.pathname === '/fixture.js') return route.fulfill({
        contentType:'application/javascript', body:bundle.outputFiles[0].text });
      if (url.pathname === '/api/community') return route.fulfill({json:{asOf,items}});
      if (url.pathname === '/api/account/results/discover') {
        reads.push(request.headers()['x-ib-discover-unplayed']);
        return route.fulfill({json:{accountId:'123e4567-e89b-42d3-a456-426614174099',active:[],custom:[],daily:[],
          unplayed:{ startedDaily:[], saveScope:'a'.repeat(64), availableCustom:[items[0].puzzleId] }}});
      }
      return url.pathname === '/archive' ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    const list = base+'/archive?tab=all&status=unplayed';
    await page.goto(list);
    const button = name => page.getByRole('button',{name,exact:true});
    const filter = button('Filter lineups, Unplayed');
    const choice = page.getByRole('combobox',{name:'Game status'});
    const links = page.locator('a.lineup-row,a.lineup-primary');
    const hrefs = () => links.evaluateAll(rows=>rows.map(row=>row.getAttribute('href')));
    await links.nth(1).waitFor();
    assert.deepEqual(await hrefs(),eligible);
    for (const width of [320,360,390,430,1280]) {
      await page.setViewportSize({width,height:844});
      const heading = await page.getByRole('heading',{name:'Most recent'}).boundingBox();
      const pick = await button('Surprise Me').boundingBox();
      assert.ok(heading.x+heading.width <= pick.x && pick.x+pick.width <= width && pick.height >= 44);
      const toggle = await filter.boundingBox();
      assert.ok(toggle.width >= 44 && toggle.height >= 44 && toggle.x+toggle.width <= width);
      await filter.focus();
      await page.keyboard.press('Enter');
      await choice.waitFor();
      const select = await choice.boundingBox();
      assert.ok(select.height >= 44 && select.x+select.width <= width);
      assert.equal(await choice.inputValue(),'unplayed');
      await choice.focus();
      await page.keyboard.press('Escape');
      assert.equal(await filter.getAttribute('aria-expanded'),'false');
      assert.ok(await filter.evaluate(el=>el.matches(':focus-visible')));
      await page.keyboard.press('Tab');
      assert.ok(await button('Clear status, Unplayed').evaluate(el=>el.matches(':focus-visible')));
      await page.keyboard.press('Tab');
      assert.ok(await button('Surprise Me').evaluate(el=>el.matches(':focus-visible')));
      await page.keyboard.press('Enter');
      await button('Pick another').waitFor();
      assert.equal(page.url(),list+'&pick=1');
      assert.equal(await links.count(),1);
      const first = await links.getAttribute('href');
      await button('Pick another').click();
      assert.deepEqual([first,await links.getAttribute('href')].sort(),eligible);
      await button('Back to list').click();
      await links.nth(1).waitFor();
      assert.equal(page.url(),list);
      assert.deepEqual(await hrefs(),eligible);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    }
    assert.deepEqual(reads,['1']);
    await page.getByRole('link',{name:'Community',exact:true}).click();
    await page.waitForURL(base+'/archive?tab=community&status=unplayed');
    await links.first().waitFor();
    assert.deepEqual(await hrefs(),[eligible[0]]);
    assert.equal(await page.locator('.discover-pick').count(),0);
    assert.equal(await button('Surprise Me').count(),0);
  } finally { await context.close(); }
}
