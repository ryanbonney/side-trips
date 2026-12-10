import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const R = resolve(ROOT, 'research/runner');
// planner.json is kept out of git; on a fresh copy the tests use a stand-in planner and remove it afterwards.
const PFILE = resolve(R, 'planner.json');
const MADE = !existsSync(PFILE);
if (MADE) writeFileSync(PFILE, JSON.stringify({ url: 'https://claude.ai/artifact/TestPlanner1', slug: '00000000-0000-4000-8000-000000000000' }));
after(() => { if (MADE) rmSync(PFILE, { force: true }); });
const { url: U, slug: PSLUG } = JSON.parse(readFileSync(PFILE, 'utf8'));
const raw = (input) => spawnSync('node', [resolve(R, '.claude/hooks/guard.mjs')], { input }).status;
const run = (tool_name, tool_input = {}, extra = {}) => raw(JSON.stringify({ session_id: 'unit-test', cwd: R, tool_name, tool_input, ...extra }));
const db = (o) => run('ArtifactData', { url: U, ...o });
const reader = { agent_id: 'a1', agent_type: 'web-reader' };
const each = (want, list) => list.forEach((s, i) => assert.equal(s, want, `case ${i}`));

test('guard: the saver\'s allowed calls pass', () => {
  each(0, [
    run('ToolSearch', { query: 'select:ArtifactData' }),
    run('Agent', { subagent_type: 'web-reader', prompt: 'x' }),
    run('Bash', { command: 'node ../validate.mjs out/t-1.json 2027-03-20 2027-03-21 1 mid' }),
    run('Bash', { command: 'node ../validate.mjs --clean out/t-1.json' }),
    run('Read', { file_path: resolve(ROOT, 'src/destinations.js') }),
    run('Write', { file_path: resolve(R, 'out/t-1.json'), content: '{}' }),
    db({ action: 'query', collection: 'research' }),
    db({ action: 'get', collection: 'trips', doc_id: 't-1' }),
    db({ action: 'update', collection: 'research', doc_id: 't-1', data: { state: 'done', reason: { __delete__: true } }, if_version: 3 }),
  ]);
});

test('guard: everything else from the saver is blocked', () => {
  each(2, [
    run('WebSearch'), run('WebFetch'), run('Artifact'), run('Edit'), run('Skill'), run('mcp__gmail__send'),
    run('Agent', { subagent_type: 'general-purpose' }), run('Agent', {}),
    run('Bash', { command: 'echo guard-check' }), run('Bash', { command: 'grep x y' }),
    run('Bash', { command: 'node ../validate.mjs --clean out/t-1.json; ls' }),
    run('Bash', { command: 'node ../validate.mjs --clean out/t-1.json\nls' }),
    run('Read', { file_path: resolve(ROOT, 'HANDOFF.md') }),
    run('Write', { file_path: resolve(R, '.claude/settings.json') }),
    run('Write', { file_path: `${R}/out/../.claude/settings.json` }),
    run('Write', { file_path: resolve(R, 'out/x.mjs') }),
    db({ action: 'update', collection: 'trips', doc_id: 't-1', data: {}, if_version: 1 }),
    db({ action: 'set', collection: 'votes', doc_id: 't-1', data: {} }),
    db({ action: 'get', collection: 'votes', doc_id: 't-1' }),
    db({ action: 'get', collection: 'trips', doc_id: 't-1', out_dir: '/tmp' }),
    db({ action: 'delete', collection: 'guides', doc_id: 't-1', if_version: 1 }),
    db({ action: 'batch', writes: [] }),
    db({ action: 'set', collection: 'guides', doc_id: 't-1', data: {} }),
    db({ action: 'update', collection: 'research', doc_id: 't-1', data: { state: 'done' } }),
    db({ action: 'update', collection: 'research', doc_id: 't-1', data: { state: 'queued' }, if_version: 1 }),
    db({ action: 'update', collection: 'research', doc_id: 't-1', data: { state: 'done', requestedBy: 'x' }, if_version: 1 }),
    run('ArtifactData', { url: 'https://claude.ai/artifact/other', action: 'query', collection: 'research' }),
    run('ToolSearch', {}, { cwd: ROOT }),
  ]);
});

test('guard: a guide that fails the checker cannot be saved', () => {
  mkdirSync(resolve(R, 'out'), { recursive: true });
  const f = resolve(R, 'out/unit-test.json');
  writeFileSync(f, '{"kind":"researched"}');
  try { assert.equal(db({ action: 'set', collection: 'guides', doc_id: 'unit-test', file_path: f }), 2); } finally { rmSync(f, { force: true }); }
});

test('guard: the reader may only search and read the web', () => {
  each(0, ['WebSearch', 'WebFetch'].map((t) => run(t, {}, reader)));
  each(2, ['Bash', 'Read', 'Write', 'ArtifactData', 'Artifact', 'Agent', 'ToolSearch'].map((t) => run(t, {}, reader)));
  assert.equal(run('WebSearch', {}, { agent_id: 'a2', agent_type: 'general-purpose' }), 2);
});

