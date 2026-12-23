const button = document.getElementById('capture');
const message = document.getElementById('message');
button.onclick = async () => {
  button.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    const url = new URL(tab.url);
    if (url.hostname !== 'www.douyin.com' || !/^\/user\/[\w-]+\/?$/.test(url.pathname)) throw Error('请先打开抖音创作者的个人主页。');
    const [{result}] = await chrome.scripting.executeScript({target:{tabId:tab.id},func: () => {
      const videos = new Map();
      for (const anchor of document.querySelectorAll('a[href*="/video/"]')) {
        const url = new URL(anchor.href, location.href);
        const match = url.pathname.match(/^\/video\/(\d{16,22})\/?$/);
        if (url.hostname !== location.hostname || !match || videos.has(match[1])) continue;
        const image = anchor.querySelector('img');
        const title = anchor.getAttribute('aria-label') || anchor.getAttribute('title') || image?.alt || anchor.innerText.trim() || '抖音作品';
        videos.set(match[1], {id:match[1],title:title.slice(0,160),cover:(image?.currentSrc || image?.src || '').slice(0,500)});
        if (videos.size >= 100) break;
      }
      return {profile:location.origin+location.pathname,name:document.querySelector('h1')?.textContent.trim().slice(0,60) || '',videos:[...videos.values()]};
    }});
    if (!result.videos.length) throw Error('没有找到已加载的视频。请切换到作品页，滚动加载后重试。');
    await chrome.tabs.create({url:'http://127.0.0.1:8787/#import='+encodeURIComponent(JSON.stringify(result))});
    message.textContent = `找到 ${result.videos.length} 个作品，正在打开订阅页。`;
  } catch (error) { message.textContent = error.message; }
  finally { button.disabled = false; }
};
