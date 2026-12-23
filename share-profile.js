import { profile, shortProfileLink } from './src/profile.js';

const allowedHosts = new Set(['v.douyin.com', 'www.douyin.com', 'douyin.com', 'www.iesdouyin.com', 'iesdouyin.com']);

export function isShareNavigation(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && allowedHosts.has(parsed.hostname) && !parsed.port && !parsed.username && !parsed.password;
  } catch { return false; }
}

export async function resolveProfileLink(input, fetchPage = fetch) {
  const direct = profile(input);
  if (direct) return direct;
  let address = shortProfileLink(input);
  if (!address) return '';
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const response = await fetchPage(address, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', 'Accept-Language': 'zh-CN,zh;q=0.9' } });
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => {});
      if (!location) return profile(response.url || address);
      address = new URL(location, address).href;
      if (!isShareNavigation(address)) return '';
      const resolved = profile(address);
      if (resolved) return resolved;
    } catch { return ''; }
  }
  return '';
}
