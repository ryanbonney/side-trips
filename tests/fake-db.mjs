// In-memory stand-in for the Artifact `db` namespace (docs/contract/db.d.ts).
// Mirrors only what src/store.js calls: db.doc / db.collection, CollectionReference.doc(id?),
// DocumentReference get/set/update/delete, Query.onSnapshot(next, error) -> Unsubscribe.
// Snapshot shapes follow DocumentSnapshot / QuerySnapshot. Own writes are delivered to
// listeners immediately (latency compensation), like the real store.

const SEG = /^[A-Za-z0-9_\-.~:@+]+$/;

function segments(path) {
  if (typeof path !== 'string' || path === '') throw new TypeError('path must be a non-empty string');
  const segs = path.split('/');
  for (const s of segs) {
    if (!SEG.test(s) || s === '.' || s === '..') throw new TypeError(`bad segment in ${path}`);
  }
  return segs;
}

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const deepFreeze = (o) => {
  if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); }
  return o;
};
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function merge(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : clone(v);
  }
  return out;
}

const dbError = (code, message = code) => ({ code, message });

export function createFakeDb() {
  const docs = new Map(); // path -> body
  const listeners = new Set(); // {collection, next, error, active}
  const writes = []; // {op, path, data}
  let minted = 0;
  const ctl = {
    silent: false, // never deliver snapshots (store unreachable)
    fromCache: false, // deliver first snapshots as unconfirmed
    failCollection: new Map(), // collection -> error code for onSnapshot
    failWrite: null, // error code for the next write
    subscriptions: [], // collection paths, in subscribe order
    writes,
    docs,
    listenerCount: () => [...listeners].filter((l) => l.active).length,
  };

  const docSnap = (path, meta = {}) => {
    const body = docs.get(path);
    const data = body === undefined ? undefined : deepFreeze(clone(body));
    return {
      id: path.split('/').pop(),
      exists: body !== undefined,
      data: () => data,
      metadata: { fromCache: false, hasPendingWrites: false, ...meta },
    };
  };

  const querySnap = (collection, meta) => {
    const ds = [...docs.keys()]
      .filter((p) => p.slice(0, p.lastIndexOf('/')) === collection)
      .sort()
      .map((p) => docSnap(p, meta));
    return {
      docs: ds,
      size: ds.length,
      empty: ds.length === 0,
      docChanges: () => ds.map((d, i) => ({ type: 'added', doc: d, oldIndex: -1, newIndex: i })),
      metadata: { fromCache: false, hasPendingWrites: false, ...meta },
    };
  };

  const notify = (collection) => {
    if (ctl.silent) return;
    for (const l of listeners) if (l.active && l.collection === collection) l.next(querySnap(collection));
  };

  // Push a write from "another viewer" or the research writer.
  ctl.remoteSet = (path, body) => {
    docs.set(path, clone(body));
    notify(path.slice(0, path.lastIndexOf('/')));
  };
  // Change a document on "another device" without delivering it to this page's listeners.
  ctl.hiddenSet = (path, body) => { docs.set(path, clone(body)); };
  // Terminate this collection's listeners with an error (e.g. 'revoked' or host 'unavailable').
  ctl.killCollection = (collection, code = 'unavailable') => {
    for (const l of listeners) {
      if (l.active && l.collection === collection) { l.active = false; if (l.error) l.error(dbError(code)); }
    }
  };
  // Deliver a confirmed snapshot to every listener (e.g. after a silent period).
  ctl.flush = () => { const s = ctl.silent; ctl.silent = false; for (const l of listeners) if (l.active) l.next(querySnap(l.collection)); ctl.silent = s; };

  const write = async (op, path, data) => {
    if (ctl.failWrite) { const code = ctl.failWrite; ctl.failWrite = null; throw dbError(code); }
    if (op !== 'delete' && !isObj(data)) throw dbError('invalid_argument', 'body must be an object');
    writes.push({ op, path, data: clone(data) });
    if (op === 'set') docs.set(path, clone(data));
    else if (op === 'update') {
      if (!docs.has(path)) throw dbError('invalid_argument', 'update requires an existing document');
      docs.set(path, merge(docs.get(path), data));
    } else docs.delete(path);
    notify(path.slice(0, path.lastIndexOf('/')));
  };

  function docRef(path) {
    if (segments(path).length % 2 !== 0) throw new TypeError(`document path needs an even segment count: ${path}`);
    return {
      id: path.split('/').pop(),
      path,
      get: async () => docSnap(path),
      set: (data) => write('set', path, data),
      update: (data) => write('update', path, data),
      delete: () => write('delete', path),
      collection: (sub) => collRef(`${path}/${sub}`),
    };
  }

  function collRef(path) {
    if (segments(path).length % 2 !== 1) throw new TypeError(`collection path needs an odd segment count: ${path}`);
    return {
      path,
      doc: (id) => docRef(`${path}/${id ?? `id${++minted}`}`),
      add: async (data) => { const r = docRef(`${path}/id${++minted}`); await r.set(data); return r; },
      get: async () => querySnap(path),
      onSnapshot(next, error) {
        ctl.subscriptions.push(path);
        const l = { collection: path, next, error, active: true };
        listeners.add(l);
        queueMicrotask(() => {
          if (!l.active) return;
          const code = ctl.failCollection.get(path);
          if (code) { l.active = false; if (error) error(dbError(code)); return; }
          if (!ctl.silent) next(querySnap(path, ctl.fromCache ? { fromCache: true } : {}));
        });
        return () => { l.active = false; listeners.delete(l); };
      },
    };
  }

  return {
    db: {
      doc: docRef,
      collection: collRef,
    },
    ctl,
  };
}
