import { it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';

// Optional disposable PostgreSQL, using the existing pinned CI-only PGlite dependency.
it.skipIf(!process.env.DAILY_TEST_PGLITE_ROOT)('active terminal population, atomic CAS and final reconciliation in PostgreSQL', async () => {
  const { PGlite } = createRequire(process.env.DAILY_TEST_PGLITE_ROOT + '/package.json')('@electric-sql/pglite');
  const pg = new PGlite();
  try {
    await pg.exec('create role anon; create role authenticated; create role service_role bypassrls;');
    const root = '../../supabase/';
    const versions = /^(20260917132147|20260918004822|20260918185110|20260919164818|20260925184454|20260925193811|20260926220726|20261007165115|20261105221000|20261117053000|20261117170000|20261117183000|20261120060000|20261205063000)_/;
    for (const f of fs.readdirSync(root + 'migrations').sort().filter(f => versions.test(f))) {
      await pg.exec(fs.readFileSync(root + 'migrations/' + f, 'utf8'));
    }
    await pg.exec(fs.readFileSync(root + 'tests/official_daily_active_results.sql', 'utf8'));
    expect((await pg.query('select count(*)::int n from public.daily_at_bat_results')).rows[0].n).toBe(0);
  } finally {
    await pg.close();
  }
}, 120000);
