if (location.port === '8787') {
  window.addEventListener('message', async event => {
    if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'zhikan-profile-request') return;
    const { id, url, collectVideos } = event.data;
    window.postMessage({ type: 'zhikan-profile-ack', id }, location.origin);
    let result = { name: '', videos: [] };
    try { result = await chrome.runtime.sendMessage({ type: 'lookup-profile', url, collectVideos }); } catch {}
    window.postMessage({ type: 'zhikan-profile-result', id, ...result }, location.origin);
  });
}
