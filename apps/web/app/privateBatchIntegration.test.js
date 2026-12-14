import { vi, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { dailyEligiblePlayers } from '@initial-baseball/baseball-data';
import { rankPlayersByRecognizability, createCanonicalDailyLineupCandidates } from '@initial-baseball/daily';
import { resolveCanonicalPlayerId } from './serverCanonicalData';
import { processDailyNotification } from './serverDailyBatch';
import { processNamedDailyCommand } from './serverNamedDailyCommand';
import { createOfficialDailyEditorialDraft, renameOfficialDailyEditorialDraft } from './serverOfficialDailyEditorialDrafts';
import * as canonicalLookup from './canonicalDailyPlayerLookup';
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
      .filter((f) => /^(20260721143000|20260923021950|20260925012000|20260929155000|20261013160000|20261105221000|20261105233000|20261115192342|20261204010000|20261204175000)/.test(f)))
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
          gt(k, v) {
            where.push(k + '>' + param(v));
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
    async function dispatch(batchId = b) {
      await q("select private.dispatch_daily_batch($1,'https://fixture.vercel.app')", [batchId]);
    }
    async function deliver() {
      for (const { body } of await q('delete from net.sent returning body'))
        await processDailyNotification(db, body.ticket, true);
    }
    async function run(batchId = b) {
      await dispatch(batchId);
      await deliver();
    }
    const report = async (batchId = b) =>
      (await q('select private.daily_batch_report($1) r', [batchId]))[0].r;
    const count = async () =>
      Number((await q('select count(*) n from private.daily_batch_items where puzzle_id is not null'))[0].n);
    await run();
    expect(await count()).toBe(0);
    const firstReview = await report();
    const originalDigest = firstReview.reviewDigest;
    await q('select private.approve_daily_schedule_and_issue($1,$2)', [b, originalDigest]);
    const changed = firstReview.items[1].preview;
    const revisedItem = { ...items[1], title: 'Revised fixture' };
    await renameOfficialDailyEditorialDraft(
      db, changed.occurrenceId, changed.revision, revisedItem.title, 'chatops:assistant',
    );
    await run();
    // One committed publication lost its reply; another draft changed after approval.
    expect(await count()).toBe(13);
    expect((await q('select puzzle_id from official_daily_publications')).length).toBe(14);
    await dispatch();
    await q('select private.re_review_daily_batch_item($1,2,$2)', [b, JSON.stringify(revisedItem)]);
    const originalLookup = canonicalLookup.getCanonicalDailyPlayer;
    const correctedLookup = vi.spyOn(canonicalLookup, 'getCanonicalDailyPlayer').mockImplementation(id => {
      const player = originalLookup(id);
      return player && id === ids[0] ? { ...player, displayName: player.displayName + ' (corrected)' } : player;
    });
    try {
      // The old ticket for the edited draft cannot authorize a new write.
      // The already-issued lost reply must reconcile despite the live name change.
      await deliver();
    } finally {
      correctedLookup.mockRestore();
    }
    expect(await count()).toBe(14);
    expect((await report()).items[1]).toMatchObject({
      preview: null, approvedAt: null, verifiedPuzzleId: null, priorReviewCount: 1,
    });
    await run();
    const nextReview = await report();
    expect(nextReview.reviewDigest).not.toBe(originalDigest);
    expect(nextReview.items[1].preview.title).toBe(revisedItem.title);
    await expect(q('select private.approve_daily_schedule_and_issue($1,$2)', [b, originalDigest])).rejects.toThrow();
    await q('select private.approve_daily_schedule_and_issue($1,$2)', [b, nextReview.reviewDigest]);
    await run();
    expect(await count()).toBe(15);
    const publications = await q(
      'select puzzle_id,puzzle_date::text,edition_key,edition_number,title from official_daily_publications',
    );
    expect(publications).toHaveLength(15);
    const finalReport = await report();
    for (const [index, entry] of finalReport.items.entries()) {
      const expected = index === 1 ? revisedItem : items[index];
      expect(entry.position).toBe(index + 1);
      expect(entry.approvalDigest).toBe(index === 1 ? nextReview.reviewDigest : originalDigest);
      expect(publications.find(row => row.puzzle_id === entry.verifiedPuzzleId)).toMatchObject({
        puzzle_date: expected.puzzleDate,
        edition_key: expected.editionKey,
        edition_number: expected.editionNumber,
        title: expected.title,
      });
      expect(entry.verifiedPuzzleId).toBe('daily-ed-v1-' + firstReview.items[index].preview.occurrenceId);
    }
    // An identical draft owned by a different editor must never be adopted.
    const foreignItem = { ...items[0], editionKey: 'foreign-editor', editionNumber: 17 };
    await createOfficialDailyEditorialDraft(db, foreignItem, 'other-editor');
    const foreignBatch = (await q('select private.prepare_daily_batch($1) b', [JSON.stringify([foreignItem])]))[0].b;
    await run(foreignBatch);
    expect((await report(foreignBatch)).items[0]).toMatchObject({
      preview: null, needsAttention: true, verifiedPuzzleId: null,
    });
    expect((await q('select status,revision,created_by from official_daily_editorial_drafts where edition_key=$1', ['foreign-editor']))[0])
      .toMatchObject({ status: 'draft', revision: 0, created_by: 'other-editor' });
    await pg.exec(fs.readFileSync('../../supabase/migrations/20261211170000_named_daily_production_chatops.sql', 'utf8'));
    async function named(namedAction, inputs, accept = () => {}) {
      const command = (await q('select private.prepare_named_daily_command($1) id', [
        JSON.stringify({ namedAction, ...inputs }),
      ]))[0].id;
      const read = async () => (await q('select private.read_named_daily_command($1) state', [command]))[0].state;
      async function deliverNamed() {
        expect((await q('select private.dispatch_named_daily_command_production($1) sent', [command]))[0].sent)
          .toBe(true);
        const [{ body }] = await q('delete from net.sent returning body');
        expect(Object.keys(body)).toEqual(['ticket']);
        expect(await processNamedDailyCommand(db, body.ticket, true)).toBe(true);
      }
      await deliverNamed();
      const state = await read();
      expect(state.result).toBeNull();
      expect(state.review.action).toBe(namedAction);
      accept(state.review);
      await q('select private.approve_named_daily_command($1,$2)', [command, state.reviewDigest]);
      await deliverNamed();
      return (await read()).result;
    }

    const namedDraft = { ...items[0], editionNumber: 18, editionKey: 'named-command' };
    const created = await named('create', namedDraft, review => {
      expect(review.selections.map(slot => slot.canonicalPlayerId)).toEqual(ids);
    });
    const occurrenceId = created.occurrenceId;
    expect(created).toMatchObject({ status: 'created', revision: 0 });
    expect(await named('schedule', { occurrenceId, expectedRevision: 0 }))
      .toMatchObject({ status: 'scheduled', revision: 1 });
    expect((await q('select puzzle_id from official_daily_publications')).length).toBe(15);

    const revisedRoster = [...ids].reverse();
    expect(await named('revise', {
      occurrenceId, expectedRevision: 1, title: 'Revised named fixture', canonicalPlayerIds: revisedRoster,
    }, review => expect(review.current).toMatchObject({ status: 'scheduled', revision: 1 })))
      .toMatchObject({ status: 'updated', revision: 2 });
    expect((await q('select status,title from official_daily_editorial_drafts where occurrence_id=$1', [occurrenceId]))[0])
      .toEqual({ status: 'draft', title: 'Revised named fixture' });

    expect(await named('schedule', { occurrenceId, expectedRevision: 2 }))
      .toMatchObject({ status: 'scheduled', revision: 3 });
    const puzzleId = 'daily-ed-v1-' + occurrenceId;
    expect(await named('issue', { occurrenceId, expectedRevision: 3 }))
      .toEqual({ status: 'created', puzzleId });
    const [frozen] = await q('select title,clue_snapshot from official_daily_publications where puzzle_id=$1', [puzzleId]);
    expect(frozen.title).toBe('Revised named fixture');
    expect(frozen.clue_snapshot.pitches.map(pitch => pitch.canonicalPlayerId)).toEqual(revisedRoster);
    await pg.close();
  },
  120000,
);

