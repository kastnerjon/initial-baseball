import { isDeepStrictEqual } from 'node:util';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createFileSystemCanonicalIdResolver, createFileSystemCanonicalRuntimeAccessor } from '../dist/runtime/index.js';

const runtimeDirectory = resolve('reports/canonical-runtime-payload');
const accessor = createFileSystemCanonicalRuntimeAccessor(runtimeDirectory);
const players = accessor.getPlayerIndex();
const byLahman = new Map(players.map(player => [player.lahmanPlayerId, player]));
const issues = [];

check(players.length === 13620, `Expected 13620 runtime players, found ${players.length}.`);

const representativePlayers = [
  ['ortizda01', 'David Ortiz', 'hitter', 1997, 2016],
  ['riverma01', 'Mariano Rivera', 'pitcher', 1995, 2013],
  ['ohtansh01', 'Shohei Ohtani', 'two-way', 2018, 2025],
  ['griffke02', 'Ken Griffey Jr.', 'hitter', 1989, 2010],
  ['wrighda03', 'David Wright', 'hitter', 2004, 2018],
  ['mayswi01', 'Willie Mays', 'hitter', 1948, 1973],
  ['camparo01', 'Roy Campanella', 'hitter', 1937, 1957],
  ['bankser01', 'Ernie Banks', 'hitter', 1953, 1971],
  ['davisjd01', 'JD Davis', 'hitter', 2017, 2025],
  ['sabatcc01', 'CC Sabathia', 'pitcher', 2001, 2019],
];

for (const [lahmanId, displayName, playerType, firstSeason, lastSeason] of representativePlayers) {
  const index = byLahman.get(lahmanId);
  if (!index) {
    issues.push(`Missing representative player ${lahmanId}.`);
    continue;
  }
  const reveal = accessor.getReveal(index.playerId);
  check(index.displayName === displayName, `${lahmanId} index display name mismatch.`);
  check(reveal.displayName === displayName, `${lahmanId} display name mismatch.`);
  check(reveal.playerType === playerType, `${lahmanId} player type mismatch.`);
  check(reveal.career.firstSeason === firstSeason, `${lahmanId} first season mismatch.`);
  check(reveal.career.lastSeason === lastSeason, `${lahmanId} last season mismatch.`);
  check(reveal.seasons.length === reveal.career.seasonCount, `${lahmanId} season count mismatch.`);
  check((reveal.career.teamIdentities?.length ?? 0) > 0, `${lahmanId} career team identities missing.`);
  check(index.teamIdentities?.length === reveal.career.teamIdentities?.length, `${lahmanId} index team identities differ.`);
  check(!Object.hasOwn(reveal, 'legalName'), `${lahmanId} reveal leaks legalName.`);
  check(reveal.seasons.every(row => row.teamIds.length === row.teamIdentities?.length), `${lahmanId} season team identity coverage mismatch.`);
}

const benTaylorIds = ['taylobe02', 'taylobe99', 'taylobe03'];
const benTaylors = benTaylorIds.map(id => byLahman.get(id));
check(benTaylors.every(Boolean), 'One or more Ben Taylor identities are missing.');
check(new Set(benTaylors.map(player => player?.playerId)).size === benTaylorIds.length, 'Ben Taylor identities collapsed.');
const benTaylorReveals = benTaylors.filter(Boolean).map(player => accessor.getReveal(player.playerId));
check(new Set(benTaylorReveals.map(reveal => `${reveal.career.firstSeason}:${reveal.career.lastSeason}`)).size === benTaylorReveals.length, 'Ben Taylor career ranges do not distinguish identities.');
check(benTaylorReveals.every(reveal => reveal.displayName === 'Ben Taylor'), 'Ben Taylor display names changed unexpectedly.');

const teamCases = [
  ['riverma01', 1999, 'NYA', 'NYY', 'New York Yankees'],
  ['ohtansh01', 2021, 'LAA', 'LAA', 'Los Angeles Angels'],
  ['wrighda03', 2004, 'NYN', 'NYM', 'New York Mets'],
  ['mayswi01', 1973, 'NYN', 'NYM', 'New York Mets'],
];
for (const [lahmanId, season, sourceTeamId, abbreviation, displayName] of teamCases) {
  const player = byLahman.get(lahmanId);
  if (!player) continue;
  const row = accessor.getReveal(player.playerId).seasons.find(candidate => candidate.season === season);
  const identity = row?.teamIdentities?.find(team => team.sourceTeamId === sourceTeamId);
  check(identity?.abbreviation === abbreviation, `${lahmanId} ${season} team display mismatch.`);
  check(identity?.displayName === displayName, `${lahmanId} ${season} team display name mismatch.`);
}

