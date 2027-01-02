#!/usr/bin/env node
/** Actual navigation component and production CSS, synthetic public metadata only. */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkDiscoverPicks } from './qa-discover-picks.mjs';
import { checkCompactNavigation } from './qa-compact-navigation.mjs';
import { checkMyGamesReturn } from './qa-my-games-return.mjs';
import { checkCompactHeadings } from './qa-compact-headings.mjs';

const modulePath = process.env.IB_FEATURED_QA_PLAYWRIGHT_MODULE;
assert.ok(modulePath && isAbsolute(modulePath) && modulePath.endsWith('/playwright/index.mjs'));
const { chromium } = await import(pathToFileURL(modulePath).href);
const web = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(join(web, 'package.json'));
const { build } = createRequire(createRequire(require.resolve('vitest/package.json'))
  .resolve('vite/package.json'))('esbuild');
const temp = await mkdtemp(join(tmpdir(), 'ib-featured-'));
const date = '2026-12-16';
const tiles = Array.from({ length: 12 }, (_, i) => {
  const puzzleId = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd' + String(i).padStart(2, '0');
  return { kind: 'named', puzzleId, puzzleDate: date,
    title: i === 0 ? 'Example themed lineup' : 'A long synthetic lineup title (2010s/2020s) ' + (i + 1),
    href: '/daily/editions/' + puzzleId + '?date=' + date, practice: i === 1 };
});
const firstPath = '/daily/editions/' + tiles[0].puzzleId;
let browser, server, base, mode = 'many', reads = 0;
let pending = [];
try {
  const entry = join(temp, 'entry.tsx');
  const shim = join(temp, 'navigation.js');
  await writeFile(shim, `
    export function usePathname(){return location.pathname;}
    export function useSearchParams(){return new URLSearchParams(location.search);}
    const router={
      push(url){location.assign(url);},
      replace(url){history.replaceState(history.state,'',url);window.dispatchEvent(new Event('routechange'));}
    };
    export function useRouter(){return router;}
  `);
  await writeFile(entry, [
    'import React from ' + JSON.stringify(require.resolve('react')) + ';',
    'import {createRoot} from ' + JSON.stringify(require.resolve('react-dom/client')) + ';',
    'import {AccountGameViews} from ' + JSON.stringify(join(web, 'app/results/AccountGameViews.tsx')) + ';',
    'const stats={games:12,atBats:104,points:289,maximumPoints:416,strikeouts:6,insights:{avgPercentile:72,comparedGames:10,eras:[{decade:"1990s",ab:89,points:267,guessed:87},{decade:"2000s",ab:9,points:18,guessed:7}]}};',
    'import {DailyDates} from ' + JSON.stringify(join(web, 'app/archive/DiscoverScoreTable.tsx')) + ';',
    'const days=Array.from({length:10},(_,i)=>({date:"2026-12-"+(16-i).toString().padStart(2,"0"),href:"/date-"+i,summary:"Day "+(16-i),detail:"",action:i===1?"Resume":i===2?"Results":"Play",difficulty:i%2?"Hard":"Easy"}));',
    'import {DiscoverScoreTable} from ' + JSON.stringify(join(web, 'app/archive/DiscoverScoreTable.tsx')) + ';',
    'import {PlayerNavigation} from ' + JSON.stringify(join(web, 'app/components/PlayerNavigation.tsx')) + ';',
    'import {FeaturedLineupIdentityProvider,FeaturedLineupIdentity} from ' + JSON.stringify(join(web, 'app/components/FeaturedLineupNavigation.tsx')) + ';',
    'import {OfficialDateHeading} from ' + JSON.stringify(join(web, 'app/components/OfficialDateHeading.tsx')) + ';',
    'import {DailyGameplayHeader} from ' + JSON.stringify(join(web, 'app/components/DailyGameplayHeader.tsx')) + ';',
    'import {DailyNineYourNine} from ' + JSON.stringify(join(web, 'app/components/DailyNineYourNine.tsx')) + ';',
    'import {DailyBannerHelp} from ' + JSON.stringify(join(web, 'app/components/DailyBannerHelp.tsx')) + ';',
    'const path=location.pathname; const id=' + JSON.stringify(tiles[0].puzzleId) + ';',
    'const date=' + JSON.stringify(date) + ';',
    'createRoot(document.getElementById("root")!).render(<FeaturedLineupIdentityProvider><PlayerNavigation chooserAvailable={true} archiveAvailable={true} createAvailable={true} featuredAvailable={true}/>{path==="/" ? <FeaturedLineupIdentity kind="today" puzzleId="fixture-current" puzzleDate={date} path="/"/> : path==="/daily/editions/"+id && new URLSearchParams(location.search).get("date")===date ? <FeaturedLineupIdentity kind="named" puzzleId={id} puzzleDate={date} path={path}/> : null}<main className="page-shell"><section className="daily-card"><div><DailyGameplayHeader identity={<OfficialDateHeading primary={path==="/"} title={path==="/"? "Daily Nine (All Eras)" : "A long synthetic lineup title (2010s/2020s)"} puzzleDate={path==="/"? "2026-12-18":date}/>} hideHelp howTo={<button className="daily-how-to-trigger">How to play</button>}/><DailyNineYourNine rows={[]} answers={{}} points={{}} comparisons={{}} totalPoints={0} totalAtBats={9} currentAtBatNumber={1} currentAtBatInitials="AB" strikeCount={0}/>{(path==="/"||path.startsWith("/daily/editions/"))&&<DailyBannerHelp><button className="daily-how-to-trigger" aria-label="How to play">How to play</button></DailyBannerHelp>}</div></section>{path==="/archive"&&<section className="daily-card player-library official-discover"><DiscoverScoreTable history={null} saved={new Set()} rows={[{title:"Daily Nine (All Eras)",href:"/fixture",date:"2026-12-16",status:"Play / resume"},{title:"AnExtremelyLongUnbrokenSyntheticTitleForAMobileGameWithNoSpaces",href:"/long-game",date:"2026-12-15",status:"Scored play"}]}/><DailyDates days={days} today={date} earliest="2026-12"/><DailyDates month="2026-12" days={days} today={date} earliest="2026-12"/><AccountGameViews stats={stats}>{()=><span>Saved list fixture</span>}</AccountGameViews></section>}<button onClick={e=>e.currentTarget.textContent="Playable"}>Play fixture</button></main></FeaturedLineupIdentityProvider>);',
  ].join('\n'));
  const buildOptions = { bundle: true, write: false, platform: 'browser',
    format: 'iife', jsx: 'automatic', nodePaths: [join(web, 'node_modules')],
    define: { 'process.env.NODE_ENV': '"production"' }, alias: { 'next/navigation': shim } };
  const bundle = await build({ ...buildOptions, entryPoints: [entry] });
  const css = (await Promise.all(["styles.css","daily-shell.css","daily-game.css","daily-at-bat-progress.css","daily-results.css","daily-score-distributions.css","daily-leaderboard.css","daily-scoreboard.css","daily-your-nine.css","daily-responsive.css","daily-refined-gameplay.css","archive/discover.css","account/creator-account.css","results/results.css","player-surfaces.css"]
    .map(name => readFile(join(web, 'app', name), 'utf8')))).join('\n');
  const html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'
    + css + '</style><div id="root"></div><script src="/fixture.js"></script>';
  server = createServer((req, res) => {
    if (req.url === '/fixture.js') { res.writeHead(200, {'Content-Type':'application/javascript'}); res.end(bundle.outputFiles[0].text); return; }
    if (req.url === '/api/featured-lineups') {
      reads++;
      const reply = () => {
        if (res.destroyed) return;
        res.writeHead(mode === 'failed' ? 503 : 200, {'Content-Type':'application/json','Cache-Control':'no-store'});
        res.end(JSON.stringify({ tiles: mode === 'empty' || mode === 'failed' ? [] : mode === 'one' ? tiles.slice(0,1) : tiles }));
      };
      if (mode === 'delayed') { pending.push(reply); return; }
      reply(); return;
    }
    res.writeHead(200, {'Content-Type':'text/html'}); res.end(html);
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
  const executablePath = process.env.IB_FEATURED_QA_CHROMIUM_EXECUTABLE;
  assert.ok(!executablePath || isAbsolute(executablePath));
  // Use real scrollbars so a short fixture cannot mask desktop layout shifts.
  browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ['--hide-scrollbars'],
    ...(executablePath ? { executablePath } : {}) });
  await checkCompactNavigation({ browser, base, firstPath, build, buildOptions, web });
  await checkCompactHeadings({ browser, base, build, buildOptions, web });
  await checkMyGamesReturn({ browser, base, build, buildOptions, web });
  await checkDiscoverPicks({ browser, base, build, buildOptions, web });
  for (const width of [320,390,430,641,768,850,851,960,1280,1440]) {
    const context = await browser.newContext({ viewport: {width,height:844}, serviceWorkers:'block' });
    context.setDefaultTimeout(10000);
    try {
      await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', () => errors.push('Uncaught browser error'));
      const strip = page.getByRole('group', {name:"Today's Highlighted Lineups"});
      const link = (name) => page.getByRole('link', {name, exact:true});
      const dropdown = page.locator('.featured-lineup-dropdown');
      const trigger = dropdown.locator('summary');
      const open = async () => { await trigger.click(); await strip.waitFor(); };
      const daily = strip.locator('a[href="/"]');
      mode = 'delayed'; reads = 0; pending = [];
      await page.goto(base);
      await trigger.waitFor();
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter), 'auto',
        'legacy dropdown keeps the native page width');
      await page.locator('.player-navigation-help .daily-how-to-trigger').waitFor();
      const standardHeader = await page.evaluate(() => {
        const h=document.querySelector('.compact-puzzle-identity h1').getBoundingClientRect();
        const t=document.querySelector('.compact-puzzle-meta time').getBoundingClientRect();
        const status=document.querySelector('.your-nine-refined').getBoundingClientRect();
        const left=document.querySelector('.your-nine-header').getBoundingClientRect();
        const center=document.querySelector('.your-nine-current-average').getBoundingClientRect();
        const right=document.querySelector('.your-nine-refined > .at-bat-count').getBoundingClientRect();
        const help=document.querySelector('.player-navigation-help button').getBoundingClientRect();
        const account=document.querySelector('.player-navigation a[href="/results"]').getBoundingClientRect();
        const banner=document.querySelector('.daily-gameplay-header-refined');
        const navigation=document.querySelector('.player-navigation').getBoundingClientRect();
        const band=banner.getBoundingClientRect();
        const text=document.querySelector('.your-nine-at-bat').getBoundingClientRect();
        const arrow=document.querySelector('.your-nine-refined .your-nine-disclosure-icon').getBoundingClientRect();
        const mid=r=>r.y+r.height/2;
        return {chevron:arrow.left>=text.right-1&&arrow.left-text.right<=6&&Math.abs(mid(arrow)-mid(text))<=3&&left.height>=44,
          band:Math.abs(band.top-navigation.bottom)<=1&&getComputedStyle(banner).backgroundColor==='rgb(232, 236, 225)'&&getComputedStyle(banner).borderRadius==='0px'&&document.documentElement.scrollWidth<=innerWidth+1,
          inline:t.left>=h.right-1&&t.top<h.bottom&&t.bottom>=h.top,
          progress:left.right<=center.left+1&&center.right<=right.left+1&&Math.abs(center.x+center.width/2-status.x-status.width/2)<=1,
          help:help.left>=account.right-1&&help.right<=innerWidth&&help.width>=44&&help.height>=44};
      });
      if(width>=390) assert.ok(standardHeader.inline,'regular title and date share a line at '+width);
      assert.ok(standardHeader.progress,'actual progress, centered average and strikes do not overlap at '+width);
      assert.ok(standardHeader.band,'title band touches navigation without overflow at '+width);
      assert.ok(standardHeader.chevron,'compact scorecard chevron aligns with label at '+width);
      assert.ok(standardHeader.help,'banner question mark fits with other navigation at '+width);
      assert.equal(await dropdown.getAttribute('open'),null,'closed on initial render');
      await page.getByRole('button',{name:'Play fixture'}).click();
      await page.getByRole('button',{name:'Playable'}).waitFor();
      const navBefore=await page.locator('.player-navigation-inner').boundingBox();
      await open();
      assert.deepEqual(await page.locator('.player-navigation-inner').boundingBox(),navBefore,'overlay does not shift the banner');
      await strip.locator('[aria-current="page"]').waitFor();
      assert.equal(await strip.getByRole('link').count(),1);
      assert.equal(await daily.getAttribute('href'),'/');
      for (let i=0; i<40 && !pending.length; i++) await new Promise(r=>setTimeout(r,20));
      assert.equal(pending.length,1,'one independent optional read');
      mode='many'; pending.splice(0).forEach(reply=>reply());
      await strip.getByRole('link').last().waitFor();
      await page.waitForFunction(() => document.querySelectorAll('.featured-lineup-tile').length===13);
      assert.equal(reads,1,'game action did not refetch ticker');
      const bounds = await page.evaluate(() => {
        const s=document.querySelector('.featured-lineup-strip');
        const nav=document.querySelector('.player-navigation-inner');
        const top=nav.getBoundingClientRect(), panel=s.getBoundingClientRect();
        const tiles=[...s.querySelectorAll('.featured-lineup-tile')];
        const t=nav.querySelector('summary').getBoundingClientRect();
        const selected=s.querySelector('[aria-current="page"]');
        const plain=tiles.find(t=>!t.hasAttribute('aria-current'));
        return { body:document.documentElement.scrollWidth, viewport:innerWidth,
          panelFits:panel.left>=0&&panel.right<=innerWidth+1&&panel.top>=top.bottom-1,
          unclipped:tiles.every(x=>x.scrollWidth<=x.clientWidth+1&&x.querySelector('span').scrollWidth<=x.querySelector('span').clientWidth+1),
          scroll:s.scrollHeight>s.clientHeight, selectedFill:getComputedStyle(selected).backgroundColor,
          plainFill:getComputedStyle(plain).backgroundColor, minTap:Math.min(t.height,...tiles.map(x=>x.getBoundingClientRect().height)) };
      });
      assert.ok(bounds.body<=bounds.viewport+1&&bounds.panelFits&&bounds.unclipped&&bounds.scroll,'no clipping and bounded vertical dropdown at '+width);
      assert.ok(bounds.selectedFill!=='rgba(0, 0, 0, 0)'&&bounds.plainFill==='rgba(0, 0, 0, 0)'&&bounds.minTap>=44,'selected indicator and tap targets at '+width);
      await link('Initial Baseball home').waitFor();
      await link('Discover').waitFor();
      await link('My Account').waitFor();
      const last = strip.getByRole('link').last();
      const discoverBefore=await link('Discover').boundingBox();
      await last.focus();
      assert.ok(await last.evaluate(e=>document.activeElement===e));
      assert.ok(await strip.evaluate(e=>e.scrollTop>0),'keyboard focus scrolls last option into view');
      assert.deepEqual(await link('Discover').boundingBox(),discoverBefore,'top navigation stays fixed');
      await page.keyboard.press('Escape');
      assert.equal(await dropdown.getAttribute('open'),null);
      assert.ok(await trigger.evaluate(e=>document.activeElement===e),'Escape restores trigger focus');
      await page.keyboard.press('Enter'); await strip.waitFor();
      await page.mouse.click(1,200); // outside the bounded panel, even when it overlays the game
      assert.equal(await dropdown.getAttribute('open'),null,'outside pointer dismisses');
      await open();
      await link('Discover').focus();
      assert.equal(await dropdown.getAttribute('open'),null,'focus departure dismisses');
      await open();
      mode='one';
      await strip.locator('a[href="'+tiles[0].href+'"]').click();
      await page.waitForURL(base+tiles[0].href);
      await open();
      await strip.locator('[aria-current="page"]').waitFor();
      assert.equal(await strip.locator('[aria-current="page"]').getAttribute('href'),tiles[0].href);
      await page.keyboard.press('Escape');
      assert.equal(await dropdown.getAttribute('open'),null,'Escape closes the admitted menu');
      const heading = page.getByRole('heading', {name:'A long synthetic lineup title (2010s/2020s)', exact:true});
      await heading.waitFor();
      assert.equal(await page.locator('.compact-puzzle-meta time').getAttribute('datetime'),date);
      assert.equal(await page.locator('.official-date-selector, .compact-puzzle-identity details').count(),0);
      const headerBounds = await page.evaluate(() => {
        const h=document.querySelector('.your-nine-refined .your-nine-header').getBoundingClientRect();
        const status=document.querySelector('.your-nine-refined').getBoundingClientRect();
        const center=document.querySelector('.your-nine-current-average').getBoundingClientRect();
        const points=document.querySelector('.your-nine-refined > .at-bat-count').getBoundingClientRect();
        const title=document.querySelector('.compact-puzzle-identity h1');
        const band=document.querySelector('.daily-gameplay-header-refined').getBoundingClientRect();
        const navigation=document.querySelector('.player-navigation').getBoundingClientRect();
        return {bandFlush:Math.abs(band.top-navigation.bottom)<=1,
          pageFits:document.documentElement.scrollWidth<=innerWidth+1,titleFits:title.scrollWidth<=title.clientWidth+1,
          statusFits:h.right<=center.left+1&&center.right<=points.left+1&&Math.abs(center.x+center.width/2-status.x-status.width/2)<=1};
      });
      assert.deepEqual(headerBounds,{bandFlush:true,pageFits:true,titleFits:true,statusFits:true},'long title/date/progress at '+width);
      await page.goto(base+firstPath+'?date=2026-12-15');
      await open();
      await strip.getByRole('link').last().waitFor();
      await page.waitForFunction(()=>document.querySelectorAll('.featured-lineup-tile').length===2);
      assert.equal(await strip.locator('[aria-current]').count(),0,'different date cannot select named tile');
      mode='failed';
      const failedRead = page.waitForResponse(r=>new URL(r.url()).pathname==='/api/featured-lineups');
      await page.goto(base+'/archive');
      // Featured data loads on intent. Pointer position after navigation is not a reliable trigger.
      await trigger.focus();
      assert.equal((await failedRead).status(),503);
      const catalog = page.getByRole('list', {name:'Playable official lineups'});
      const firstGame = catalog.getByRole('link').first();
      await firstGame.focus();
      assert.ok(await firstGame.evaluate(n=>document.activeElement===n));
      assert.equal(await firstGame.getAttribute('href'),'/fixture');
      assert.equal(await firstGame.locator('.lineup-badge').innerText(),'16');
      const geometry = await catalog.getByRole('link').evaluateAll(links => links.map(a=>{
        const box=a.getBoundingClientRect();
        const title=a.querySelector('strong').getBoundingClientRect();
        const action=a.querySelector('.lineup-action').getBoundingClientRect();
        return box.height>=44 && box.left>=0 && box.right<=innerWidth+1 &&
          a.scrollWidth<=a.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth+1 &&
          (title.right<=action.left+1 || title.bottom<=action.top+1);
      }));
      assert.deepEqual(geometry,[true,true],'Discover rows and actions fit at '+width);
      const days = page.getByRole('group',{name:'Recent Daily Nine games'});
      const visible = await days.evaluate(node => {
        const box=node.getBoundingClientRect();
        return [...node.querySelectorAll('a')].filter(a=>{
          const r=a.getBoundingClientRect();
          return r.left>=box.left-1&&r.right<=box.right+1&&r.height>=44;
        }).map(a=>a.getAttribute('href'));
      });
      assert.equal(visible[0],'/date-0');
      if(width>=390) assert.equal(visible.length,5);
      const grid=page.getByRole('group',{name:'Choose a Daily Nine game'});
      assert.equal(await grid.locator('button:disabled').count(),21);
      const resume=grid.getByRole('button',{name:/Day 15.*Resume/});
      await resume.press('Enter');
      assert.equal(await resume.getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('.daily-selection a').getAttribute('href'),'/date-1');
      await grid.getByRole('button',{name:/Day 14.*Results/}).click();
      assert.equal(await page.locator('.daily-selection a').getAttribute('href'),'/date-2');
      const views=page.getByRole('group',{name:'My Games views'});
      await views.getByRole('button',{name:'My Stats'}).press('Enter');
      const stats=page.locator('.account-result-stats');
      await stats.waitFor({state:'visible'});
      assert.equal(await page.getByText('Saved list fixture').isVisible(),false);
      await stats.locator('summary').click();
      assert.ok(await stats.locator('details[open]').isVisible());
      assert.ok(await stats.evaluate(node=>document.documentElement.scrollWidth<=innerWidth+1 &&
        node.scrollWidth<=node.clientWidth+1 && node.querySelector('.decade-track').clientWidth>0 &&
        [...node.querySelectorAll('dd')].every(cell=>cell.scrollWidth<=cell.clientWidth+1)), 'stats fit at '+width);
      await views.getByRole('button',{name:'Games',exact:true}).click();
      assert.ok(await page.getByText('Saved list fixture').isVisible());
      await open();
      await page.waitForFunction(()=>document.querySelectorAll('.featured-lineup-tile').length===1);
      assert.equal(await strip.locator('[aria-current]').count(),0);
      assert.equal(await link('Discover').getAttribute('aria-current'),'location');
      mode='empty';
      // A late retry from the failed Archive fixture can arrive during navigation.
      const emptyRead = page.waitForResponse(r=>new URL(r.url()).pathname==='/api/featured-lineups'
        && r.request().headers().referer === base + '/results');
      await page.goto(base+'/results');
      await trigger.focus();
      assert.equal((await emptyRead).status(),200);
      await open();
      assert.equal(await link('My Account').getAttribute('aria-current'),'page');
      const before = reads;
      await page.goto(base+'/admin/daily');
      await page.getByRole('button',{name:'Play fixture'}).waitFor();
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter), 'auto',
        'admin does not reserve player navigation space');
      assert.equal(await strip.count(),0);
      await page.goto(base+'/create');
      await link('Create').waitFor();
      assert.equal(await strip.count(),0);
      assert.equal(reads,before,'no ticker read in admin or while editing');
      assert.deepEqual(await link('Discover').boundingBox(),discoverBefore,'Create keeps the navigation aligned');
      await page.locator('.featured-lineup-dropdown summary').click();
      await strip.waitFor();
      assert.equal(await page.locator('.featured-lineup-strip a[href="/"]').count(),1);
      assert.deepEqual(errors,[]);
    } finally { await context.close(); }
  }
  console.log('PASS featured navigation: actual React/CSS, 320/390/430/641/768/850/851/960/1280/1440px, delayed/failed/empty/many, identity, keyboard, excluded routes; simulated metadata only.');
} finally {
  await browser?.close();
  if (server) { server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); }
  await rm(temp,{recursive:true,force:true});
}
