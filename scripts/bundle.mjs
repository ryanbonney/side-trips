// Builds dist/side-trips.html: index.html + src/ graph from src/app.js as one file.
// Usage: node scripts/bundle.mjs [outDir]   (default: dist)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.argv[2] || join(ROOT, 'dist'));
const ENTRY = 'src/app.js';

const IMPORT_RE = /^import\s+(?:([\w$]+|\*\s+as\s+[\w$]+|\{[^}]*\})\s+from\s+)?['"]([^'"]+)['"];?[ \t]*(?:\/\/[^\n]*)?$/gm;
const EXPORT_DECL_RE = /^export\s+((?:async\s+)?function\*?|const|let|class)\s+([\w$]+)/gm;
const EXPORT_LIST_RE = /^export\s*\{([^}]*)\};?[ \t]*$/gm;

const idOf = (path) => '__m_' + path.replace(/[^\w]/g, '_');

function parse(path, lazy = new Set()) {
  let src = readFileSync(join(ROOT, path), 'utf8');
  if (path === ENTRY) src = stripDevStubs(src);
  if (path === 'src/ui/trip.js') src = stripFixturePage(src);
  const deps = [];
  const exports = [];
  src = src.replace(IMPORT_RE, (_all, clause, spec) => {
    const dep = relative(ROOT, resolve(ROOT, dirname(path), spec)).split('\\').join('/');
    deps.push(dep);
    if (!clause) return '';
    if (clause.startsWith('*')) return `const ${clause.replace(/^\*\s+as\s+/, '')} = ${idOf(dep)};`;
    if (clause.startsWith('{') && lazy.has(dep)) {
      // Back edge of an import cycle: the target is not built yet, so call through it lazily.
      return clause.slice(1, -1).split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
        const [orig, local = orig] = x.split(/\s+as\s+/);
        if (!new RegExp(`^export\\s+(async\\s+)?function\\*?\\s+${orig}\\b`, 'm').test(readFileSync(join(ROOT, dep), 'utf8'))) {
          throw new Error(`${path}: ${orig} is imported across a cycle but is not a function`);
        }
        return `function ${local}(...a) { return ${idOf(dep)}.${orig}(...a); }`;
      }).join('\n');
    }
    if (clause.startsWith('{')) {
      const parts = clause.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean)
        .map((s) => s.replace(/^([\w$]+)\s+as\s+([\w$]+)$/, '$1: $2'));
      return `const { ${parts.join(', ')} } = ${idOf(dep)};`;
    }
    return `const ${clause} = ${idOf(dep)}.default;`;
  });
  src = src.replace(EXPORT_DECL_RE, (_all, kind, name) => { exports.push(name); return `${kind} ${name}`; });
  src = src.replace(EXPORT_LIST_RE, (_all, list) => {
    for (const part of list.split(',').map((s) => s.trim()).filter(Boolean)) {
      const m = part.match(/^([\w$]+)(?:\s+as\s+([\w$]+))?$/);
      exports.push(m[2] ? `${m[2]}: ${m[1]}` : m[1]);
    }
    return '';
  });
  if (/^\s*(import|export)\b/m.test(src)) throw new Error(`${path}: unhandled import/export syntax`);
  return { path, src, deps, exports };
}

// The bundle must not be able to load dev stubs: replace the whole function.
function stripDevStubs(src) {
  const start = src.indexOf('function devStubs() {');
  if (start < 0) throw new Error('devStubs() not found in app.js');
  const end = src.indexOf('\n}\n', start) + 3;
  let before = src.slice(0, start).replace(/(\/\/[^\n]*\n)+$/, '');
  return before + 'function devStubs() {\n  return Promise.resolve(null);\n}\n' + src.slice(end);
}

// The localhost-only demo fixture page (fetches tests/fixtures) is not part of the bundle.
function stripFixturePage(src) {
  const start = src.indexOf('function fixturePage(');
  if (start < 0) throw new Error('fixturePage() not found in trip.js');
  const end = src.indexOf('\n}\n', start) + 3;
  src = src.slice(0, start) + src.slice(end);
  src = src.replace(/^\/\/ Dev-only fixture[^\n]*\n/m, '').replace(/^const fixture = [^\n]*\n/m, '');
  const call = /^.*fixturePage\(root, state, ctx\).*\n/m;
  if (!call.test(src)) throw new Error('fixturePage call not found in trip.js');
  return src.replace(call, '');
}

const mods = new Map();
const order = [];
const state = new Map();
function visit(path, trail = []) {
  if (state.get(path) === 'done') return;
  if (state.get(path) === 'busy') return;
  state.set(path, 'busy');
  const first = parse(path);
  const lazy = new Set(first.deps.filter((d) => state.get(d) === 'busy'));
  for (const d of first.deps) if (state.get(d) !== 'busy') visit(d, [...trail, path]);
  const m = parse(path, lazy);
  mods.set(path, m);
  state.set(path, 'done');
  order.push(path);
}
visit(ENTRY);

const code = order.map((p) => {
  const m = mods.get(p);
  const ret = m.exports.length ? `\n  return { ${m.exports.join(', ')} };\n` : '';
  const body = m.src.trim().split('\n').map((l) => (l ? '  ' + l : l)).join('\n');
  return `// module ${p.replace(/^src\//, '')}\nconst ${idOf(p)} = (() => {\n${body}\n${ret}})();`;
}).join('\n\n');

let html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const css = readFileSync(join(ROOT, 'src/ui/styles.css'), 'utf8');
html = html.replace(/<link rel="stylesheet" href="src\/ui\/styles\.css">/, () => `<style>\n${css}\n</style>`);
html = html.replace(/<script type="module">[\s\S]*?<\/script>/, () =>
  `<script type="module">\n${code.replace(/<\/script/gi, '<\\/script')}\n\nconst { boot } = ${idOf(ENTRY)};\nboot();\n</script>`);
if (html.includes('src/ui/styles.css') || html.includes("from './")) throw new Error('bundle still references src');

mkdirSync(outDir, { recursive: true });
const out = join(outDir, 'side-trips.html');
writeFileSync(out, html);
console.log(`${out} (${Math.round(Buffer.byteLength(html) / 1024)} KB, ${order.length} modules)`);