const ortiz = byLahman.get('ortizda01');
if (ortiz) {
  check(accessor.requireCanonicalPlayerId('chadwick:0fa4c972') === ortiz.playerId, 'David Ortiz legacy redirect failed.');
  check(accessor.getReveal(ortiz.playerId).career.advanced?.ops?.toFixed(3) === '0.931', 'David Ortiz OPS regression failed.');
}
const mays = byLahman.get('mayswi01');
if (mays) {
  const reveal = accessor.getReveal(mays.playerId);
  check(reveal.career.advanced?.ops?.toFixed(3) === '0.940', 'Willie Mays career OPS regression failed.');
  check(reveal.seasons.find(season => season.season === 1954)?.advanced?.ops != null, 'Willie Mays 1954 OPS is missing.');
}
const campanella = byLahman.get('camparo01');
if (campanella) {
  const reveal = accessor.getReveal(campanella.playerId);
  check(reveal.career.advanced?.ops?.toFixed(3) === '0.859', 'Roy Campanella career OPS regression failed.');
  check(reveal.seasons.find(season => season.season === 1944)?.advanced?.ops?.toFixed(3) === '0.963', 'Roy Campanella 1944 OPS regression failed.');
}
const banks = byLahman.get('bankser01');
if (banks) {
  const reveal = accessor.getReveal(banks.playerId);
  check(reveal.career.advanced?.onBasePercentage?.toFixed(3) === '0.330', 'Ernie Banks career OBP regression failed.');
  check(reveal.career.advanced?.ops?.toFixed(3) === '0.830', 'Ernie Banks career OPS regression failed.');
  check(reveal.seasons.find(season => season.season === 1953)?.advanced?.onBasePercentage?.toFixed(3) === '0.385', 'Ernie Banks 1953 OBP regression failed.');
}

for (const [id, year, expected] of [
  ['abreubo01', 2006, 'PHI,NYY'],
  ['piazzmi01', 1998, 'LAD,FLA,NYM'],
  ['alyeabr01', 1972, 'OAK,STL,OAK'],
]) {
  const player = byLahman.get(id);
  check(Boolean(player), 'Missing chronology regression: ' + id);
  if (!player) continue;
  const reveal = accessor.getReveal(player.playerId);
  check(reveal.seasons.find(row => row.season === year)?.teamIdentities?.map(team => team.abbreviation).join(',') === expected,
    'Sourced season chronology mismatch: ' + id);
  if (id === 'abreubo01') check(reveal.career.teamIdentities?.map(team => team.abbreviation).join(',') === 'HOU,PHI,NYY,LAA,LAD,NYM',
    'Abreu fabricated career return regression.');
}

const redirectPayload = JSON.parse(readFileSync(resolve(
  runtimeDirectory,
  'legacy-redirects.json',
)));
// Resolve against the independently loaded search index, including IDs that
// have no legacy key. A legacy fallback must not silently pass generated QA.
check(isDeepStrictEqual(redirectPayload.canonicalPlayerIds, players.map(p => p.playerId)),
  'Compact player IDs differ from the generated index.');
const resolveId = createFileSystemCanonicalIdResolver(runtimeDirectory);
const keys = [...players.map(p => p.playerId), ...Object.keys(redirectPayload.redirects),
  ...redirectPayload.excludedRedirects.map(row => row.legacyPlayerId), 'missing:qa'];
check(keys.every(key => isDeepStrictEqual(resolveId(key), accessor.resolvePlayerId(key))),
  'ID-only resolution mismatch.');
const indexBytes = statSync(resolve(runtimeDirectory, 'player-index.json')).size;
const redirectBytes = statSync(resolve(runtimeDirectory, 'legacy-redirects.json')).size;
console.log(`Checked ${keys.length} ID resolutions. Compact read ${redirectBytes} bytes, full read ${indexBytes + redirectBytes} bytes.`);

// Diagnostic only. Never gate CI on shared runner timing.
const full = [], compact = [];
for (let i = 0; i < 3; i++) {
  if (i !== 1) full.push(cpuFor(() => createFileSystemCanonicalRuntimeAccessor(runtimeDirectory).resolvePlayerId));
  compact.push(cpuFor(() => createFileSystemCanonicalIdResolver(runtimeDirectory)));
  if (i === 1) full.push(cpuFor(() => createFileSystemCanonicalRuntimeAccessor(runtimeDirectory).resolvePlayerId));
}
const median = times => times.sort((a, b) => a - b)[1];
console.log(`Median CPU ms for fresh ID resolution on this runner, full ${median(full)}, compact ${median(compact)}.`);

function cpuFor(load) {
  const start = process.cpuUsage();
  const lookup = load();
  for (const key of keys) lookup(key);
  const elapsed = process.cpuUsage(start);
  return Math.round((elapsed.user + elapsed.system) / 100) / 10;
}

const excluded = redirectPayload.excludedRedirects.find(entry => entry.legacyPlayerId === 'chadwick:5a9b12f9');
check(excluded?.reason === 'target_has_no_runtime_reveal', 'Expected excluded redirect is missing or changed.');
check(accessor.resolvePlayerId('chadwick:5a9b12f9').status === 'excluded', 'Excluded redirect resolved unexpectedly.');

if (issues.length > 0) {
  console.error(issues.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Verified ${players.length} canonical runtime players, representative records, corrected team displays, redirects, and same-name identities.`);
}

function check(condition, message) {
  if (!condition) issues.push(message);
}
