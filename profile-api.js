import { profile, shortProfileLink, douyinAccount } from './src/profile.js';
import { resolveProfileLink } from './share-profile.js';
import { createBrowserCollector } from './browser-collector.js';
import { createLibraryStore, readLibraryBody } from './library-store.js';
import { createCollectionSchedule, validSchedule } from './collection-schedule.js';
import { createMediaRegistry, streamMedia } from './media-stream.js';

function decode(value) {
  return value.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi, entity => {
    const named = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
    if (named[entity]) return named[entity];
    const number = entity.startsWith('&#x') ? parseInt(entity.slice(3), 16) : parseInt(entity.slice(2), 10);
    return Number.isInteger(number) && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
  });
}

function* objectEntries(data) {
  const stack = [data];
  while (stack.length) {
    const entry = stack.pop();
    if (!entry || typeof entry !== 'object') continue;
    yield entry;
    for (const value of Object.values(entry)) if (value && typeof value === 'object') stack.push(value);
  }
}

function* profileEntries(html, userId) {
  const scripts = html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi);
  for (const script of scripts) {
    let content = script[1].trim();
    if (content.startsWith('%7B') || content.startsWith('%7b')) {
      try { content = decodeURIComponent(content); } catch { continue; }
    }
    if (!content.includes(userId)) continue;
    const start = content.indexOf('{');
    const end = content.lastIndexOf('}');
    if (start < 0 || end < start) continue;
    try {
      yield* objectEntries(JSON.parse(content.slice(start, end + 1)));
    } catch { continue; }
  }
}

function isAuthor(entry, userId) {
  return entry && [entry.sec_uid, entry.secUid, entry.sec_user_id, entry.secUserId].includes(userId);
}

function accountOf(entry) {
  return [entry.unique_id, entry.uniqueId, entry.short_id, entry.shortId].map(value => douyinAccount(value)).find(value => value && value !== '0') || '';
}
export function extractAccount(html, userId) {
  for (const entry of profileEntries(html, userId)) if (isAuthor(entry, userId) && accountOf(entry)) return accountOf(entry);
  return '';
}
export function extractAccountEntries(data, userId) {
  for (const entry of objectEntries(data)) if (isAuthor(entry, userId) && accountOf(entry)) return accountOf(entry);
  return '';
}
export function extractAccountSearch(data, account) {
  for (const entry of objectEntries(data)) {
    const secId = entry.sec_uid || entry.secUid || entry.sec_user_id || entry.secUserId;
    if (typeof secId !== 'string' || !/^[\w-]+$/.test(secId) || accountOf(entry) !== account) continue;
    const url = profile(`https://www.douyin.com/user/${secId}`);
    if (url) return { profile: url, name: String(entry.nickname || '').slice(0, 60), avatar: avatarFromEntries([entry], secId), account };
  }
  return null;
}

function selectVideos(entries, userId) {
  const videos = new Map();
  for (const entry of entries) {
    const id = entry.aweme_id || entry.awemeId;
    if (typeof id !== 'string' || !/^\d{16,22}$/.test(id) || !isAuthor(entry.author, userId) || !entry.video || entry.images?.length || entry.image_post_info?.images?.length) continue;
    const cover = entry.video.cover?.url_list?.[0] || entry.video.cover?.urlList?.[0] || '';
    const publishedAt = Number(entry.create_time || entry.createTime) * 1000 || 0;
    videos.set(id, { id, title: String(entry.desc || '抖音作品').slice(0, 240), cover: typeof cover === 'string' && cover.startsWith('https://') ? cover : '', publishedAt });
  }
  return [...videos.values()].slice(0, 100);
}

export function extractVideos(html, userId) { return selectVideos(profileEntries(html, userId), userId); }
export function extractVideoEntries(data, userId) { return selectVideos(objectEntries(data), userId); }

