import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const app = dirname(fileURLToPath(import.meta.url));
const reference = 'docs/engineering/web-visual-system.md';
const guide = readFileSync(join(app, '../../..', reference), 'utf8').replaceAll('\r\n', '\n');

function inventory(dir = '') {
  return readdirSync(join(app, dir), { withFileTypes: true }).flatMap(entry => {
    const path = dir + entry.name;
    if (entry.isDirectory()) return inventory(path + '/');
    return entry.isFile() && /\.(?:tsx|jsx|css)$/.test(path) &&
      !/\.(?:test|spec|test-fixtures)\./.test(entry.name) ? [path] : [];
  });
}

function paths(row) {
  return Array.from(row.matchAll(/`([^`\n]+\.(?:jsx|tsx|css))`/g), match => match[1]);
}

function rows(section) {
  const block = guide.split('\n## ' + section + '\n')[1]?.split('\n## ')[0];
  assert.ok(block, 'Missing ' + section + ' in ' + reference);
  return block.split('\n').filter(line => line.startsWith('| ') && paths(line).length);
}

// Compare JSX tags, ignoring comments, strings, generic types and closing tags.
// This is a direct-use index. The route and state review still covers aliases and wrappers.
function uses(files) {
  const tags = new Map();
  for (const path of files) {
    if (path.endsWith('.css')) continue;
    const source = ts.createSourceFile(path, readFileSync(join(app, path), 'utf8'), ts.ScriptTarget.Latest);
    function visit(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(source);
        if (!tags.has(tag)) tags.set(tag, []);
        tags.get(tag).push(path);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return tags;
}

const files = inventory().sort();
const tags = uses(files);

it('maps every web UI file and retires stale paths', () => {
  const documented = guide.split('\n').filter(line => line.startsWith('| ')).flatMap(paths);
  assert.deepEqual([...new Set(documented)].sort(), files, 'Update the affected journey or pattern in ' + reference);
});

it('maps each native table separately, even multiple tables in one file', () => {
  const owners = rows('Table families').map(row => paths(row.split('|')[2])[0]);
  assert.deepEqual(owners.sort(), tags.get('table'), 'Update Table families in ' + reference);
});

it('keeps direct callers of the shared controls current', () => {
  const listed = new Set();
  for (const row of rows('Shared controls')) {
    const tag = row.split('|')[1].trim().replaceAll('`', '');
    assert.ok(!listed.has(tag) && tags.has(tag), 'Duplicate or unused control in ' + reference + ' — ' + tag);
    listed.add(tag);
    assert.deepEqual(paths(row).sort(), [...new Set(tags.get(tag))], 'Update callers of ' + tag + ' in ' + reference);
  }
  for (const [tag, callers] of tags) {
    if (/^[A-Z]/.test(tag) && new Set(callers).size > 1) {
      assert.ok(listed.has(tag), 'Map shared JSX tag ' + tag + ' in ' + reference);
    }
  }
  for (const tag of ['DailyNineYourNine', 'CompletedBoxScore', 'ScoreBreakdownRow', 'ScoreBreakdownChart',
    'PlayerNavigation', 'FeaturedLineupDropdown', 'SearchInput', 'ResultsDropdown', 'CustomLineupShareLink', 'ScoreDistribution']) {
    assert.ok(listed.has(tag), 'Missing required control in ' + reference + ' — ' + tag);
  }
});

it('keeps the shared style consumer list current', () => {
  const actual = new Map();
  for (const path of files.filter(path => path.endsWith('.css'))) {
    const css = readFileSync(join(app, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, token] of css.matchAll(/var\(\s*(--ib-[\w-]+|--surface-sage)(?=[\s,)])/g)) {
      if (!actual.has(token)) actual.set(token, new Set());
      actual.get(token).add(path);
    }
  }
  for (const row of rows('Shared style consumers')) {
    const token = row.split('|')[1].trim().replaceAll('`', '');
    assert.ok(actual.has(token), 'Duplicate or unused variable ' + token + ' in ' + reference);
    assert.deepEqual(paths(row).sort(), [...actual.get(token)], 'Update sheets using ' + token + ' in ' + reference);
    actual.delete(token);
  }
  assert.deepEqual([...actual.keys()], [], 'Map new shared style references in ' + reference);
});
