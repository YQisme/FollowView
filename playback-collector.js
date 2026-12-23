export function mediaUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port && /(^|\.)(douyinvod\.com|douyin\.com|douyincdn\.com|bytecdn\.cn|bytedance\.com|ibytedtos\.com|pstatp\.com|volccdn\.com|zjcdn\.com|amemv\.com|snssdk\.com)$/.test(url.hostname)) return url.href;
  } catch {}
  return '';
}

export function extractPlayback(data, id) {
  const detail = data?.aweme_detail || data?.awemeDetail || data;
  if (!detail || String(detail.aweme_id || detail.awemeId) !== id || !detail.video || detail.images?.length) return { sources: [] };
  const video = detail.video;
  const addresses = [video.play_addr, video.playAddr, video.play_addr_h264, video.playAddrH264, ...((video.bit_rate || video.bitRate || []).map(rate => rate.play_addr || rate.playAddr))];
  const sources = [...new Set(addresses.flatMap(address => address?.url_list || address?.urlList || []).map(mediaUrl).filter(Boolean))];
  return { sources, publishedAt: Number(detail.create_time || detail.createTime) * 1000 || 0 };
}

export async function collectPlayback(browser, id, signal) {
  if (signal?.aborted) return { sources: [] };
  const page = await browser.newPage();
  const abort = () => { page.close().catch(() => {}); };
  signal?.addEventListener('abort', abort, { once: true });
  const sources = new Set();
  const observedMedia = new Set();
  let publishedAt = 0;
  const pending = new Set();
  const readResponse = response => {
    const url = new URL(response.url());
    const type = response.headers()['content-type'] || '';
    if (response.ok() && /^video\/mp4(?:;|$)/i.test(type) && mediaUrl(url.href) && new URL(page.url()).pathname === `/video/${id}`) observedMedia.add(url.href);
    if (url.hostname !== 'www.douyin.com' || !/\/aweme\/v1\/web\/aweme\/detail\/?$/.test(url.pathname) || !response.ok()) return;
    const task = response.json().then(data => {
      const result = extractPlayback(data, id);
      for (const source of result.sources) sources.add(source);
      publishedAt = result.publishedAt || publishedAt;
    }).catch(() => {}).finally(() => pending.delete(task));
    pending.add(task);
  };
  page.on('response', readResponse);
  try {
    if (signal?.aborted) return { sources: [] };
    await page.goto(`https://www.douyin.com/video/${id}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline && !page.isClosed()) {
      const data = await page.evaluate(id => {
        if (location.hostname !== 'www.douyin.com' || location.pathname.replace(/\/$/, '') !== `/video/${id}`) return null;
        const media = [...document.querySelectorAll('video')].filter(video => video.getBoundingClientRect().width > 0).sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
        if (media && media.paused) { media.muted = true; media.play().catch(() => {}); }
        return { src: media?.currentSrc || media?.src || '', active: Boolean(media), scripts: [...document.scripts].map(script => script.textContent).filter(text => text?.includes(id) && (text.includes('play_addr') || text.includes('playAddr'))) };
      }, id).catch(() => null);
      if (data) {
        for (const script of data.scripts) {
          try {
            const text = script.startsWith('%7B') ? decodeURIComponent(script) : script;
            const stack = [JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))];
            while (stack.length) {
              const entry = stack.pop();
              if (!entry || typeof entry !== 'object') continue;
              const result = extractPlayback(entry, id);
              for (const source of result.sources) sources.add(source);
              publishedAt = result.publishedAt || publishedAt;
              for (const value of Object.values(entry)) if (value && typeof value === 'object') stack.push(value);
            }
          } catch {}
        }
        const direct = mediaUrl(data.src);
        if (direct) sources.add(direct);
        if (!sources.size && data.active && observedMedia.size === 1) sources.add([...observedMedia][0]);
      }
      if (pending.size) await Promise.race([Promise.allSettled([...pending]), page.waitForTimeout(1000)]);
      if (sources.size) break;
      await page.waitForTimeout(700).catch(() => {});
    }
    return { sources: [...sources].slice(0, 6), publishedAt, ...(sources.size ? {} : { error: '暂时无法获取该作品的原生视频地址，请重试或检查抖音登录状态。' }) };
  } catch (error) { if (signal?.aborted) return { sources: [] }; throw error; }
  finally { signal?.removeEventListener('abort', abort); page.off('response', readResponse); await page.close().catch(() => {}); }
}
