import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');

test('research choice radios keep their own size inside setup and Planner settings', () => {
  // `.setup input` and `.planner-settings input` set width: 100%, which stretched the radios
  // across the card and pushed each label away from its button.
  const rule = css.match(/\.research-choice \.choice input\s*\{([^}]*)\}/);
  assert.ok(rule, 'a rule for .research-choice .choice input exists');
  assert.match(rule[1], /width:\s*20px/);
  assert.match(rule[1], /flex:\s*none/);
});
