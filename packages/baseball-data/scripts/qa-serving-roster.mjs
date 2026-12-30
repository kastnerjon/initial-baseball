import { deepStrictEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareRoster } from '../dist/prepareRoster.js';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const raw = read('../src/generated/players.json');
const teams = read('../src/generated/team-history-overrides.json');
const saves = read('../src/generated/pitcher-saves.json');
const built = read('../dist/generated/serving-players.json');
const previous = () => prepareRoster(JSON.parse(raw), JSON.parse(teams), JSON.parse(saves));
const current = () => JSON.parse(built);
const expected = previous();
const actual = current();

ok(expected.length > 0, 'Missing player inputs');
deepStrictEqual(actual, expected, 'Built roster must match all corrected fields in source order');
console.log(`Verified all ${actual.length} serving rows including aliases, teams, saves and eligibility.`);

// Compare the two in-memory paths on the same inputs. Do not gate on runner speed.
const samples = [[], []];
for (let pair = 0; pair < 9; pair += 1) {
  for (const index of [pair % 2, 1 - pair % 2]) {
    const start = process.cpuUsage();
    const rows = index === 0 ? previous() : current();
    const { user, system } = process.cpuUsage(start);
    ok(rows.length === expected.length);
    samples[index].push((user + system) / 1000);
  }
}
const median = (values) => values.sort((a, b) => a - b)[4].toFixed(1);
console.log(`Median roster parse + preparation CPU ms: previous ${median(samples[0])}, built ${median(samples[1])}`);
console.log(`Roster JSON bytes: inputs ${Buffer.byteLength(raw + teams + saves)}, built ${Buffer.byteLength(built)}`);
