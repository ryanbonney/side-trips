// Points the research job at one planner and prints the scheduled task's prompt.
// Usage: node research/setup-planner.mjs                 (print the prompt for the current planner)
//        node research/setup-planner.mjs <url> <slug>    (switch to another planner, then print)
// <url> is the planner's https://claude.ai/artifact/... link; <slug> is its database slug (a UUID),
// which Claude's db tools report as "slug" when they read that planner.
// research/runner/planner.json is kept out of git: each computer makes its own with this script.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNNER = resolve(HERE, 'runner');
const FILE = resolve(RUNNER, 'planner.json');
const [url, slug] = process.argv.slice(2);

if (url || slug) {
  if (!/^https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]{6,64}$/.test(url ?? '')) { console.error('first argument must be the planner link, https://claude.ai/artifact/...'); process.exit(1); }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(slug ?? '')) { console.error('second argument must be the database slug (a UUID)'); process.exit(1); }
  writeFileSync(FILE, JSON.stringify({ url, slug }, null, 2) + '\n');
}

let planner;
try { planner = JSON.parse(readFileSync(FILE, 'utf8')); } catch {
  console.error('No planner set yet. Run: node research/setup-planner.mjs <planner link> <database slug>');
  process.exit(1);
}
const prompt = readFileSync(resolve(HERE, 'writer-task.md'), 'utf8')
  .replace(/^<!--.*-->\n/, '')
  .replaceAll('{{PLANNER_URL}}', planner.url)
  .replaceAll('{{PLANNER_SLUG}}', planner.slug)
  .replaceAll('{{RUNNER_DIR}}', RUNNER);
process.stdout.write(prompt);
