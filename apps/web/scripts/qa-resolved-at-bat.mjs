// Reuse the isolated touch harness. No results, requests or real puzzle data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export const resolvedFixture = `
  const line = {kind:'pitcher',stats:{W:268,L:152,SV:4,K:2212,ERA:'2.86',WHIP:'1.18',IP:'3948.0'}};
  const reveal = {playerId:'fixture',displayName:'Jim Palmer',playerType:'pitcher',
    hallOfFame:'Hall of Fame · 1990',
    highlights:['Wins','K','Saves','IP','Lowest ERA','Lowest WHIP'].map((label,i) =>
      ({label,year:1975,display:['23','190','0','323.0','2.09','1.03'][i]})),
    primaryPosition:'P',yearsPlayedDisplay:'1965–1984',teamIds:['BAL'],
    career:{lines:[line]},seasons:[
      {season:1974,teamIds:['CIN'],lines:[line]},
      {season:1975,teamIds:['BAL','CIN','NYM'],lines:[line]}]};
  const comparison = {status:'success',ownPoints:0,resolvedAtBatCount:2,
    averagePoints:1.5,strictLowerAtBatRate:0,rulesetVersion:'points-v4',
    scoreHistogram:[0,0,1,0,1,0,0,0,0]};
  window.showResolved = (pitchNumber, status='success') => root.render(
    <div className="game-shell-refined" style={{padding:16}}>
      <AtBatCard rulesetVersion="points-v4" atBat={{pitchNumber,initials:'JP'}}
        state={{query:'',selectedPlayerId:null,revealCount:0,revealedHints:[],strikeCount:3,
          wrongGuesses:[],reveal,submittedResult:{kind:'strikeout',revealedCount:0,
            strikeCount:3,outcome:'K',source:'strikeout'}}}
        terminalAwardedPoints={0} comparison={status==='success' ? comparison : {status,ownPoints:0}}
        onNextPitch={() => window.showResolved(pitchNumber+1,'loading')}/>
    </div>);
`;

export async function verifyResolvedDetails(page) {
  const styles = ['styles','daily-shell','daily-game','daily-results','daily-score-distributions',
    'daily-scoreboard','daily-responsive','daily-refined-gameplay','player-surfaces'];
  await page.addStyleTag({content:styles.map(name =>
    readFileSync(new URL('../app/'+name+'.css',import.meta.url),'utf8')).join('\n')});
  await page.evaluate(() => window.showResolved(1));
  const career = page.getByRole('button',{name:'Full career stats',exact:true});
  const scores = page.getByRole('button',{name:'How others scored',exact:true});
  const details = page.locator('.player-season-stats');
  const chart = page.locator('.at-bat-distribution-disclosure');
  const check = async (trigger, panel, expanded) => {
    assert.equal(await trigger.getAttribute('aria-expanded'),String(expanded));
    assert.equal(await trigger.getAttribute('aria-controls'),await panel.getAttribute('id'));
    assert.equal(await panel.isVisible(),expanded);
    if (expanded) assert.ok(await panel.evaluate(el =>
      Math.abs(el.clientWidth-el.parentElement.clientWidth) <= 1
      && document.documentElement.scrollWidth <= innerWidth+1));
  };
  await career.waitFor();
  assert.equal(await page.locator('.player-reveal-meta').textContent(),'1965–1984 · Pitcher');
  assert.equal(await page.locator('.reveal-hall').innerText().then(t=>t.includes('1990')),true);
  assert.equal(await page.locator('.refined-career-grid dd').last().innerText(),'5.04');
  for (const width of [320,390,430,768,1280]) {
    await page.setViewportSize({width,height:800});
    const left = await career.boundingBox(), right = await scores.boundingBox();
    assert.ok(left.height>=44 && right.height>=44 && left.y===right.y && left.x+left.width<=right.x);
    await check(career,details,false);
    await check(scores,chart,false);
    await career.tap();
    await check(career,details,true);
    assert.equal(await details.locator('.reveal-highs dt').count(),6);
    assert.equal(await details.locator('.reveal-career-total').count(),1);
    const strip = details.locator('.player-reveal-stat-strip');
    assert.ok(await strip.evaluate(el => {
      el.scrollLeft = 0;
      const cells = [...el.querySelectorAll('.stat-team')];
      const expected = ['Team','CIN','BAL, CIN, NYM'];
      if (!expected.every(label => cells.some(cell => cell.textContent === label))) return false;
      const left = cells.map(cell => cell.getBoundingClientRect().left);
      const readable = () => cells.every((cell,i) => {
        const box = cell.getBoundingClientRect();
        if (Math.abs(box.left-left[i]) > 1) return false;
        for (const token of cell.textContent.matchAll(/[A-Z0-9]+/gi)) {
          const range = document.createRange();
          range.setStart(cell.firstChild,token.index);
          range.setEnd(cell.firstChild,token.index+token[0].length);
          const lines = [...range.getClientRects()].filter(rect => rect.width > 0);
          if (!lines.length || lines.some(rect => Math.abs(rect.top-lines[0].top) > 1
            || rect.left < box.left-1 || rect.right > box.right+1)) return false;
        }
        return true;
      });
      if (!readable()) return false;
      el.scrollLeft = el.scrollWidth;
      return (el.scrollWidth <= el.clientWidth || el.scrollLeft > 0) && readable();
    }), 'Team header and club codes stay intact and pinned at '+width+'px');
    await scores.tap();
    await check(career,details,false);
    await check(scores,chart,true);
    await career.press('Enter');
    await check(scores,chart,false);
    await check(career,details,true);
    await career.press('Space');
    await check(career,details,false);
  }
  await scores.tap();
  await page.getByRole('button',{name:'Next At Bat',exact:true}).tap();
  await page.getByText('Loading comparison…',{exact:true}).waitFor();
  await check(career,details,false);
  assert.equal(await scores.count(),0);
  await career.tap();
  await page.evaluate(() => window.showResolved(2));
  await scores.waitFor();
  await check(career,details,true);
  await check(scores,chart,false);
  await scores.tap();
  await page.evaluate(() => window.showResolved(2,'unavailable'));
  await scores.waitFor({state:'detached'});
  await page.evaluate(() => window.showResolved(2));
  await scores.waitFor();
  await check(scores,chart,false);
}
