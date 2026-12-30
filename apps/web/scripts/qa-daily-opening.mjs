import assert from 'node:assert/strict';

const paths = ['/api/daily/comparison/at-bat', '/api/daily/leaderboard'];
const waitForReads = page => paths.map(path => page.waitForRequest(req => new URL(req.url()).pathname === path));

// Observe only the two existing reads. Never substitute a gameplay or comparison response.
export function watchOpeningReads(page) {
  const reads = [];
  const record = req => {
    const path = new URL(req.url()).pathname;
    if (paths.includes(path)) reads.push(path);
  };
  page.on('request', record);
  return async function dismiss(useEscape) {
    const done = page.getByRole('button', { name: 'Got it', exact: true });
    await done.waitFor();
    await page.locator('[data-active-lineup]').waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    assert.deepEqual(reads, [], 'First help is open. Neither score read should have started');
    await Promise.all([
      ...waitForReads(page),
      useEscape ? page.keyboard.press('Escape') : done.click(),
    ]);
    page.off('request', record);
    assert.deepEqual(reads.sort(), paths, 'Each opening score read should start once after dismissal');
    await page.waitForFunction(() => document.activeElement?.matches('.daily-how-to-trigger'));
  };
}

export async function verifyWebKitOpening(webkit, base, assertTutorialSeen) {
  const engine = await webkit.launch({ headless: true });
  try {
    const context = await engine.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    const dismiss = watchOpeningReads(page);
    await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
    await dismiss(false);
    await assertTutorialSeen(page);
    // The browser marker must release both reads on return without another click.
    // Observe the new document only, never a pending retry in the first one.
    await page.close();
    const returning = await context.newPage();
    returning.setDefaultTimeout(15_000);
    await Promise.all([...waitForReads(returning), returning.goto(base + '/', { waitUntil: 'domcontentloaded' })]);
    await assertTutorialSeen(returning, true);
  } finally {
    await engine.close();
  }
}
