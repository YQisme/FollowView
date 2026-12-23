async function createProfileLookup(url, collectVideos) {
    let tab;
    const videos = new Map();
    let name = '';
    try {
      const profile = new URL(url);
      if (profile.origin !== 'https://www.douyin.com' || !/^\/user\/[\w-]+$/.test(profile.pathname)) return { name, videos: [] };
      tab = await chrome.tabs.create({ url: profile.origin + profile.pathname, active: false });
      const deadline = Date.now() + 14000;
      let unchanged = 0;
      while (Date.now() < deadline) {
        await new Promise(done => setTimeout(done, 900));
        try {
          const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: (expectedPath, collect) => {
            if (location.hostname !== 'www.douyin.com' || location.pathname.replace(/\/$/, '') !== expectedPath) return null;
            const title = document.title.trim();
            const titleName = (title.match(/^(.+?)的抖音(?:\s*[-–—|｜]\s*抖音)?$/) || title.match(/^(.+?)\s*[-–—|｜]\s*抖音$/))?.[1];
            const heading = document.querySelector('[data-e2e="user-info"] h1, [data-e2e="user-nickname"], h1')?.textContent;
            const name = (titleName || heading || '').trim();
            const nickname = name && !/^(抖音|抖音短视频|登录|安全验证|验证码|页面不存在|用户不存在|个人主页)$/.test(name) ? name.slice(0, 60) : '';
            const videos = [];
            if (collect) {
              const list = document.querySelector('[data-e2e="user-post-list"], [data-e2e="user-post-list-container"]');
              const activeTab = document.querySelector('[role="tab"][aria-selected="true"]');
              const activeWorks = activeTab && /^作品/.test(activeTab.textContent.trim());
              const anchors = list ? list.querySelectorAll('a[href*="/video/"]') : document.querySelectorAll('[data-e2e="user-post-item"] a[href*="/video/"], [data-e2e="user-post-list-item"] a[href*="/video/"]');
              const items = anchors.length ? anchors : activeWorks ? document.querySelectorAll('main a[href*="/video/"], [role="tabpanel"] a[href*="/video/"]') : [];
              for (const anchor of items) {
                const target = new URL(anchor.href, location.href);
                const id = target.pathname.match(/^\/video\/(\d{16,22})\/?$/)?.[1];
                if (!id || target.origin !== location.origin) continue;
                const image = anchor.querySelector('img');
                videos.push({ id, title: (anchor.getAttribute('aria-label') || anchor.getAttribute('title') || image?.alt || anchor.innerText.trim() || '抖音作品').slice(0, 240), cover: image?.currentSrc || image?.src || '' });
              }
              if (items.length) {
                items[items.length - 1].scrollIntoView({ block: 'end' });
                window.scrollTo(0, document.documentElement.scrollHeight);
              }
            }
            return { name: nickname, videos };
          }, args: [profile.pathname, collectVideos] });
          if (!result) continue;
          name = result.name || name;
          if (!collectVideos && name) return { name, videos: [] };
          const before = videos.size;
          for (const video of result.videos) videos.set(video.id, video);
          unchanged = videos.size > before ? 0 : unchanged + 1;
          if (videos.size >= 100 || (videos.size && unchanged >= 3)) break;
        } catch {}
      }
      return { name, videos: [...videos.values()].slice(0, 100) };
    } catch { return { name, videos: [] }; }
    finally { if (tab) await chrome.tabs.remove(tab.id).catch(() => {}); }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.type !== 'lookup-profile') return;
  const origin = sender.url ? new URL(sender.url).origin : '';
  if (!['http://127.0.0.1:8787', 'http://localhost:8787'].includes(origin)) return;
  createProfileLookup(message.url, message.collectVideos === true).then(reply);
  return true;
});