it.skipIf(!process.env.DAILY_TEST_PGLITE_ROOT)(
  'primary schedule is atomic, exact and distinct from secondary issuance',
  async () => {
    const { PGlite } = createRequire(process.env.DAILY_TEST_PGLITE_ROOT + '/package.json')(
      '@electric-sql/pglite',
    );
    const pg = new PGlite();
    try {
      await pg.exec('create role anon; create role authenticated; create role service_role; create schema net; create table net.sent(url text,body jsonb,timeout_ms int); create function net.http_post(url text,body jsonb,timeout_milliseconds int) returns bigint language sql as $body$insert into net.sent values ($1,$2,$3) returning 1::bigint$body$;');
      for (const f of fs.readdirSync('../../supabase/migrations').sort().filter(f =>
        /^(20260721143000|20260923021950|20260925012000|20260929155000|20261013160000|20261105221000|20261105233000|20261115192342|20261204010000|20261204175000|20261204200000)/.test(f))) {
        await pg.exec(fs.readFileSync('../../supabase/migrations/' + f, 'utf8'));
      }
      await pg.exec(fs.readFileSync('../../supabase/tests/primary_daily_batch_schedule.sql','utf8'));
      const rows = (await pg.query('select count(*)::int as count from public.daily_editorial_puzzles')).rows;
      expect(rows[0].count).toBe(0);
      await pg.exec(fs.readFileSync('../../supabase/tests/private_daily_batches.sql','utf8'));
      await pg.exec(fs.readFileSync('../../supabase/tests/primary_daily_production_admission.sql','utf8'));
      // Stubbed network only: prove the production dispatch is fixed-origin and ticket-only.
      const batch = (await pg.query("select private.prepare_primary_daily_batch($1) as b", [
        JSON.stringify([{puzzleDate:'2099-12-30',canonicalPlayerIds:Array.from({length:9},(_,i)=>'fixture-'+i),schedule:true}]),
      ])).rows[0].b;
      expect((await pg.query("select private.dispatch_primary_daily_batch_production($1) as n",[batch])).rows[0].n).toBe(1);
      const sent = (await pg.query('select * from net.sent')).rows;
      expect(sent).toHaveLength(1);
      expect(sent[0].url).toBe('https://initial-baseball-web.vercel.app/admin/daily/editions/batch');
      expect(Object.keys(sent[0].body)).toEqual(['ticket']);
      expect(sent[0].timeout_ms).toBe(30000);
    } finally { await pg.close(); }
  }, 120000,
);

