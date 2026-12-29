// Browser-only input regression. Mount the real gate and game with synthetic
// account and AB9 data, never a live identity, hosted attempt or remote origin.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { verifyCreators } from './qa-public-creators.mjs';
import { resolvedFixture, verifyResolvedDetails } from './qa-resolved-at-bat.mjs';

export async function verifyForegroundTaps(engines) {
  const web = fileURLToPath(new URL('../', import.meta.url));
  const req = createRequire(new URL('../package.json', import.meta.url));
  const { build } = createRequire(createRequire(req.resolve('vitest/package.json')).resolve('vite'))('esbuild');
  const id = 'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
  const bundle = await build({
    stdin: { resolveDir: web, loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client';
      import {AccountLineupGate} from './app/components/AccountLineupGate';
      import {CustomLineupGame} from './app/custom/CustomLineupGame';
      import {AtBatCard} from './app/components/AtBatCard';
      const id = '${id}';
      const root = createRoot(document.getElementById('root'));
      import {CommunityDiscover} from './app/archive/CommunityDiscover';
      import {DiscoverSources} from './app/components/presentation/DiscoverSources';
      window.showDirectory = (creator, mine = false) => root.render(<section className="official-discover">
        <DiscoverSources selected={mine ? 'mine' : creator ? null : 'community'}/>
        <CommunityDiscover key={mine ? 'mine' : creator ?? 'all'} creator={creator} mine={mine}/></section>);
      ${resolvedFixture}
      root.render(
        <AccountLineupGate lineupId={id} initiallyGuest={false}>
          <CustomLineupGame puzzleId={id}/>
        </AccountLineupGate>);` },
    bundle:true, write:false, platform:'browser', format:'iife', jsx:'automatic',
    define:{'process.env.NODE_ENV':'"production"'},
  });
  const atBats = Array.from({length:9}, (_,i) => ({pitchNumber:i+1, initials:'AB'}));
  const opening = {
    puzzleId:id, attemptMode:'reserved', strikeLimit:3, rulesetVersion:'points-v4', atBats,
    progressionToken:'fixture-0',
    hintBundle:{pitchNumber:9,revealedCount:0,
      hints:['main_decade','teams','position','stats'].map((hintType,i) => ({
        slot:i+1, hintType, hintLabel:hintType, hintValue:'fixture '+(i+1),
      })),
      checkpoints:[1,2,3,4].map(revealedCount => ({revealedCount,progressionToken:'fixture-'+revealedCount})),
    },
    attemptProgress:{strikeCount:0,completedAtBats:atBats.slice(0,8).map(row => ({
      ...row,outcome:'HR',resolution:'correct',wrongGuesses:0,hintsRevealed:0,
    }))},
  };
  for (const engine of engines) {
    const browser = await engine.launch({headless:true});
    try {
      const page = await browser.newPage({viewport:{width:390,height:844}, hasTouch:true, isMobile:true, serviceWorkers:'block'});
      page.setDefaultTimeout(7000);
      const base = 'http://127.0.0.1:4173';
      const unexpected = [];
      let reads = 0, opens = 0, release;
      const hold = new Promise(resolve => { release = resolve; });
      await page.route('**/*', async route => {
        const url = route.request().url();
        if (url === base+'/') return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width"><div id="root"></div>'});
        if (url === base+'/api/account/game-context?lineupId='+id) {
          if (++reads > 1) await hold;
          return route.fulfill({json:{accountId:'123e4567-e89b-42d3-a456-426614174099',saveScope:'a'.repeat(64),result:null}});
        }
        if (url === base+'/api/custom-lineup/challenges/'+id+'/attempt/bootstrap') {
          opens++;
          return route.fulfill({json:opening});
        }
        unexpected.push(new URL(url).pathname);
        return route.abort();
      });
      await page.goto(base+'/');
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      const hint = page.locator('.button-hint');
      await hint.tap();
      await page.locator('.hint-slot.revealed-hint').first().waitFor();
      await hint.tap();
      await page.locator('.hint-slot.revealed-hint').nth(1).waitFor();
      const depth = () => page.locator('.hint-slot.revealed-hint').count();
      assert.equal(await depth(),2);
      const contextRead = response => new URL(response.url()).pathname === '/api/account/game-context';
      const check = page.waitForRequest(contextRead);
      const checked = page.waitForResponse(contextRead);
      // Recreate the mobile window sequence during a real touch gesture.
      await page.evaluate(() => {
        window.dispatchEvent(new Event('blur'));
        window.addEventListener('pointerdown', () => window.dispatchEvent(new Event('focus')));
      });
      try {
        await hint.tap();
        await check;
        assert.equal(await hint.isVisible(),true);
        assert.equal(await depth(),3,'The third tap must reveal exactly one clue before the account read returns');
        await page.locator('.button-give-up').tap();
        await page.getByRole('button',{name:'Cancel',exact:true}).tap();
        assert.equal(await page.locator('.give-up-confirmation-yes').count(),0);
        await page.locator('.your-nine-header').tap();
        await page.locator('.your-nine-header[aria-expanded=true]').waitFor();
      } finally { release(); }
      await checked;
      assert.equal(await depth(),3);
      assert.equal(reads,2);
      assert.equal(opens,1);
      assert.deepEqual(unexpected,[]);
      console.log('PASS '+engine.name()+' active Custom AB9 pointer/focus, local hint, cancel and scorecard');
      await verifyResolvedDetails(page);
      assert.equal(reads,2);
      assert.equal(opens,1);
      assert.deepEqual(unexpected,[]);
      console.log('PASS '+engine.name()+' resolved career and score disclosures');
      await verifyCreators(page,id);
      assert.deepEqual(unexpected,[]);
      console.log('PASS '+engine.name()+' public creator links and withdrawal');
    } finally { await browser.close(); }
  }
}
