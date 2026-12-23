import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { profile } from './src/profile.js';
import { collectComments } from './comment-collector.js';
import { collectPlayback } from './playback-collector.js';
import { isShareNavigation } from './share-profile.js';
import { shortProfileLink } from './src/profile.js';

const sessionDirectory = fileURLToPath(new URL('./.douyin-session', import.meta.url));
const installedBrowser = [
  process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find(path => path && existsSync(path));

// Runs inside the opened author page. Restrict links to the author's works panel.
export function readProfilePage(expectedPath) {
  if (location.hostname !== 'www.douyin.com' || location.pathname.replace(/\/$/, '') !== expectedPath) return { name: '', videos: [] };
  const title = document.title.trim();
  const titleName = (title.match(/^(.+?)的抖音(?:\s*[-–—|｜]\s*抖音)?$/) || title.match(/^(.+?)\s*[-–—|｜]\s*抖音$/))?.[1];
  const heading = document.querySelector('[data-e2e="user-info"] h1, [data-e2e="user-nickname"], h1')?.textContent;
  const candidate = (titleName || heading || '').trim();
  const name = candidate && !/^(抖音|抖音短视频|登录|安全验证|验证码|页面不存在|用户不存在|个人主页)$/.test(candidate) ? candidate.slice(0, 60) : '';
  const avatarElement = document.querySelector('[data-e2e="user-avatar"] img, img[data-e2e="user-avatar"], [data-e2e="user-info"] [data-e2e="avatar"] img, [data-e2e="user-info"] img[alt="头像"]');
  const avatar = avatarElement?.currentSrc || avatarElement?.src || '';
  const pageText = document.body?.innerText || '';
  const loginRequired = /登录后免费畅享高清视频|登录后查看更多|请先登录/.test(pageText) || (pageText.includes('扫码登录') && pageText.includes('验证码登录'));
  const list = document.querySelector('[data-e2e="user-post-list"], [data-e2e="user-post-list-container"]');
  const activeTab = document.querySelector('[role="tab"][aria-selected="true"]');
  const activeWorks = activeTab && /^作品/.test(activeTab.textContent.trim());
  const panel = activeWorks && (document.getElementById(activeTab.getAttribute('aria-controls')) || document.querySelector('[role="tabpanel"]:not([hidden])'));
  const selector = 'a[href*="/video/"]';
  const anchors = list ? list.querySelectorAll(selector) : panel ? panel.querySelectorAll(selector) : document.querySelectorAll('[data-e2e="user-post-item"] a[href*="/video/"], [data-e2e="user-post-list-item"] a[href*="/video/"]');
  const videos = [];
  for (const anchor of anchors) {
    const target = new URL(anchor.href, location.href);
    const id = target.pathname.match(/^\/video\/(\d{16,22})\/?$/)?.[1];
    if (!id || target.origin !== location.origin) continue;
    const image = anchor.querySelector('img');
    videos.push({ id, title: (anchor.getAttribute('aria-label') || anchor.getAttribute('title') || image?.alt || anchor.innerText.trim() || '抖音作品').slice(0, 240), cover: image?.currentSrc || image?.src || '' });
  }
  if (anchors.length) anchors[anchors.length - 1].scrollIntoView({ block: 'end' });
  window.scrollTo(0, document.documentElement.scrollHeight);
  return { name, avatar: avatar.startsWith('https://') ? avatar : '', videos, loginRequired };
}

export function createBrowserCollector({ extractNickname, extractVideos, extractVideoEntries, extractAvatar, extractAvatarEntries, extractAccount, extractAccountEntries, extractAccountSearch }) {
  let context = null;
  let loginOpen = false;
  let queue = Promise.resolve();

  function serialize(task) {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  }

  async function closeContext() {
    if (!context) return;
    const old = context;
    context = null;
    loginOpen = false;
    await old.close().catch(() => {});
  }

  async function startContext(headless) {
    if (context) return context;
    const created = await chromium.launchPersistentContext(sessionDirectory, {
      headless: headless && process.env.DOUYIN_HEADLESS !== 'false', ...(installedBrowser ? { executablePath: installedBrowser } : {}),
      locale: 'zh-CN', viewport: { width: 1440, height: 960 }, timeout: 20000,
    });
    context = created;
    created.on('close', () => { if (context === created) { context = null; loginOpen = false; } });
    return created;
  }

  async function collect(url, collectVideos) {
    if (loginOpen) return { name: '', videos: [], error: '请先在抖音登录窗口完成登录，再点击「完成登录」。' };
    const normalized = profile(url);
    if (!normalized) return { name: '', videos: [], error: '无效的抖音主页链接。' };
    const path = new URL(normalized).pathname;
    const userId = path.split('/').pop();
    let name = '';
    let avatar = '';
    let account = '';
    let loginRequired = false;
    const videos = new Map();
    const pending = new Set();
    const browser = await startContext(true);
    const page = await browser.newPage();
    const merge = entries => {
      for (const video of entries) {
        const previous = videos.get(video.id);
        if (!previous) videos.set(video.id, video);
        else videos.set(video.id, { ...previous, title: video.title !== '抖音作品' ? video.title : previous.title, cover: video.cover || previous.cover, publishedAt: video.publishedAt || previous.publishedAt });
      }
    };
    const readResponse = response => {
      const pathname = new URL(response.url()).pathname;
      const isPost = /\/aweme\/v1\/web\/aweme\/post\//.test(pathname);
      if ((!isPost && !/\/aweme\/v1\/web\/user\/profile\//.test(pathname)) || !response.ok()) return;
      const task = response.json().then(data => {
        avatar = extractAvatarEntries(data, userId) || avatar;
        account = extractAccountEntries(data, userId) || account;
        if (collectVideos && isPost) merge(extractVideoEntries(data, userId));
      }).catch(() => {}).finally(() => pending.delete(task));
      pending.add(task);
    };
    page.on('response', readResponse);
    try {
      await page.goto(normalized, { waitUntil: 'domcontentloaded', timeout: 20000 });
      let stable = 0;
      const deadline = Date.now() + (collectVideos ? 16000 : 8000);
      while (Date.now() < deadline) {
        if (page.isClosed()) break;
        const result = await page.evaluate(readProfilePage, path).catch(() => null);
        if (result) {
          const before = videos.size;
          name = result.name || name;
          avatar = result.avatar || avatar;
          loginRequired = result.loginRequired;
          if (collectVideos) merge(result.videos);
          const html = await page.content().catch(() => '');
          name = extractNickname(html, userId) || name;
          avatar = extractAvatar(html, userId) || avatar;
          account = extractAccount(html, userId) || account;
          if (collectVideos) merge(extractVideos(html, userId));
          await Promise.allSettled([...pending]);
          if (!collectVideos && name && avatar) break;
          if (loginRequired && !videos.size) break;
          stable = before === videos.size ? stable + 1 : 0;
          if (videos.size >= 100 || (videos.size && stable >= 3)) break;
        }
        await page.waitForTimeout(1000).catch(() => {});
      }
      const result = { name, avatar, account, videos: [...videos.values()].slice(0, 100) };
      if (loginRequired && !result.videos.length && (collectVideos || !name)) result.error = '抖音要求登录后才能查看主页作品，请点击「抖音登录」、完成登录后刷新作品。';
      else if (!name && !result.videos.length) result.error = '抖音主页未返回可识别数据，请打开登录窗口完成登录或验证后重试。';
      else if (collectVideos && !result.videos.length) result.error = '未获取到该作者的公开视频，请确认登录状态、作者主页及作品是否可见。';
      return result;
    } finally {
      page.off('response', readResponse);
      await page.close().catch(() => {});
    }
  }

  async function searchAccount(account, signal) {
    if (signal?.aborted) return null;
    if (loginOpen) return { error: '请先在抖音登录窗口完成登录，再查询抖音号。' };
    const page = await (await startContext(true)).newPage();
    let found = null;
    const pending = new Set();
    const readResponse = response => {
      const url = new URL(response.url());
      if (url.hostname !== 'www.douyin.com' || !/\/search\//.test(url.pathname) || !response.ok()) return;
      const task = response.json().then(data => { found ||= extractAccountSearch(data, account); }).catch(() => {}).finally(() => pending.delete(task));
      pending.add(task);
    };
    page.on('response', readResponse);
    let popup = null;
    page.on('popup', opened => { popup = opened; opened.on('response', readResponse); });
    const abort = () => { page.close().catch(() => {}); popup?.close().catch(() => {}); };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      if (signal?.aborted) return null;
      let loginRequired = false;
      async function readResults(active, duration) {
        const deadline = Date.now() + duration;
        while (!found && Date.now() < deadline && !active.isClosed()) {
          const result = await active.evaluate(account => {
          if (location.hostname !== 'www.douyin.com' || !location.pathname.startsWith('/search/')) return null;
          const text = document.body?.innerText || '';
          const loginRequired = /登录后免费畅享高清视频|登录后查看更多|请先登录/.test(text) || (text.includes('扫码登录') && text.includes('验证码登录'));
          for (const anchor of document.querySelectorAll('a[href*="/user/"]')) {
            const match = new URL(anchor.href, location.href).pathname.match(/^\/user\/([\w-]+)\/?$/);
            if (!match || new URL(anchor.href, location.href).hostname !== 'www.douyin.com') continue;
            let card = anchor;
            for (let level = 0; card && card !== document.body && level < 5; level++, card = card.parentElement) {
              const labels = [...(card.innerText || '').matchAll(/抖音号\s*[:：]?\s*([A-Za-z0-9_.-]+)/g)].map(item => item[1]);
              if (!labels.includes(account) || labels.some(label => label !== account)) continue;
              const links = [...card.querySelectorAll('a[href*="/user/"]')].map(item => new URL(item.href, location.href).pathname);
              if (links.some(path => path !== match[0] && path !== match[0] + '/' && path + '/' !== match[0])) continue;
              const nickname = card.querySelector('[data-e2e="search-user-name"], [data-e2e="user-nickname"]')?.textContent.trim() || '';
              const image = card.querySelector('img');
              return { profile: `https://www.douyin.com/user/${match[1]}`, name: nickname, avatar: image?.currentSrc || image?.src || '', account };
            }
          }
          return { loginRequired };
          }, account).catch(() => null);
          if (pending.size) await Promise.race([Promise.allSettled([...pending]), active.waitForTimeout(1000)]);
          if (result?.profile) found ||= { ...result, profile: profile(result.profile), avatar: result.avatar.startsWith('https://') ? result.avatar : '' };
          loginRequired = result?.loginRequired || false;
          if (found || loginRequired) break;
          await active.waitForTimeout(800).catch(() => {});
        }
      }
      await page.goto(`https://www.douyin.com/search/${encodeURIComponent(account)}?type=user`, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
      await readResults(page, 8000);
      if (!found && !loginRequired && !signal?.aborted) {
        await page.goto('https://www.douyin.com/', { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
        const search = page.locator('input[data-e2e="search-input"], [data-e2e="search-input"] input, input[placeholder*="搜索"], input[type="search"]').filter({ visible: true }).first();
        try {
          await search.waitFor({ state: 'visible', timeout: 8000 });
          await search.fill(account);
          await search.press('Enter');
          await page.waitForTimeout(1800);
          const active = popup || page;
          const userTab = active.getByText('用户', { exact: true }).filter({ visible: true }).first();
          if (await userTab.isVisible().catch(() => false)) await userTab.click({ timeout: 2000 }).catch(() => {});
          await readResults(active, 11000);
        } catch {}
      }
      return found || { error: loginRequired ? '抖音搜索要求登录，请先完成抖音登录。' : '没有找到抖音号完全匹配的创作者，请检查输入。' };
    } finally {
      signal?.removeEventListener('abort', abort);
      page.off('response', readResponse);
      if (popup) { popup.off('response', readResponse); await popup.close().catch(() => {}); }
      await page.close().catch(() => {});
    }
  }

  return {
    status: () => ({ loginOpen }),
    resolveProfile: input => serialize(async () => {
      const short = shortProfileLink(input);
      if (!short || loginOpen) return '';
      const page = await (await startContext(true)).newPage();
      try {
        await page.route('**/*', route => route.request().isNavigationRequest() && !isShareNavigation(route.request().url()) ? route.abort() : route.continue());
        await page.goto(short, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
        const deadline = Date.now() + 8000;
        while (Date.now() < deadline && !page.isClosed()) {
          const normalized = profile(page.url());
          if (normalized) return normalized;
          await page.waitForTimeout(500).catch(() => {});
        }
        return '';
      } finally { await page.close().catch(() => {}); }
    }),
    collect: (url, collectVideos) => serialize(() => collect(url, collectVideos)),
    searchAccount: (account, signal) => serialize(() => searchAccount(account, signal)),
    comments: (id, limit) => serialize(async () => {
      if (loginOpen) return { comments: [], hasMore: false, error: '请先完成抖音登录，再加载评论。' };
      return collectComments(await startContext(true), id, limit);
    }),
    playback: (id, signal) => serialize(async () => {
      if (signal?.aborted) return { sources: [] };
      if (loginOpen) return { sources: [], error: '请先完成抖音登录。' };
      return collectPlayback(await startContext(true), id, signal);
    }),
    login: () => serialize(async () => {
      if (loginOpen) return { loginOpen: true };
      await closeContext();
      const browser = await startContext(false);
      loginOpen = true;
      const page = browser.pages()[0] || await browser.newPage();
      await page.goto('https://www.douyin.com/', { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
      return { loginOpen: true };
    }),
    finishLogin: () => serialize(async () => { if (loginOpen) await closeContext(); return { loginOpen: false }; }),
    close: () => serialize(closeContext),
  };
}
