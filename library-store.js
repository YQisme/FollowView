import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyLibraryChanges, emptyLibrary, mergeLegacyLibrary } from './src/library.js';
import { profile, douyinAccount } from './src/profile.js';

const defaultPath = fileURLToPath(new URL('./.zhikan-data/library.json', import.meta.url));
const videoId = id => typeof id === 'string' && /^\d{16,22}$/.test(id);
const authorId = id => typeof id === 'string' && /^[\w-]{1,80}$/.test(id);
const safeName = name => typeof name === 'string' ? name.trim().slice(0, 60) : '';
const safeText = value => typeof value === 'string' ? value.slice(0, 240) : '抖音作品';
const safeCover = value => typeof value === 'string' && /^https:\/\//.test(value) ? value.slice(0, 4096) : '';
const safeTime = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0;

function validAuthor(item) {
  const url = profile(item?.url);
  const name = safeName(item?.name);
  return authorId(item?.id) && url && name ? { id: item.id, url, name, avatar: safeCover(item.avatar), account: douyinAccount(item.account) } : null;
}
function validAuthorUpdate(item) {
  if (!authorId(item?.id)) return null;
  const update = { id: item.id };
  if (safeName(item.name)) update.name = safeName(item.name);
  if (safeCover(item.avatar)) update.avatar = safeCover(item.avatar);
  if (douyinAccount(item.account)) update.account = douyinAccount(item.account);
  return update;
}
function validVideo(item) {
  if (!videoId(item?.id) || !authorId(item.author)) return null;
  return { id: item.id, author: item.author, title: safeText(item.title), cover: safeCover(item.cover), added: safeTime(item.added), publishedAt: safeTime(item.publishedAt), watched: Boolean(item.watched), saved: Boolean(item.saved) };
}
function validUpdate(item) {
  if (!videoId(item?.id)) return null;
  const updated = { id: item.id };
  if (Object.hasOwn(item, 'title')) updated.title = safeText(item.title);
  if (Object.hasOwn(item, 'cover')) updated.cover = safeCover(item.cover);
  if (Object.hasOwn(item, 'publishedAt')) updated.publishedAt = safeTime(item.publishedAt);
  for (const field of ['watched', 'saved']) if (typeof item[field] === 'boolean') updated[field] = item[field];
  return updated;
}
const list = value => Array.isArray(value) ? value : [];
const normalizeLibrary = value => ({ authors: list(value?.authors).map(validAuthor).filter(Boolean), videos: list(value?.videos).map(validVideo).filter(Boolean) });
function normalizeChanges(value) {
  return {
    authors: { added: list(value?.authors?.added).map(validAuthor).filter(Boolean), updated: list(value?.authors?.updated).map(validAuthorUpdate).filter(Boolean), removed: list(value?.authors?.removed).filter(authorId) },
    videos: { added: list(value?.videos?.added).map(validVideo).filter(Boolean), updated: list(value?.videos?.updated).map(validUpdate).filter(Boolean), removed: list(value?.videos?.removed).filter(videoId) },
  };
}

export function createLibraryStore(path = defaultPath) {
  let queue = Promise.resolve();
  let cached;
  async function read() {
    if (cached) return cached;
    try { cached = JSON.parse(await readFile(path, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; cached = { revision: 0, ...emptyLibrary() }; }
    return cached;
  }
  function serialize(task) { const result = queue.then(task); queue = result.catch(() => {}); return result; }
  async function update(transform) {
    const current = await read();
    const next = transform(current);
    if (JSON.stringify({ authors: current.authors, videos: current.videos }) === JSON.stringify(next)) return current;
    const result = { revision: current.revision + 1, ...next };
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.tmp`;
    await writeFile(temporary, JSON.stringify(result), 'utf8');
    await rename(temporary, path);
    cached = result;
    return result;
  }
  return {
    get: () => serialize(read),
    migrate: legacy => serialize(() => update(current => mergeLegacyLibrary(current, normalizeLibrary(legacy)))),
    change: changes => serialize(() => update(current => applyLibraryChanges(current, normalizeChanges(changes)))),
  };
}

export async function readLibraryBody(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 10 * 1024 * 1024) throw Error('订阅数据过大。');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