test('guard: broken input is blocked; the reader copy matches', () => {
  assert.equal(raw('nope'), 2);
  assert.equal(readFileSync(resolve(R, '.claude/agents/web-reader.md'), 'utf8'), readFileSync(resolve(ROOT, '.claude/agents/web-reader.md'), 'utf8'));
});

const NEW = (tool, input) => run(`mcp__claude-artifacts__${tool}`, input);
const SLUG = PSLUG;

test('guard: newer database tools follow the same rules', () => {
  each(0, [
    NEW('db_query', { slug: SLUG, collection: 'research', where: [{ field: 'state', op: '==', value: 'queued' }] }),
    NEW('db_get', { slug: U, path: 'trips/t-1' }),
    NEW('db_list', { slug: SLUG, collection: 'members' }),
    NEW('db_write', { slug: SLUG, ops: [{ op: 'update', path: 'research/t-1', data: { state: 'failed', reason: 'x' }, ifVersion: 2 }] }),
  ]);
  each(2, [
    NEW('db_get', { slug: SLUG, path: 'votes/t-1' }),
    NEW('db_query', { slug: 'other-slug', collection: 'research' }),
    NEW('db_write', { slug: SLUG, ops: [{ op: 'update', path: 'trips/t-1', data: {}, ifVersion: 1 }] }),
    NEW('db_write', { slug: SLUG, ops: [{ op: 'merge', path: 'research/t-1', data: { state: 'done' } }] }),
    NEW('db_write', { slug: SLUG, ops: [{ op: 'update', path: 'research/t-1', data: { state: 'done' } }] }),
    NEW('db_write', { slug: SLUG, ops: [{ op: 'delete', path: 'guides/t-1', ifVersion: 1 }] }),
    NEW('db_write', { slug: SLUG, ops: [
      { op: 'update', path: 'research/t-1', data: { state: 'done' }, ifVersion: 2 },
      { op: 'update', path: 'research/t-2', data: { state: 'done' }, ifVersion: 2 }] }),
    NEW('db_write', { slug: SLUG, ops: [{ op: 'set', path: 'guides/no-file', data: { kind: 'researched' } }] }),
    NEW('declare_capabilities', { slug: SLUG }), NEW('delete_artifact', { slug: SLUG }), NEW('publish_version', {}),
  ]);
});

test("guard: the job reads a person's trip and who's going, and writes neither", () => {
  each(0, [
    NEW('db_get', { slug: SLUG, path: 'plans/u_Ab-1/trips/t-1' }),
    NEW('db_list', { slug: SLUG, collection: 'going' }),
    NEW('db_get', { slug: SLUG, path: 'going/u_Ab-1' }),
  ]);
  each(2, [
    NEW('db_get', { slug: SLUG, path: 'plans/u1/votes/t-1' }),
    NEW('db_get', { slug: SLUG, path: 'plans/u1/trips/t-1/x/y' }),
    NEW('db_get', { slug: SLUG, path: 'plans/../trips/t-1' }),
    NEW('db_list', { slug: SLUG, collection: 'plans/u1/trips' }),
    NEW('db_write', { slug: SLUG, ops: [{ op: 'update', path: 'plans/u1/trips/t-1', data: {}, ifVersion: 1 }] }),
    NEW('db_write', { slug: SLUG, ops: [{ op: 'set', path: 'going/u1', data: { 't-1': true } }] }),
  ]);
});

test('guard: a guide is saved only when it matches the checked file', () => {
  mkdirSync(resolve(R, 'out'), { recursive: true });
  const g = JSON.parse(readFileSync(resolve(ROOT, 'tests/fixtures/guide-researched.json'), 'utf8'));
  const f = resolve(R, 'out/unit-test-ok.json');
  writeFileSync(f, JSON.stringify(g));
  try {
    assert.equal(NEW('db_write', { slug: SLUG, ops: [{ op: 'set', path: 'guides/unit-test-ok', data: g }] }), 0);
    assert.equal(NEW('db_write', { slug: SLUG, ops: [{ op: 'set', path: 'guides/unit-test-ok', data: { ...g, tips: ['changed'] } }] }), 2);
  } finally { rmSync(f, { force: true }); }
});

test('setup-planner prints a complete prompt for the current planner', () => {
  const out = spawnSync('node', [resolve(ROOT, 'research/setup-planner.mjs')], { encoding: 'utf8' });
  assert.equal(out.status, 0);
  assert.ok(!out.stdout.includes('{{'), 'no placeholders left');
  assert.ok(out.stdout.includes(U) && out.stdout.includes(SLUG) && out.stdout.includes(R));
  assert.equal(spawnSync('node', [resolve(ROOT, 'research/setup-planner.mjs'), 'nope', 'x']).status, 1);
});
