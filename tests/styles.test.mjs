import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('research choice radios keep their own size inside setup and Planner settings', () => {
  // `.setup input` and `.planner-settings input` set width: 100%, which stretched the radios
  // across the card and pushed each label away from its button.
  const rule = css.match(/\.research-choice \.choice input\s*\{([^}]*)\}/);
  assert.ok(rule, 'a rule for .research-choice .choice input exists');
  assert.match(rule[1], /width:\s*20px/);
  assert.match(rule[1], /flex:\s*none/);
});

test('boarding-pass tokens and fonts', () => {
  assert.match(css, /--accent:\s*#1a73e8/);
  assert.match(css, /--free:\s*#0f7b6c/);
  assert.match(css, /--font-data:[^;]*IBM Plex Mono/);
  assert.match(html, /Space\+Grotesk/);
  assert.doesNotMatch(css + html, /Bricolage|family=Inter/);
});

test('dark mode is set by both the media query and data-theme', () => {
  assert.match(css, /prefers-color-scheme:\s*dark[\s\S]*:root:not\(\[data-theme="light"\]\)[\s\S]*--accent:/);
  assert.match(css, /:root\[data-theme="dark"\][\s\S]*--accent:/);
});

test('the map lets a vertical swipe scroll the page', () => {
  const rule = css.match(/\.map-box\s*\{([^}]*)\}/);
  assert.match(rule[1], /touch-action:\s*pan-y/);
});
