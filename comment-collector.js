export function extractComments(data, videoId) {
  const entries = Array.isArray(data?.comments) ? data.comments : [];
  const comments = new Map();
  for (const entry of entries) {
    if (!entry || typeof entry.cid !== 'string' || (entry.aweme_id && String(entry.aweme_id) !== videoId)) continue;
    const text = typeof entry.text === 'string' ? entry.text.trim() : '';
    if (!text && !entry.image_list?.length) continue;
    const author = entry.user || {};
    const avatar = author.avatar_thumb?.url_list?.[0] || '';
    comments.set(entry.cid, {
      id: entry.cid, name: String(author.nickname || '抖音用户'), text: text || '图片评论',
      avatar: typeof avatar === 'string' && avatar.startsWith('https://') ? avatar : '',
      likes: Number(entry.digg_count) || 0, time: Number(entry.create_time) || 0,
    });
  }
  return { comments: [...comments.values()], hasMore: data?.has_more === 1 || data?.has_more === true, available: Array.isArray(data?.comments) && (data.status_code === undefined || data.status_code === 0) };
}

// Only read the currently opened video's comment area, and scroll that area to load more.
export function readCommentPanel(id) {
  if (location.hostname !== 'www.douyin.com' || location.pathname.replace(/\/$/, '') !== `/video/${id}`) return { comments: [], loginRequired: false, empty: false };
  const body = document.body?.innerText || '';
  const loginRequired = /登录后免费畅享高清视频|登录后查看评论|请先登录/.test(body) || (body.includes('扫码登录') && body.includes('验证码登录'));
  const list = document.querySelector('[data-e2e="comment-list"], [data-e2e="comment-list-container"], [data-e2e="comment-scroll-area"]');
  const itemSelector = '[data-e2e="comment-item"], [data-e2e="comment-item-container"]';
  const items = list ? list.querySelectorAll(itemSelector) : document.querySelectorAll(itemSelector);
  const comments = [];
  for (const item of items) {
    const text = item.querySelector('[data-e2e="comment-content"], [data-e2e="comment-item-content"]')?.textContent.trim();
    const name = item.querySelector('[data-e2e="comment-user-name"], [data-e2e="comment-item-user-nickname"], [data-e2e="comment-username"]')?.textContent.trim();
    if (!text || !name) continue;
    const avatar = item.querySelector('img')?.currentSrc || '';
    comments.push({ id: item.getAttribute('data-comment-id') || `${name}:${text}`, name, text, avatar, likes: null, time: 0 });
  }
  const last = items[items.length - 1];
  if (last) last.scrollIntoView({ block: 'end' });
  const target = last?.parentElement || list;
  let ancestor = target;
  while (ancestor && ancestor !== document.body) {
    if (/auto|scroll/.test(getComputedStyle(ancestor).overflowY) && ancestor.scrollHeight > ancestor.clientHeight) {
      ancestor.scrollTop = ancestor.scrollHeight;
      break;
    }
    ancestor = ancestor.parentElement;
  }
  if (list && list.scrollHeight > list.clientHeight) list.scrollTop = list.scrollHeight;
  return { comments, loginRequired, empty: /暂无评论|还没有评论|评论已关闭/.test(list?.innerText || body) };
}

export async function collectComments(browser, videoId, limit) {
  const page = await browser.newPage();
  const comments = new Map();
  const pending = new Set();
  let hasMore = false;
  let received = false;
  let loginRequired = false;
  let empty = false;
  const readResponse = response => {
    const url = new URL(response.url());
    if (url.hostname !== 'www.douyin.com' || !/\/aweme\/v1\/web\/comment\/list\/?$/.test(url.pathname) || url.searchParams.get('aweme_id') !== videoId || !response.ok()) return;
    const task = response.json().then(data => {
      const result = extractComments(data, videoId);
      if (!result.available) return;
      if (!received) comments.clear();
      received = true;
      hasMore = result.hasMore;
      for (const comment of result.comments) comments.set(comment.id, comment);
    }).catch(() => {}).finally(() => pending.delete(task));
    pending.add(task);
  };
  page.on('response', readResponse);
  try {
    await page.goto(`https://www.douyin.com/video/${videoId}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    const deadline = Date.now() + 18000;
    let stable = 0;
    let opened = false;
    let previous = 0;
    while (Date.now() < deadline && !page.isClosed()) {
      const panel = await page.evaluate(readCommentPanel, videoId).catch(() => null);
      if (panel) {
        loginRequired = panel.loginRequired;
        empty = panel.empty;
        if (!received) for (const comment of panel.comments) comments.set(comment.id, comment);
      }
      if (pending.size) await Promise.race([Promise.allSettled([...pending]), page.waitForTimeout(1000)]);
      if (comments.size >= limit || (received && !hasMore) || empty || (loginRequired && !comments.size)) break;
      if (!opened && !received && !comments.size) {
        const button = page.locator('[data-e2e="comment-icon"], [data-e2e="video-comment"], [data-e2e="comment-tab"]').first();
        if (await button.isVisible().catch(() => false)) { await button.click({ timeout: 1500 }).catch(() => {}); opened = true; }
      }
      stable = comments.size === previous ? stable + 1 : 0;
      previous = comments.size;
      if (comments.size && stable >= 4) break;
      await page.waitForTimeout(800).catch(() => {});
    }
    const result = { comments: [...comments.values()].slice(0, limit), hasMore: comments.size > limit || hasMore || (!received && comments.size >= limit) };
    if (loginRequired && !result.comments.length) result.error = '抖音要求登录后查看评论，请完成登录后重试。';
    else if (!received && !empty && !result.comments.length) result.error = '暂时无法读取此视频的评论，请确认作品可见并重试。';
    return result;
  } finally {
    page.off('response', readResponse);
    await page.close().catch(() => {});
  }
}
