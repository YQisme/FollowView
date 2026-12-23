import { emptyLibrary, hasLibraryChanges, libraryChanges } from './library.js';

const migrationKey = 'zhikan-library-migrated-v1';
const pendingKey = 'zhikan-library-pending-v1';

const snapshot = state => JSON.parse(JSON.stringify({ authors: state.authors, videos: state.videos }));
function readLocal(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

export function createLibraryClient(state, storageKey, onError, onRemote) {
  if (import.meta.env.MODE === 'pages') {
    return {
      sync: async () => {},
      save: () => localStorage.setItem(storageKey, JSON.stringify(snapshot(state))),
    };
  }
  const initial = snapshot(state);
  let saved = initial;
  let migrated = readLocal(migrationKey, false);
  let pending = readLocal(pendingKey, []);
  if (!Array.isArray(pending)) pending = [];
  let running = null;
  let revision = -1;

  function cache() {
    localStorage.setItem(storageKey, JSON.stringify(snapshot(state)));
    localStorage.setItem(pendingKey, JSON.stringify(pending));
  }

  function reconcile(collection, incoming) {
    const current = new Map(state[collection].map(item => [item.id, item]));
    const items = incoming.map(item => {
      const previous = current.get(item.id);
      if (!previous) return item;
      Object.assign(previous, item);
      return previous;
    });
    if (items.length !== state[collection].length || items.some((item, index) => item !== state[collection][index])) state[collection] = items;
  }

  async function request(path, body) {
    const response = await fetch(`/api/library${path}`, { ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000) });
    const result = await response.json();
    if (!response.ok || !Array.isArray(result.authors) || !Array.isArray(result.videos)) throw Error(result.error || '共享订阅库同步失败。');
    return result;
  }

  function sync() {
    if (running) return running;
    running = (async () => {
      try {
        let result;
        if (!migrated) {
          result = initial.authors.length ? await request('/migrate', initial) : await request('');
          migrated = true;
          localStorage.setItem(migrationKey, 'true');
        } else result = await request('');
        while (pending.length) {
          result = await request('/changes', pending[0]);
          pending.shift();
          cache();
        }
        if (result.revision !== revision) {
          reconcile('authors', result.authors);
          reconcile('videos', result.videos);
          revision = result.revision;
          saved = snapshot(state);
          cache();
          onRemote?.();
        }
        onError('');
      } catch (error) { onError(error.message || '共享订阅库暂时不可用，本地修改将在连接恢复后同步。'); }
      finally { running = null; }
    })();
    return running;
  }

  function save() {
    const next = snapshot(state);
    const changes = libraryChanges(saved || emptyLibrary(), next);
    saved = next;
    if (hasLibraryChanges(changes)) pending.push(changes);
    cache();
    if (pending.length) sync();
  }

  return { sync, save };
}
