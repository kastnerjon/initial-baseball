import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const fixture = `
  import { createRoot } from 'react-dom/client';
  import { PlayerNavigation } from './app/components/PlayerNavigation';
  import { TodayProvider } from './app/components/TodayLineups';
  import { AccountGameResultsView } from './app/results/AccountGameResultsView';
  createRoot(document.getElementById('root')).render(<>
    <TodayProvider origin={location.origin} cutoff="2027-01-01">
      <PlayerNavigation compact archiveAvailable createAvailable accountOrigin={location.origin}/>
    </TodayProvider>
    <main className="page-shell"><section className="daily-card player-library">
      <header className="library-heading player-collection-heading"><h1>My Games</h1></header>
      <AccountGameResultsView datedMain originalPrimaryReplayEnabled accountOrigin={location.origin}/>
    </section></main>
  </>);
`;

export async function checkMyGamesReturn({ browser, base, build, buildOptions, web }) {
  const bundle = await build({ ...buildOptions, stdin: { contents: fixture, loader: 'jsx', resolveDir: web } });
  const context = await browser.newContext({ serviceWorkers: 'block', hasTouch: true });
  const owner = '123e4567-e89b-42d3-a456-426614174001';
  const day = '2027-01-04';
  const primary = 'daily-' + day + '-editorial-abcdef12';
  const named = 'daily-ed-v1-123e4567-e89b-42d3-a456-426614174002';
  const saved = 'daily-ed-v1-123e4567-e89b-42d3-a456-426614174003';
  const facts = Array.from({ length: 9 }, (_, i) => ({ pitchNumber: i+1, initials: 'AB', outcome: 'HR',
    hintsRevealed: 0, wrongGuesses: 0, resolution: 'correct' }));
  const result = { resultKey: 'primary_signed:primary-signed-' + owner, lineupId: primary, lineupNumber: 252,
    lineupDate: day, lineupTitle: 'Daily Nine', recordedAt: day+'T09:30:00Z', rulesetVersion: 'points-v4',
    points: 36, maximumPoints: 36, lineupLength: 9, atBats: facts, strikeLimit: 3, strikeouts: 0, populationAdmitted: true };
  const progress = {accountId:owner, active:[], custom:[], daily:[{puzzleId:primary, puzzleNumber:252, puzzleDate:day}]};
  const errors = [];
  try {
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== base || route.request().method() !== 'GET') {
        errors.push('Unexpected request');
        return route.abort();
      }
      if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'application/javascript', body: bundle.outputFiles[0].text });
      if (url.pathname === '/api/daily/today') return route.fulfill({ json:{date:day, rows:[
        {puzzleId:primary,puzzleDate:day,puzzleNumber:252,kind:'primary',title:'All Eras',difficulty:'Medium'},
        {puzzleId:named,puzzleDate:day,puzzleNumber:252,kind:'ranked',title:'Modern',difficulty:'Easy'},
      ]}});
      if (url.pathname === '/api/account/results/discover') return route.fulfill({json:progress});
      if (url.pathname === '/api/account/session') return route.fulfill({ json: {accountId: owner} });
      if (url.pathname === '/api/account/results') return route.fulfill({ json: {
        results: [result], stats: {games:1, points:36, maximumPoints:36, atBats:9, strikeouts:0}, nextCursor:null,
        progress,
      }});
      if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503 });
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', error => errors.push(error.message));
    await page.clock.setFixedTime(new Date(day+'T12:00:00Z'));
    await page.addInitScript(({named,saved,day,facts}) => {
      const game = {title:'Modern', date:day, state:'active', at:4, total:9};
      localStorage.setItem('ib:my-games:v1:guest',JSON.stringify([{...game,id:named},{...game,id:saved,title:'The Bronx Bombers of the 1990s'}]));
      localStorage.setItem('initial-baseball:official-history:v1:'+named+':'+day,JSON.stringify({
        puzzleId:named, puzzleNumber:252, puzzleDate:day, title:'Modern', rulesetVersion:'points-v4',facts,
      }));
    }, {named,saved,day,facts});
    await page.goto(base+'/results');
    for (const file of ['my-games.css','games-search.css']) {
      await page.addStyleTag({content:await readFile(join(web,'app/results',file),'utf8')});
    }
    const resume = page.locator('.games-shelf a');
    await resume.waitFor();
    assert.equal(await resume.getAttribute('href'),'/daily/editions/'+saved+'?date='+day);
    const modern = page.locator('summary.games-completed-row').filter({hasText:'Modern'});
    await modern.waitFor();
    assert.equal(await page.locator('.games-completed-row').count(),2);
    assert.equal(await page.getByText('All Eras',{exact:true}).count(),1);
    const sort = page.getByRole('combobox',{name:'Sort games'});
    await sort.selectOption('percentile');
    await page.getByText(/Games saved only on this device follow/).waitFor();
    for (const width of [320,375,390,430,1280]) {
      await page.setViewportSize({width,height:844});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('.games-shelf a,.games-completed-row,.games-search select,.games-search input')]
          .every(el => el.getBoundingClientRect().height >= 44 && el.getBoundingClientRect().right <= innerWidth)), 'My Games at '+width);
    }
    await page.getByRole('combobox',{name:'Filter games'}).selectOption('themed');
    assert.equal(await sort.inputValue(),'newest');
    await page.getByRole('combobox',{name:'Filter games'}).selectOption('all');
    await page.setViewportSize({width:390,height:844});
    await page.locator('.today-trigger').tap();
    const menu = page.getByRole('dialog');
    await menu.getByRole('link',{name:/Modern.*Results/}).waitFor();
    assert.equal(await menu.getByRole('link',{name:/All Eras.*Results/}).count(),1);
    await page.keyboard.press('Escape');
    await page.getByRole('searchbox').fill('Modern');
    await modern.focus();
    await page.keyboard.press('Enter');
    await page.getByText('Open scorecard',{exact:true}).waitFor();
    await page.getByRole('button',{name:'My Stats'}).tap();
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
    await page.locator('.my-result').waitFor({state:'detached'});
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
    await page.locator('.account-result-stats').waitFor();
    await page.getByRole('button',{name:'Games',exact:true}).tap();
    assert.equal(await page.getByRole('searchbox').inputValue(),'Modern');
    const link = page.getByRole('link',{name:'Open scorecard'});
    assert.equal(await link.getAttribute('href'),'/daily/editions/'+named+'?date='+day);
    assert.deepEqual(errors,[]);
    console.log('PASS My Games return, Today agreement, responsive rows and exact device scorecard.');
  } finally { await context.close(); }
}
