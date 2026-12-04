import { vi, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { dailyEligiblePlayers } from '@initial-baseball/baseball-data';
import { rankPlayersByRecognizability, createCanonicalDailyLineupCandidates } from '@initial-baseball/daily';
import { resolveCanonicalPlayerId } from './serverCanonicalData';
import { processDailyNotification } from './serverDailyBatch';
vi.mock('server-only', () => ({}));
// Optional disposable PostgreSQL fixture. The application has no PGlite dependency.
it.skipIf(!process.env.DAILY_TEST_PGLITE_ROOT)(
  '15 through app services and SQL',
  async () => {
    const { PGlite } = createRequire(process.env.DAILY_TEST_PGLITE_ROOT + '/package.json')(
      '@electric-sql/pglite',
    );
    const pg = new PGlite();
    await pg.exec(
      'create role anon; create role authenticated; create role service_role;create schema net;create table net.sent(body jsonb);create function net.http_post(url text,body jsonb,timeout_milliseconds int) returns bigint language sql as $$insert into net.sent values ($2) returning 1::bigint$$;',
    );
    for (const f of fs
      .readdirSync('../../supabase/migrations')
      .sort()
      .filter((f) => /^(20261105221000|20261105233000|20261115192342|20261204010000)/.test(f)))
      await pg.exec(fs.readFileSync('../../supabase/migrations/' + f, 'utf8'));
    async function q(sql, args = []) {
      return (await pg.query(sql, args)).rows;
    }
    let lose = true;
    const db = {
      async rpc(name, args) {
        const rows = await q(
          'select * from ' +
            name +
            '(' +
            Object.keys(args)
              .map((k, i) => k + '=> $' + (i + 1))
              .join(',') +
            ')',
          Object.values(args),
        );
        if (name.startsWith('issue') && lose) {
          lose = false;
          throw Error('lost reply');
        }
        return { data: name.startsWith('issue') ? rows : rows[0][name], error: null };
      },
      from(table) {
        let op = 'select * from ' + table,
          where = [],
          params = [],
          write = false;
        function param(x) {
          params.push(typeof x === 'object' ? JSON.stringify(x) : x);
          return '$' + params.length;
        }
        return {
          select() {
            return this;
          },
          eq(k, v) {
            where.push(k + '=' + param(v));
            return this;
          },
          insert(obj) {
            op =
              'insert into ' +
              table +
              '(' +
              Object.keys(obj) +
              ') values (' +
              Object.values(obj).map(param) +
              ')';
            write = true;
            return this;
          },
          update(obj) {
            op = 'update ' + table + ' set ' + Object.entries(obj).map(([k, v]) => k + '=' + param(v));
            write = true;
            return this;
          },
          single() {
            return this.maybeSingle();
          },
          async maybeSingle() {
            const rows = await q(
              'with x as (' +
                op +
                (where.length ? ' where ' + where.join(' and ') : '') +
                (write ? ' returning *' : '') +
                ') select to_jsonb(x) v from x',
              params,
            );
            return { data: rows[0]?.v ?? null, error: null };
          },
        };
      },
    };
    const ids = createCanonicalDailyLineupCandidates(
      rankPlayersByRecognizability(dailyEligiblePlayers),
      resolveCanonicalPlayerId,
    )
      .slice(0, 9)
      .map((x) => x.canonicalPlayerId);
    const items = Array.from({ length: 15 }, (_, i) => ({
      puzzleDate: '2030-01-01',
      editionKey: 'test-' + i,
      editionNumber: i + 2,
      title: 'Fixture ' + i,
      canonicalPlayerIds: ids,
    }));
    const b = (await q('select private.prepare_daily_batch($1) b', [JSON.stringify(items)]))[0].b;
    async function run() {
      await q("select private.dispatch_daily_batch($1,'https://fixture.vercel.app')", [b]);
      for (const { body } of await q('delete from net.sent returning body'))
        await processDailyNotification(db, body.ticket, true);
    }
    const count = async () =>
      Number((await q('select count(*) n from private.daily_batch_items where puzzle_id is not null'))[0].n);
    await run();
    expect(await count()).toBe(0);
    await q(
      "select private.approve_daily_schedule_and_issue($1,private.daily_batch_report($1)->>'reviewDigest')",
      [b],
    );
    await run();
    expect(await count()).toBe(14);
    await run();
    expect(await count()).toBe(15);
    expect((await q('select puzzle_id from official_daily_publications')).length).toBe(15);
    await pg.close();
  },
  120000,
);
