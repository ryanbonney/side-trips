import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'bundle-'));
execFileSync('node', ['scripts/bundle.mjs', dir], { stdio: 'pipe' });
const html = readFileSync(join(dir, 'side-trips.html'), 'utf8');
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];

test('bundle has no module syntax or source paths left', () => {
  assert.ok(!/^\s*import\s/m.test(html), 'import statement');
  assert.ok(!/^\s*export\s/m.test(script), 'export statement');
  assert.ok(!html.includes("from './"), "from './");
  assert.ok(!html.includes('from "../'));
  assert.ok(!html.includes('src/'), 'src/ path');
  assert.ok(!html.includes('stub='), 'stub=');
  assert.ok(!html.includes('localhost'), 'localhost');
  assert.ok(!html.includes('dev/stubs'), 'dev stubs');
  assert.ok(!html.includes('tests/fixtures'), 'fixtures');
  assert.ok(!html.includes('rel="stylesheet" href="src'), 'external css');
});

test('bundle is one small file that boots', () => {
  assert.ok(html.includes('boot('));
  assert.ok(html.includes('<style>'));
  assert.ok(Buffer.byteLength(html) < 800 * 1024);
});

test('module script parses', () => {
  const f = join(dir, 'script.mjs');
  writeFileSync(f, script);
  execFileSync('node', ['--check', f], { stdio: 'pipe' });
});