function avatarFromEntries(entries, userId) {
  for (const entry of entries) {
    if (!isAuthor(entry, userId)) continue;
    const fields = [entry.avatar_thumb, entry.avatarThumb, entry.avatar_medium, entry.avatarMedium, entry.avatar_larger, entry.avatarLarger, entry.avatar];
    for (const field of fields) {
      const values = typeof field === 'string' ? [field] : field?.url_list || field?.urlList || [];
      const url = values.find(value => typeof value === 'string' && /^https:\/\//.test(value));
      if (url) return url;
    }
  }
  return '';
}
export function extractAvatar(html, userId) { return avatarFromEntries(profileEntries(html, userId), userId); }
export function extractAvatarEntries(data, userId) { return avatarFromEntries(objectEntries(data), userId); }

export function extractNickname(html, userId) {
  for (const entry of profileEntries(html, userId)) {
    if (isAuthor(entry, userId) && typeof entry.nickname === 'string' && entry.nickname.trim()) return entry.nickname.trim().slice(0, 60);
  }
  const title = decode(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '').trim();
  const match = title.match(/^(.+?)的抖音(?:\s*[-–—|｜]\s*抖音)?$/) || title.match(/^(.+?)\s*[-–—|｜]\s*抖音$/);
  const name = match?.[1]?.trim();
  if (name && !/^(抖音|抖音短视频|登录|安全验证|验证码|页面不存在|用户不存在|个人主页)$/.test(name)) return name.slice(0, 60);
  return '';
}

export function profileApi({ libraryPath } = {}) {
  const collector = createBrowserCollector({ extractNickname, extractVideos, extractVideoEntries, extractAvatar, extractAvatarEntries, extractAccount, extractAccountEntries, extractAccountSearch });
  const library = createLibraryStore(libraryPath);
  const media = createMediaRegistry();
  const schedule = createCollectionSchedule(library, collector, libraryPath ? `${libraryPath}.schedule.json` : undefined);
  const middleware = async (request, response, next) => {
    const url = new URL(request.url, 'http://localhost');
    if (!['/api/profile', '/api/comments', '/api/playback', '/api/media', '/api/browser/status', '/api/browser/login', '/api/browser/finish', '/api/library', '/api/library/migrate', '/api/library/changes', '/api/schedule'].includes(url.pathname)) return next();
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    const send = (status, data) => { response.statusCode = status; response.end(JSON.stringify(data)); };
    const write = (url.pathname === '/api/schedule' && request.method === 'POST') || ['/api/browser/login', '/api/browser/finish', '/api/library/migrate', '/api/library/changes'].includes(url.pathname);
    if (request.method !== (write ? 'POST' : 'GET') && !(url.pathname === '/api/media' && request.method === 'HEAD')) return send(405, { error: '请求方法不支持。' });
    const sameOrigin = `http://${request.headers.host}`;
    if ((request.headers.origin && request.headers.origin !== sameOrigin) || request.headers['sec-fetch-site'] === 'cross-site') return send(403, { error: '请求来源无效。' });
    try {
      if (url.pathname === '/api/schedule') {
        if (write) {
          const value = await readLibraryBody(request);
          if (!validSchedule(value)) return send(400, { error: '请输入有效的每日抓取时间。' });
          return send(200, await schedule.set(value));
        }
        return send(200, await schedule.get());
      }
      if (url.pathname === '/api/library') return send(200, await library.get());
      if (url.pathname === '/api/library/migrate') return send(200, await library.migrate(await readLibraryBody(request)));
      if (url.pathname === '/api/library/changes') return send(200, await library.change(await readLibraryBody(request)));
      if (url.pathname === '/api/media') {
        const entry = media.get(url.searchParams.get('token'));
        if (!entry) return send(404, { error: '播放地址已失效，请刷新视频。' });
        const downloadTitle = url.searchParams.get('download') === '1' ? (await library.get()).videos.find(video => video.id === entry.id)?.title || '抖音作品' : undefined;
        return await streamMedia(request, response, entry, fetch, downloadTitle);
      }
      if (url.pathname === '/api/browser/status') return send(200, collector.status());
      if (url.pathname === '/api/browser/login') return send(200, await collector.login());
      if (url.pathname === '/api/browser/finish') return send(200, await collector.finishLogin());
      if (url.pathname === '/api/playback') {
        const id = url.searchParams.get('id') || '';
        if (!/^\d{16,22}$/.test(id)) return send(400, { error: '无效的视频 ID。' });
        const controller = new AbortController();
        response.once('close', () => { if (!response.writableEnded) controller.abort(); });
        const result = await collector.playback(id, controller.signal);
        if (controller.signal.aborted) return;
        const sources = media.register(id, result.sources);
        return send(sources.length ? 200 : 422, { ...result, sources });
      }
      if (url.pathname === '/api/comments') {
        const id = url.searchParams.get('id') || '';
        if (!/^\d{16,22}$/.test(id)) return send(400, { error: '无效的视频 ID。' });
        const requestedLimit = Number(url.searchParams.get('limit') || 20);
        if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) return send(400, { error: '评论数量必须在 1 至 100 之间。' });
        const result = await collector.comments(id, requestedLimit);
        return send(result.error && !result.comments.length ? 422 : 200, result);
      }
      const input = url.searchParams.get('url') || '';
      const direct = profile(input);
      const short = shortProfileLink(input);
      const account = !direct && !short ? douyinAccount(input) : '';
      if (!direct && !short && !account) return send(400, { error: '请输入有效的抖音号、个人主页链接或作者分享短链接。' });
      const lookupController = new AbortController();
      response.once('close', () => { if (!response.writableEnded) lookupController.abort(); });
      const known = account ? (await library.get()).authors.find(item => item.account === account) : null;
      const found = known ? { profile: known.url, name: known.name, avatar: known.avatar, account: known.account } : account ? await collector.searchAccount(account, lookupController.signal) : null;
      if (lookupController.signal.aborted) return;
      if (account && !found?.profile) return send(422, { error: found?.error || '没有找到与该抖音号完全匹配的创作者，请核对账号或登录后重试。' });
      const normalized = direct || found?.profile || await resolveProfileLink(short) || await collector.resolveProfile(short);
      if (!normalized) return send(422, { error: '短链接暂时无法解析为作者主页，请检查是否为创作者分享链接。' });
      let data;
      const collectVideos = url.searchParams.get('videos') === '1';
      try {
        data = found?.name && found.avatar && !collectVideos ? { ...found, videos: [] } : await collector.collect(normalized, collectVideos);
        if (found) data = { ...data, account: found.account, name: data.name || found.name, avatar: data.avatar || found.avatar };
      } catch (error) { console.warn('创作者主页抓取失败:', error.message); if (!found?.name) return send(503, { profile: normalized, error: '作者主页已解析，但无法读取昵称或作品，请登录抖音后重试。' }); data = { ...found, videos: [] }; }
      if (data.avatar || data.account) {
        const author = (await library.get()).authors.find(item => item.url === normalized);
        if (author && ((data.avatar && data.avatar !== author.avatar) || (data.account && data.account !== author.account))) await library.change({ authors: { updated: [{ id: author.id, avatar: data.avatar, account: data.account }] } });
      }
      return send(data.error && !data.name && !data.videos.length ? 422 : 200, { ...data, profile: normalized });
    } catch (error) {
      if (url.pathname.startsWith('/api/library')) { console.warn('订阅库同步失败:', error.message); return send(503, { error: '共享订阅库暂时不可用，请重试。' }); }
      console.warn('抖音浏览器抓取失败:', error.message);
      return send(503, { error: '浏览器抓取失败，请确认 Chrome 或 Edge 已安装，并打开登录窗口后重试。' });
    }
  };
  const attach = server => { server.middlewares.use(middleware); schedule.start(); server.httpServer?.once('close', () => { schedule.stop(); collector.close(); }); };
  return { name: 'douyin-profile-api', configureServer: attach, configurePreviewServer: attach };
}
