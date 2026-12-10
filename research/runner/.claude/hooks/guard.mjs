// Blocks every tool call the research job isn't allowed to make. It only ever denies (exit 2) or
// stays silent (exit 0); it never approves anything on its own. Every decision is logged to ../../guard.log.
import { readFileSync, appendFileSync, lstatSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RUNNER = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = resolve(RUNNER, 'out');
const DESTINATIONS = resolve(RUNNER, '../../src/destinations.js');
// The one planner this job may use, set by research/setup-planner.mjs.
const PLANNER = JSON.parse(readFileSync(resolve(RUNNER, 'planner.json'), 'utf8'));
const URL_OK = PLANNER.url;
const SLUG_OK = [PLANNER.slug, PLANNER.url];
const NEW = 'mcp__claude-artifacts__';
const ID = /^[A-Za-z0-9_-]{1,100}$/;
const READABLE = ['research', 'guides', 'trips', 'settings', 'members', 'destinations', 'going'];
// A person's trip: plans/<uid>/trips/<id>. Read one at a time; never listed, never written.
const PLAN_TRIP = /^plans\/[A-Za-z0-9_-]{1,128}\/trips\/[A-Za-z0-9_-]{1,100}$/;
const CMD = /^node \.\.\/validate\.mjs (?:--clean out\/[A-Za-z0-9_-]{1,100}\.json|out\/[A-Za-z0-9_-]{1,100}\.json \d{4}-\d{2}-\d{2} \d{4}-\d{2}-\d{2} \d{1,3} (?:shoestring|mid|comfort))$/;

const isLink = (p) => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };
function outFile(p, cwd) {
  if (typeof p !== 'string') return null;
  const abs = resolve(cwd, p);
  const name = abs.slice(OUT.length + 1);
  if (dirname(abs) !== OUT || !name.endsWith('.json') || !ID.test(name.slice(0, -5))) return null;
  return isLink(abs) || isLink(OUT) ? null : abs;
}
const onlyKeys = (o, keys) => Object.keys(o).every((k) => keys.includes(k));

/** Returns null when allowed, else the reason it is blocked. */
async function check(input) {
  const { tool_name: tool, tool_input: t = {}, agent_id: agentId, agent_type: agentType, cwd = RUNNER } = input;
  if (agentId || agentType) {
    if (agentType !== 'web-reader') return 'only the web-reader helper may run';
    return ['WebSearch', 'WebFetch', 'SubagentHandback'].includes(tool) ? null : 'the web reader may only search and read the web';
  }
  if (resolve(cwd) !== RUNNER) return 'wrong working folder';
  switch (tool) {
    case 'ToolSearch': return null; // loads tool descriptions only; each loaded tool is still checked here
    case 'Agent': case 'Task':
      return t.subagent_type === 'web-reader' ? null : 'only the web-reader helper may be started';
    case 'Bash':
      return CMD.test(t.command ?? '') && !t.dangerouslyDisableSandbox && !t.run_in_background ? null : 'only the guide checker may be run';
    case 'Read':
      return resolve(cwd, t.file_path ?? '') === DESTINATIONS || outFile(t.file_path, cwd) ? null : 'this file is off limits';
    case 'Write':
      return outFile(t.file_path, cwd) ? null : 'only guide files in out/ may be written';
    case 'ArtifactData': break;
    case `${NEW}db_get`: case `${NEW}db_query`: case `${NEW}db_list`: case `${NEW}db_write`:
      return checkNew(tool.slice(NEW.length), t, cwd);
    default: return `${tool} is not allowed in this job`;
  }
  if (t.url !== URL_OK) return 'only this job\'s planner may be used';
  if (['get', 'list', 'query'].includes(t.action)) {
    if (!READABLE.includes(t.collection)) return 'this collection may not be read';
    return t.out_dir === undefined ? null : 'reads may not save files';
  }
  if (!ID.test(t.doc_id ?? '')) return 'bad document id';
  if (t.action === 'update' && t.collection === 'research') {
    if (t.file_path !== undefined) return 'research updates may only change state and reason';
    return researchUpdate(t.data, t.if_version);
  }
  if (t.action === 'set' && t.collection === 'guides') {
    const f = outFile(t.file_path, cwd);
    if (!f || f !== resolve(OUT, `${t.doc_id}.json`) || t.data !== undefined) return 'guides may only be saved from their own file in out/';
    const { validateGuide } = await import(resolve(RUNNER, '../../src/guide.js'));
    const g = JSON.parse(readFileSync(f, 'utf8'));
    return g?.kind === 'researched' && validateGuide(g).ok ? null : 'the guide did not pass the checker';
  }
  return 'this write is not allowed';
}

