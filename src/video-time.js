export function publishedTime(video) {
  const timestamp = Number(video.publishedAt);
  if (timestamp > 0) return timestamp;
  try {
    const estimate = Number(BigInt(video.id) >> 32n) * 1000;
    if (estimate >= Date.UTC(2016, 0, 1) && estimate <= Date.now() + 86400000) return estimate;
  } catch {}
  return 0;
}

export function newestFirst(videos) {
  return [...videos].sort((a, b) => publishedTime(b) - publishedTime(a) || b.added - a.added);
}
