import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export async function verifyCreators(page,puzzleId) {
  const key = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  await page.addStyleTag({content:readFileSync(new URL('../app/archive/discover.css',import.meta.url),'utf8')});
  let name = 'José';
  let count = 0;
  // The preceding Custom fixture left a signed-in attempt in this browser.
  let accountId = '123e4567-e89b-42d3-a456-426614174099';
  await page.route('**/api/account/session',route => route.fulfill({json:{accountId}}));
  await page.route('**/api/community?*',route => {
    count++;
    const creator = new URL(route.request().url()).searchParams.get('creator');
    const asOf = '2026-12-27T00:00:00Z';
    const item = { puzzleId,creatorKey:key,creator:name,title:'Queens 100%_club',
      plays:1,weekPlays:1,atBats:9,publishedAt:asOf,average:24 };
    return route.fulfill({json:{asOf,items:name && (!creator || creator === key) ? [item] : []}});
  });
  await page.evaluate(() => window.showDirectory(null));
  const link = page.locator('.lineup-creator');
  await link.waitFor();
  await page.locator('.lineup-action').filter({hasText:'Resume'}).waitFor();
  assert.equal(await link.getAttribute('href'),'/archive?tab=community&creator='+key);
  assert.equal(await page.locator('.lineup-primary').getAttribute('href'),'/custom/'+puzzleId);
  const input = page.locator('.community-filters input');
  for (const term of ['jose','100%_']) {
    await input.fill(term);
    await link.waitFor();
  }
  await input.fill('');
  for (const width of [320,390,1280]) {
    await page.setViewportSize({width,height:840});
    for (const selector of ['.lineup-creator','.lineup-action','.lineup-list li > button']) {
      const hit = await page.locator(selector).evaluate(el => {
        const box = el.getBoundingClientRect();
        return document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('a,button')?.className;
      });
      assert.equal(hit,selector === '.lineup-action' ? 'lineup-primary' : selector === '.lineup-creator' ? 'lineup-creator' : '');
    }
  }
  await link.focus();
  await page.evaluate(() => {
    document.addEventListener('click',event => {
      event.preventDefault();
      window.destination = event.target.closest('a')?.getAttribute('href');
    },{once:true});
  });
  await link.press('Enter');
  assert.equal(await page.evaluate(() => window.destination),'/archive?tab=community&creator='+key);
  assert.equal(count,1);
  accountId = null;
  name = 'Renamed';
  await page.evaluate(k => window.showDirectory(k),key);
  await page.getByRole('heading',{name:'Lineups by Renamed'}).waitFor();
  assert.equal(await link.count(),0);
  await page.locator('.lineup-action').filter({hasText:'Play'}).waitFor();
  name = '';
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await page.getByText('No public lineups available.',{exact:false}).first().waitFor();
  assert.equal(await page.locator('.lineup-row').count(),0);
  assert.equal(count,3);

  let personal = 0;
  accountId = '123e4567-e89b-42d3-a456-426614174099';
  await page.route('**/api/account/public-lineups',route => {
    personal++;
    const asOf = '2026-12-27T00:00:00Z';
    if (!accountId) return route.fulfill({status:401,json:{error:'authentication_required'}});
    return route.fulfill({json:{accountId,asOf,items:[{
      puzzleId,creatorKey:key,creator:'Renamed',title:'My Queens',plays:1,weekPlays:1,atBats:9,publishedAt:asOf,average:24,
    }]}});
  });
  await page.evaluate(() => window.showDirectory(null,true));
  await page.locator('.lineup-action').filter({hasText:'Resume'}).waitFor();
  assert.equal(await page.locator('.discover-tabs [aria-current]').getAttribute('href'),'/archive?tab=mine');
  for (const width of [320,390,1280]) {
    await page.setViewportSize({width,height:840});
    const fits = await page.locator('.discover-tabs a').evaluateAll(links => links.every(link => {
      const box = link.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && box.height >= 44
        && document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('a') === link;
    }));
    assert.equal(fits,true);
  }
  await input.fill('Queens');
  const length = page.getByRole('combobox',{name:'Lineup length'});
  const filters = page.getByRole('button',{name:/^Filter lineups/});
  assert.equal(await filters.getAttribute('aria-expanded'),'false');
  await filters.tap();
  await length.selectOption('3');
  assert.equal(await length.inputValue(),'3');
  await length.press('Escape');
  assert.equal(await filters.getAttribute('aria-expanded'),'false');
  assert.ok(await filters.evaluate(el=>document.activeElement===el));
  assert.equal(personal,1);
  accountId = null;
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await page.getByRole('link',{name:'Sign in',exact:true}).waitFor();
  assert.equal(await page.locator('.lineup-row').count(),0);
  assert.equal(personal,2);
  assert.equal(count,3);
}