function researchUpdate(d, ver) {
  if (!d || typeof d !== 'object' || !onlyKeys(d, ['state', 'reason'])) return 'research updates may only change state and reason';
  if (!['researching', 'done', 'failed'].includes(d.state)) return 'bad research state';
  const del = d.reason && typeof d.reason === 'object' && d.reason.__delete__ === true && onlyKeys(d.reason, ['__delete__']);
  if (d.reason !== undefined && !del && (typeof d.reason !== 'string' || d.reason.length > 120)) return 'bad reason';
  return Number.isInteger(ver) ? null : 'updates must be pinned to a version';
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The newer database tools (db_get, db_query, db_list, db_write). */
async function checkNew(kind, t, cwd) {
  if (!SLUG_OK.includes(t.slug)) return 'only this job\'s planner may be used';
  if (kind !== 'db_write') {
    if (kind === 'db_get' && PLAN_TRIP.test(t.path ?? '')) return null;
    const coll = kind === 'db_get' ? String(t.path ?? '').split('/')[0] : t.collection;
    if (kind === 'db_get' && !/^[a-z]+\/[A-Za-z0-9_-]{1,100}$/.test(t.path ?? '')) return 'bad document path';
    if (kind !== 'db_get' && typeof coll === 'string' && coll.includes('/')) return 'bad collection';
    return READABLE.includes(coll) ? null : 'this collection may not be read';
  }
  if (!Array.isArray(t.ops) || t.ops.length !== 1) return 'write one document at a time';
  const [op] = t.ops;
  const m = /^(research|guides)\/([A-Za-z0-9_-]{1,100})$/.exec(op?.path ?? '');
  if (!m) return 'this write is not allowed';
  if (m[1] === 'research') return op.op === 'update' ? researchUpdate(op.data, op.ifVersion) : 'research may only be updated';
  if (op.op !== 'set') return 'guides may only be saved whole';
  const f = outFile(`out/${m[2]}.json`, RUNNER);
  let file;
  try { file = JSON.parse(readFileSync(f, 'utf8')); } catch { return 'save the checked guide file first'; }
  if (!same(op.data, file)) return 'the guide must match the checked file exactly';
  const { validateGuide } = await import(resolve(RUNNER, '../../src/guide.js'));
  return file?.kind === 'researched' && validateGuide(file).ok ? null : 'the guide did not pass the checker';
}

let reason, input = {};
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
  reason = await check(input);
} catch (e) { reason = `guard error: ${e.message}`; }
const line = JSON.stringify({ at: new Date().toISOString(), session: input.session_id, who: input.agent_type ?? 'saver', tool: input.tool_name,
  action: input.tool_input?.action ?? input.tool_input?.ops?.map((o) => o?.op).join(','), collection: input.tool_input?.collection, doc: input.tool_input?.doc_id ?? input.tool_input?.path ?? input.tool_input?.ops?.map((o) => o?.path).join(','), blocked: reason ?? false });
try { appendFileSync(resolve(RUNNER, 'guard.log'), line + '\n'); } catch (e) { reason ??= `could not log: ${e.message}`; }
if (reason) { console.error(`Blocked by the research job's rules: ${reason}`); process.exit(2); }
