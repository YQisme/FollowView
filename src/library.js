export function emptyLibrary() { return { authors: [], videos: [] }; }

export function libraryChanges(before, after) {
  const changes = {};
  for (const collection of ['authors', 'videos']) {
    const previous = new Map(before[collection].map(item => [item.id, item]));
    const current = new Map(after[collection].map(item => [item.id, item]));
    const added = [], updated = [], removed = [];
    for (const [id, item] of current) {
      const old = previous.get(id);
      if (!old) added.push(item);
      else {
        const fields = Object.fromEntries(Object.entries(item).filter(([key, value]) => key !== 'id' && old[key] !== value));
        if (Object.keys(fields).length) updated.push({ id, ...fields });
      }
    }
    for (const id of previous.keys()) if (!current.has(id)) removed.push(id);
    changes[collection] = { added, updated, removed };
  }
  return changes;
}

export function hasLibraryChanges(changes) {
  return Object.values(changes).some(group => Object.values(group).some(items => items.length));
}

export function applyLibraryChanges(library, changes) {
  const authors = new Map(library.authors.map(author => [author.id, { ...author }]));
  const videos = new Map(library.videos.map(video => [video.id, { ...video }]));
  const authorIds = new Map();
  const authorChanges = changes.authors || {};
  const videoChanges = changes.videos || {};
  for (const id of authorChanges.removed || []) authors.delete(id);
  for (const author of authorChanges.added || []) {
    const existing = [...authors.values()].find(item => item.url === author.url);
    if (existing) { authorIds.set(author.id, existing.id); if (!existing.avatar && author.avatar) existing.avatar = author.avatar; if (!existing.account && author.account) existing.account = author.account; }
    else if (!authors.has(author.id)) authors.set(author.id, { ...author });
  }
  for (const author of authorChanges.updated || []) {
    const existing = authors.get(author.id);
    if (existing && typeof author.name === 'string') existing.name = author.name;
    if (existing && author.avatar) existing.avatar = author.avatar;
    if (existing && author.account) existing.account = author.account;
  }
  for (const id of videoChanges.removed || []) videos.delete(id);
  for (const video of videoChanges.added || []) {
    const author = authorIds.get(video.author) || video.author;
    if (authors.has(author) && !videos.has(video.id)) videos.set(video.id, { ...video, author });
  }
  for (const update of videoChanges.updated || []) {
    const existing = videos.get(update.id);
    if (!existing) continue;
    for (const field of ['title', 'cover', 'publishedAt', 'watched', 'saved']) {
      if (Object.hasOwn(update, field)) existing[field] = update[field];
    }
  }
  return { authors: [...authors.values()], videos: [...videos.values()].filter(video => authors.has(video.author)) };
}

export function mergeLegacyLibrary(library, legacy) {
  const merged = applyLibraryChanges(library, { authors: { added: legacy.authors }, videos: { added: legacy.videos } });
  const previousVideos = new Map(legacy.videos.map(video => [video.id, video]));
  for (const video of merged.videos) {
    const previous = previousVideos.get(video.id);
    if (!previous) continue;
    video.watched = Boolean(video.watched || previous.watched);
    video.saved = Boolean(video.saved || previous.saved);
    if (!video.publishedAt && previous.publishedAt) video.publishedAt = previous.publishedAt;
  }
  return merged;
}
