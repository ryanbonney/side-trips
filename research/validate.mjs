// Checks a reader-produced guide before the writer saves it.
// Usage: node research/validate.mjs <file> <start> <end> <travellers> <tier>
//        node research/validate.mjs --clean <file>   (deletes a file inside research/runner/out/ only)
// forDates/travellers/tier come from the trip (the args), never from the web-derived file.
// On success the file is rewritten with those values, so the saved guide is exactly what was checked.
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateGuide } from '../src/guide.js';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), 'runner', 'out');
const fail = (errors) => { console.log(errors.join('\n')); process.exit(1); };
const args = process.argv.slice(2);

if (args[0] === '--clean') {
  const p = resolve(args[1] || '');
  if (!args[1] || !p.startsWith(OUT + sep)) fail(['--clean only deletes files inside research/runner/out/']);
  rmSync(p, { force: true });
  console.log('cleaned');
  process.exit(0);
}

const [file, start, end, travellers, tier] = args;
if (!file || !start || !end || !travellers || !tier) fail(['usage: validate.mjs <file> <start> <end> <travellers> <tier>']);

let g;
try { g = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { fail([`not valid JSON: ${e.message}`]); }
if (g === null || typeof g !== 'object' || Array.isArray(g)) fail(['guide must be an object']);
if (g.kind !== 'researched') fail(["kind must be 'researched'"]);

g.forDates = { start, end };
g.travellers = Number(travellers);
g.tier = tier;
const r = validateGuide(g);
if (!r.ok) fail(r.errors);
writeFileSync(file, JSON.stringify(g, null, 2));
console.log('ok');
