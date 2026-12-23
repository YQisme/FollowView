export const defaultSettings = Object.freeze({
  home: 'all',
  sort: 'new',
  refreshMinutes: 10,
  autoNext: true,
  muted: true,
});

const key = 'zhikan-settings-v1';

export function readSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (!saved) return { ...defaultSettings };
    return {
      home: ['all', 'recommend', 'unwatched', 'saved'].includes(saved.home) ? saved.home : defaultSettings.home,
      sort: ['new', 'old'].includes(saved.sort) ? saved.sort : defaultSettings.sort,
      refreshMinutes: [0, 5, 10, 15, 30, 60].includes(saved.refreshMinutes) ? saved.refreshMinutes : defaultSettings.refreshMinutes,
      autoNext: typeof saved.autoNext === 'boolean' ? saved.autoNext : defaultSettings.autoNext,
      muted: typeof saved.muted === 'boolean' ? saved.muted : defaultSettings.muted,
    };
  } catch {
    return { ...defaultSettings };
  }
}

export function saveSettings(settings) {
  localStorage.setItem(key, JSON.stringify(settings));
}
