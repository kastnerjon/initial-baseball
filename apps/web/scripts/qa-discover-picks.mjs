import assert from 'node:assert/strict';

// Same isolated server and production styles as the navigation fixture.
const fixture = `
  import { createRoot } from 'react-dom/client';
  import { DiscoverBrowser } from './app/archive/DiscoverStatus';
  import { DiscoverResults } from './app/archive/DiscoverResults';
  import { CommunityDiscover } from './app/archive/CommunityDiscover';
  createRoot(document.getElementById('root')).render(
    <section className="daily-card player-library official-discover">
      <DiscoverBrowser selected="community" initial="unplayed">
        <DiscoverResults origin={location.origin} cutoff="2026-12-24" initiallyGuest={false}>
          <CommunityDiscover controls />
        </DiscoverResults>
      </DiscoverBrowser>
    </section>);
`;

export async function checkDiscoverPicks({ browser, base, build, buildOptions, web }) {
  const bundle = await build({ ...buildOptions, stdin:{ contents:fixture, loader:'jsx', resolveDir:web } });
  const context = await browser.newContext({ serviceWorkers:'block' });
  context.setDefaultTimeout(5000);
  const asOf = '2027-01-01T01:00:00Z';
  const items = [1,2].map(n => ({ title:'Lineup '+n, creator:'Test', atBats:9, plays:0, weekPlays:0, average:null,
    puzzleId:'custom-lineup-v2-123e4567-e89b-42d3-a456-42661417408'+n, publishedAt:asOf,
    creatorKey:'123e4567-e89b-42d3-a456-426614174088' }));
  let reads = 0;
  try {
    await context.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== base || request.method() !== 'GET') return route.abort();
      if (url.pathname === '/fixture.js') return route.fulfill({
        contentType:'application/javascript', body:bundle.outputFiles[0].text });
      if (url.pathname === '/api/community') return route.fulfill({json:{asOf,items}});
      if (url.pathname === '/api/account/results/discover') {
        reads++;
        return route.fulfill({json:{accountId:'123e4567-e89b-42d3-a456-426614174099',active:[],custom:[],daily:[],
          unplayed:{ startedDaily:[], saveScope:'a'.repeat(64), availableCustom:items.map(x=>x.puzzleId) }}});
      }
      return url.pathname === '/archive' ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    await page.goto(base+'/archive?tab=community&status=unplayed');
    const button = name => page.getByRole('button',{name,exact:true});
    const choice = page.getByRole('combobox',{name:'Game status'});
    const links = page.locator('.lineup-primary');
    await links.nth(1).waitFor();
    for (const width of [320,360,390,430,1280]) {
      await page.setViewportSize({width,height:844});
      const select = await choice.boundingBox();
      const pick = await button('Surprise Me').boundingBox();
      assert.ok(select.height >= 44 && pick.height >= 44 && select.x + select.width <= pick.x && pick.x+pick.width <= width);
      await choice.focus();
      await page.keyboard.press('Tab');
      assert.ok(await button('Surprise Me').evaluate(el=>el.matches(':focus-visible')));
      await page.keyboard.press('Enter');
      await button('Pick another').waitFor();
      assert.equal(await links.count(),1);
      const first = await links.getAttribute('href');
      await button('Pick another').click();
      assert.notEqual(await links.getAttribute('href'),first);
      await button('Back to list').click();
      await links.nth(1).waitFor();
      assert.equal(await choice.inputValue(),'unplayed');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    }
    assert.equal(reads,1);
  } finally { await context.close(); }
}