it.skipIf(!process.env.DAILY_TEST_PGLITE_ROOT)(
  'stages ranked issuance without enabling it or rewriting historical publications',
  async () => {
    const { PGlite } = createRequire(process.env.DAILY_TEST_PGLITE_ROOT + '/package.json')(
      '@electric-sql/pglite',
    );
    const pg = new PGlite();
    const apply = (name) => pg.exec(fs.readFileSync('../../supabase/migrations/' + name, 'utf8'));
    const pitches = Array.from({ length: 9 }, (_, index) => ({
      pitchNumber: index + 1, canonicalPlayerId: 'fixture-' + index,
    }));
    const snapshot = { schemaVersion: 1, hintLayout: [1, 2, 3, 4], pitches };
    const selections = pitches.map(({ pitchNumber, canonicalPlayerId }) => ({
      slot: pitchNumber, canonicalPlayerId,
    }));
    const id = (edition) => '00000000-0000-4000-8000-00000000000' + edition;
    const puzzleId = (edition) => 'daily-ed-v1-' + id(edition);
    async function issue(edition, { version = 2, revision = 1, clues = snapshot } = {}) {
      const issuer = version === 2 ? 'issue_official_daily_editorial_draft_v2' : 'issue_official_daily_editorial_draft';
      return (await pg.query('select * from public.' + issuer + '($1, $2, $3)', [
        id(edition), revision, JSON.stringify(clues),
      ])).rows[0];
    }

    try {
      await pg.exec('create role anon; create role authenticated; create role service_role bypassrls');
      await apply('20261105221000_create_official_daily_publications.sql');
      await apply('20261105233000_create_official_daily_editorial_drafts.sql');
      for (const edition of [2, 3, 4, 5, 6]) {
        await pg.query(`insert into public.official_daily_editorial_drafts
          (occurrence_id, puzzle_date, puzzle_number, edition_key, edition_number, title, selections, created_by, updated_by)
          values ($1, $2, 100, $3, $4, 'Fixture', $5, 'test', 'test')`,
        [id(edition), edition === 6 ? '2000-01-01' : '2099-01-01',
          'fixture-' + edition, edition, JSON.stringify(selections)]);
        await pg.query(`update public.official_daily_editorial_drafts set status = 'scheduled', revision = 1
          where occurrence_id = $1`, [id(edition)]);
      }

      await apply('20261115192342_guard_official_daily_editorial_future_date.sql');
      await apply('20261214090000_stage_official_daily_competition_mode.sql');
      await pg.exec('set role service_role');
      expect(await issue(2, { version: 1 })).toEqual({ status: 'created', puzzle_id: puzzleId(2) });
      await pg.exec('reset role');
      const permissions = await pg.query(`select
        has_function_privilege(role, 'public.issue_official_daily_editorial_draft_v2(uuid,integer,jsonb)', 'EXECUTE') as allowed
        from unnest(array['anon', 'authenticated', 'service_role']) as roles(role)`);
      expect(permissions.rows.map(({ allowed }) => allowed)).toEqual([false, false, false]);

      const activate = '20261214090100_activate_official_daily_competition_mode.sql';
      await expect(apply(activate)).rejects.toMatchObject({ code: '23502' });
      await pg.exec('rollback');
      await pg.query(`update public.official_daily_publications set competition_mode = 'legacy-practice'
        where puzzle_id = $1`, [puzzleId(2)]);
      await apply(activate);
      const granted = await pg.query(`select
        has_function_privilege('service_role', 'public.issue_official_daily_editorial_draft(uuid,integer,jsonb)', 'EXECUTE') as previous,
        has_function_privilege('service_role', 'public.issue_official_daily_editorial_draft_v2(uuid,integer,jsonb)', 'EXECUTE') as ranked`);
      expect(granted.rows).toEqual([{ previous: false, ranked: true }]);
      await expect(issue(3, { version: 1 })).rejects.toMatchObject({ code: '23502' });
      expect(await issue(3, { revision: 0 })).toEqual({ status: 'conflict', puzzle_id: null });
      expect(await issue(3, { clues: { ...snapshot, pitches: [...pitches].reverse() } }))
        .toEqual({ status: 'conflict', puzzle_id: null });
      expect(await issue(6)).toEqual({ status: 'conflict', puzzle_id: null });

      await pg.exec('set role service_role');
      expect(await issue(2)).toEqual({ status: 'existing', puzzle_id: puzzleId(2) });
      expect(await issue(3)).toEqual({ status: 'created', puzzle_id: puzzleId(3) });
      expect(await issue(3)).toEqual({ status: 'existing', puzzle_id: puzzleId(3) });
      expect(await issue(4)).toEqual({ status: 'created', puzzle_id: puzzleId(4) });
      await pg.exec('reset role');
      await expect(pg.query(`update public.official_daily_publications set competition_mode = 'invalid'
        where puzzle_id = $1`, [puzzleId(2)])).rejects.toMatchObject({ code: '23514' });
      const publications = await pg.query(`select puzzle_id, competition_mode, clue_snapshot
        from public.official_daily_publications order by puzzle_id`);
      expect(publications.rows).toEqual([
        { puzzle_id: puzzleId(2), competition_mode: 'legacy-practice', clue_snapshot: snapshot },
        { puzzle_id: puzzleId(3), competition_mode: 'ranked', clue_snapshot: snapshot },
        { puzzle_id: puzzleId(4), competition_mode: 'ranked', clue_snapshot: snapshot },
      ]);
      const expired = await pg.query('select status from public.official_daily_editorial_drafts where occurrence_id = $1', [id(6)]);
      expect(expired.rows).toEqual([{ status: 'scheduled' }]);
    } finally {
      await pg.close();
    }
  }, 30000,
);
