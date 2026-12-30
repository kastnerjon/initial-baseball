import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { prepareRoster } from '../src/prepareRoster.ts';

const directory = new URL('../src/generated/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, directory), 'utf8'));
const players = prepareRoster(
  read('players.json'),
  read('team-history-overrides.json'),
  read('pitcher-saves.json'),
);

// Turbo may run a package build and its tests in parallel.
const temporary = new URL(`serving-players.json.${process.pid}.tmp`, directory);
writeFileSync(temporary, JSON.stringify(players));
renameSync(temporary, new URL('serving-players.json', directory));
console.log(`Prepared ${players.length} serving players.`);
