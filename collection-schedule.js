import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultPath = fileURLToPath(new URL('./.zhikan-data/schedule.json', import.meta.url));
export const validSchedule = value => typeof value?.enabled === 'boolean' && typeof value.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.time);

export function createCollectionSchedule(library, collector, path = defaultPath) {
  let state;
  let queue = Promise.resolve();
  let timer;
  let running = false;
  let stopped = false;
  const serialize = task => {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  };
  async function read() {
    if (!state) {
      try { state = JSON.parse(await readFile(path, 'utf8')); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        state = { enabled: false, time: '08:00', lastSlot: '', lastRun: '' };
      }
    }
    return state;
  }
  async function persist(next) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(`${path}.tmp`, JSON.stringify(next), 'utf8');
    await rename(`${path}.tmp`, path);
    state = next;
  }
  function status() {
    return { enabled: state.enabled, time: state.time, lastRun: state.lastRun, running, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  }
  async function tick() {
    if (running || stopped || collector.status().loginOpen) return;
    const due = await serialize(async () => {
      const current = await read();
      const now = new Date();
      const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const slot = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()} ${time}`;
      if (!current.enabled || current.time !== time || current.lastSlot === slot || running || stopped) return false;
      await persist({ ...current, lastSlot: slot, lastRun: '正在抓取…' });
      running = true;
      return true;
    });
    if (!due) return;
    let completed = 0;
    let failed = 0;
    try {
      const { authors } = await library.get();
      for (const author of authors) {
        if (stopped) break;
        try {
          const result = await collector.collect(author.url, true);
          const videos = result.videos || [];
          if (!videos.length && result.error) { failed++; continue; }
          const existing = new Map((await library.get()).videos.map(video => [video.id, video]));
          await library.change({
            authors: { updated: [{ id: author.id, avatar: result.avatar, account: result.account }] },
            videos: {
              added: videos.filter(video => !existing.has(video.id)).map((video, index) => ({ ...video, author: author.id, added: Date.now() - index })),
              updated: videos.filter(video => existing.get(video.id)?.author === author.id && video.publishedAt).map(video => ({ id: video.id, publishedAt: video.publishedAt })),
            },
          });
          completed++;
        } catch { failed++; }
      }
      await serialize(async () => { await persist({ ...await read(), lastRun: `${new Date().toLocaleString('zh-CN')}，完成 ${completed} 位，失败 ${failed} 位` }); });
    } catch (error) {
      await serialize(async () => { await persist({ ...await read(), lastRun: `抓取失败：${error.message}` }); });
    } finally { running = false; }
  }
  const check = () => tick().catch(error => console.warn('定时抓取失败:', error.message));
  return {
    get: () => serialize(async () => { await read(); return status(); }),
    set: value => serialize(async () => { await persist({ ...await read(), enabled: value.enabled, time: value.time }); return status(); }),
    start() { stopped = false; check(); timer = setInterval(check, 15000); timer.unref(); },
    stop() { stopped = true; clearInterval(timer); },
  };
}
