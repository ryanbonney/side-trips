import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DB_RULES } from '../src/store.js';

const md = readFileSync(new URL('../HANDOFF.md', import.meta.url), 'utf8');
const caps = JSON.parse(md.match(/```json\n([\s\S]*?)\n```/)[1]);

test('HANDOFF capabilities match DB_RULES, profile scope and sample images', () => {
  assert.deepEqual(caps.db.rules, DB_RULES);
  assert.deepEqual(caps.user, { scopes: ['profile'] });
  assert.equal(caps.sample.images, true);
});

test('the research help on setup points to the HANDOFF section that exists', async () => {
  const { RESEARCH_HELP } = await import('../src/ui/research-choice.js');
  const section = RESEARCH_HELP.match(/"([^"]+)"/)[1];
  assert.ok(md.includes(`## ${section}`), section);
});
