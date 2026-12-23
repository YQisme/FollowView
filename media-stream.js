import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { mediaUrl } from './playback-collector.js';

const lifetime = 30 * 60 * 1000;
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function createMediaRegistry() {
  const entries = new Map();
  function register(id, sources) {
    const now = Date.now();
    for (const [token, entry] of entries) if (entry.expires <= now) entries.delete(token);
    const urls = [];
    for (const source of sources) {
      const url = mediaUrl(source);
      if (!url) continue;
      const token = randomUUID();
      entries.set(token, { url, id, expires: now + lifetime });
      urls.push(`/api/media?token=${token}`);
    }
    return urls;
  }
  return { register, get: token => { const entry = entries.get(token); return entry && entry.expires > Date.now() ? entry : null; } };
}

export function downloadDisposition(id, title, type) {
  const extension = /^video\/webm/i.test(type) ? 'webm' : /^video\/quicktime/i.test(type) ? 'mov' : 'mp4';
  const safe = Array.from(String(title || '抖音作品').toWellFormed()).slice(0, 100).join('').replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '_').replace(/[.\s]+$/, '') || '抖音作品';
  const name = `${safe}-${id}.${extension}`;
  const encoded = encodeURIComponent(name).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${id}.${extension}"; filename*=UTF-8''${encoded}`;
}

export async function streamMedia(request, response, entry, fetchMedia = fetch, downloadTitle) {
  const controller = new AbortController();
  const abort = () => { if (!response.writableEnded) controller.abort(); };
  response.once('close', abort);
  const fail = (status, message) => { if (!response.headersSent && !response.destroyed) { response.statusCode = status; response.setHeader('Content-Type', 'text/plain; charset=utf-8'); response.end(message); } };
  try {
    const headers = { 'User-Agent': userAgent, Referer: `https://www.douyin.com/video/${entry.id}`, Accept: 'video/mp4,video/*;q=0.9,*/*;q=0.8', 'Accept-Encoding': 'identity' };
    if (request.headers.range && /^bytes=(?:\d+-\d*|-\d+)$/.test(request.headers.range)) headers.Range = request.headers.range;
    let url = entry.url;
    let upstream;
    for (let attempt = 0; attempt < 5; attempt++) {
      if (!mediaUrl(url)) return fail(502, '视频地址无效');
      upstream = await fetchMedia(url, { headers, method: request.method, redirect: 'manual', signal: controller.signal });
      const location = upstream.headers.get('location');
      if (upstream.status < 300 || upstream.status >= 400 || !location) break;
      await upstream.body?.cancel().catch(() => {});
      url = new URL(location, url).href;
      upstream = null;
    }
    if (!upstream || ![200, 206, 416].includes(upstream.status)) { await upstream?.body?.cancel().catch(() => {}); return fail(502, '视频媒体暂时无法读取'); }
    const type = upstream.headers.get('content-type') || '';
    if (upstream.status !== 416 && !/^(video\/|application\/octet-stream)/i.test(type)) { await upstream.body?.cancel().catch(() => {}); return fail(502, '返回内容不是视频媒体'); }
    response.statusCode = upstream.status;
    response.setHeader('Content-Type', type || 'video/mp4');
    if (downloadTitle !== undefined && upstream.status !== 416) response.setHeader('Content-Disposition', downloadDisposition(entry.id, downloadTitle, type));
    for (const header of ['content-length', 'content-range', 'accept-ranges']) {
      const value = upstream.headers.get(header);
      if (value) response.setHeader(header, value);
    }
    if (!upstream.body || request.method === 'HEAD') return response.end();
    await pipeline(Readable.fromWeb(upstream.body), response);
  } catch (error) {
    if (!controller.signal.aborted) fail(502, '视频媒体连接失败');
  } finally { response.removeListener('close', abort); }
}
