// DEV ONLY. A minimal in-browser stand-in for the Artifact `db` (docs/contract/db.d.ts), copied
// in spirit from tests/fake-db.mjs. Loaded only through src/dev/stubs.js on localhost.
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const merge = (base, patch) => {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : clone(v);
  return out;
};

export function createFakeDb(seed = {}) {
  const docs = new Map(Object.entries(seed).map(([p, b]) => [p, clone(b)]));
  const listeners = new Set();
  const writes = [];
  const parent = (path) => path.slice(0, path.lastIndexOf('/'));
  const docSnap = (path) => {
    const body = docs.get(path);
    const data = clone(body);
    return { id: path.split('/').pop(), exists: body !== undefined, data: () => data, metadata: { fromCache: false, hasPendingWrites: false } };
  };
  const querySnap = (c) => {
    const ds = [...docs.keys()].filter((p) => parent(p) === c).sort().map(docSnap);
    return { docs: ds, size: ds.length, empty: !ds.length, docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } };
  };
  const notify = (c) => { for (const l of listeners) if (l.collection === c) l.next(querySnap(c)); };
  const write = async (op, path, data) => {
    if (op !== 'delete' && !isObj(data)) throw { code: 'invalid_argument', message: 'body must be an object' };
    writes.push({ op, path, data: clone(data) });
    if (op === 'set') docs.set(path, clone(data));
    else if (op === 'update') {
      if (!docs.has(path)) throw { code: 'invalid_argument', message: 'update requires an existing document' };
      docs.set(path, merge(docs.get(path), data));
    } else docs.delete(path);
    notify(parent(path));
  };
  let minted = 0;
  const docRef = (path) => ({
    id: path.split('/').pop(), path,
    get: async () => docSnap(path),
    set: (d) => write('set', path, d), update: (d) => write('update', path, d), delete: () => write('delete', path),
  });
  const collRef = (path) => ({
    path,
    doc: (id) => docRef(`${path}/${id ?? `id${++minted}`}`),
    get: async () => querySnap(path),
    onSnapshot(next) {
      const l = { collection: path, next };
      listeners.add(l);
      setTimeout(() => { if (listeners.has(l)) next(querySnap(path)); }, 150);
      return () => listeners.delete(l);
    },
  });
  return { db: { doc: docRef, collection: collRef }, writes, docs };
}
