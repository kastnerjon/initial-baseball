import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export async function verifyCreators(page,puzzleId) {
  const key = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  await page.addStyleTag({content:readFileSync(new URL('../app/archive/discover.css',import.meta.url),'utf8')});
  let name = 'José';
  let count = 0;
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
  name = 'Renamed';
  await page.evaluate(k => window.showDirectory(k),key);
  await page.getByRole('heading',{name:'Lineups by Renamed'}).waitFor();
  assert.equal(await link.count(),0);
  name = '';
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await page.getByText('No public lineups available.',{exact:false}).first().waitFor();
  assert.equal(await page.locator('.lineup-row').count(),0);
  assert.equal(count,3);
}
