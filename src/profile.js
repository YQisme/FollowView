function urls(value) {
  return String(value ?? '').replace(/\\([:/?&])/g, '$1').match(/https?:\/\/[^\s<>"'，。；、！）】]+/gi) || [];
}

export function profile(value) {
  for (const candidate of urls(value)) {
    try {
      const url = new URL(candidate.replace(/[.,;!?)\]}]+$/, ''));
      if (url.protocol !== 'https:' || url.username || url.password || url.port) continue;
      const path = ['www.douyin.com', 'douyin.com'].includes(url.hostname) ? url.pathname.match(/^\/user\/([\w-]+)\/?$/) : ['www.iesdouyin.com', 'iesdouyin.com'].includes(url.hostname) ? url.pathname.match(/^\/share\/user\/([\w-]+)\/?$/) : null;
      if (path) return `https://www.douyin.com/user/${path[1]}`;
    } catch {}
  }
  return '';
}

export function shortProfileLink(value) {
  for (const candidate of urls(value)) {
    try {
      const url = new URL(candidate.replace(/[.,;!?)\]}]+$/, ''));
      if (url.protocol === 'https:' && url.hostname === 'v.douyin.com' && !url.username && !url.password && !url.port && /^\/[\w-]{4,40}\/?$/.test(url.pathname)) return `https://v.douyin.com${url.pathname.replace(/\/$/, '')}/`;
    } catch {}
  }
  return '';
}

export function douyinAccount(value) {
  const account = String(value ?? '').trim().replace(/^抖音号\s*[:：]?\s*/, '').replace(/^@/, '').trim();
  return /^[A-Za-z0-9_.-]{1,40}$/.test(account) && /[A-Za-z0-9]/.test(account) ? account : '';
}
