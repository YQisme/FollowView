<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { profile, shortProfileLink, douyinAccount } from './profile.js';
import { publishedTime, newestFirst } from './video-time.js';
import CommentsPanel from './CommentsPanel.vue';
import AuthorAvatar from './AuthorAvatar.vue';
import SettingsPage from './SettingsPage.vue';
import { readSettings, saveSettings } from './settings.js';
import { createLibraryClient } from './library-client.js';

const storageKey = 'zhikan-feed-v1';
const pagesMode = import.meta.env.MODE === 'pages';
const homeUrl = import.meta.env.BASE_URL;
const backendRequired = '此功能需要运行 FollowView 本地服务。';
let initial = { authors: [], videos: [] };
try { initial = JSON.parse(localStorage.getItem(storageKey)) || initial; } catch {}
const state = reactive(initial);
const settings = reactive(readSettings());
const view = ref(settings.home);
const search = ref('');
const sort = ref(settings.sort);
const modal = ref(null);
const player = ref(null);
const detailOpen = ref(false);
const currentVideo = ref(null);
const comments = ref([]);
const commentsLoading = ref(false);
const commentsError = ref('');
const commentsHasMore = ref(false);
const commentLimit = ref(20);
const recommendedIds = ref([]);
const recommendationId = ref(null);
const playbackSources = ref([]);
const sourceIndex = ref(0);
const playbackLoading = ref(false);
const playbackError = ref('');
const recommendationEnded = ref(false);
const recommendationMuted = ref(settings.muted);
const recommendationPanel = ref('queue');
const mobilePanelOpen = ref(false);
const preparingDownloads = reactive(new Set());
let playbackRequest;
let commentRequest;
const mode = ref('');
const error = ref('');
const notice = ref('');
const lookupStatus = ref('');
const resolvingName = ref(false);
const resolvedProfile = ref('');
const resolvedLookup = ref('');
const resolvedAvatar = ref('');
const avatarProfile = ref('');
const resolvedAccount = ref('');
const resolvedAccountProfile = ref('');
const syncing = ref(false);
const syncStatus = ref('');
const libraryStatus = ref('');
const loginOpen = ref(false);
const loginBusy = ref(false);
const form = reactive({ name: '', profile: '', author: '', links: '', chosen: [] });
const incoming = ref(null);
let timer;
let refreshTimer;
let libraryTimer;
let autoName = '';
let autoProfile = '';

const tabs = [{ id: 'recommend', label: '推荐', icon: '▶' }, { id: 'all', label: '全部作品', icon: '▤' }, { id: 'unwatched', label: '待看', icon: '◷' }, { id: 'saved', label: '收藏', icon: '☆' }];
const authors = computed(() => state.authors);
const videos = computed(() => state.videos.filter(video => authors.value.some(author => author.id === video.author)));
const counts = computed(() => ({ recommend: videos.value.length, all: videos.value.length, unwatched: videos.value.filter(v => !v.watched).length, saved: videos.value.filter(v => v.saved).length }));
const recommendedQueue = computed(() => recommendedIds.value.map(id => videos.value.find(video => video.id === id)).filter(Boolean));
const recommendationIndex = computed(() => recommendedQueue.value.findIndex(video => video.id === recommendationId.value));
const recommendedVideo = computed(() => recommendedQueue.value[recommendationIndex.value]);
const playbackSource = computed(() => playbackSources.value[sourceIndex.value] || '');
const selectedAuthor = computed(() => authors.value.find(a => a.id === view.value));
const heading = computed(() => ({ recommend: '推荐', all: '我的关注', unwatched: '待看作品', saved: '我的收藏' })[view.value] || selectedAuthor.value?.name || '我的关注');
const authorName = id => authors.value.find(a => a.id === id)?.name || '';
const authorById = id => authors.value.find(a => a.id === id);
const filteredVideos = computed(() => {
  const query = search.value.trim().toLowerCase();
  return videos.value.filter(v => {
    const matchesView = view.value === 'all' || (view.value === 'unwatched' && !v.watched) || (view.value === 'saved' && v.saved) || v.author === view.value;
    return matchesView && `${v.title} ${authorName(v.author)}`.toLowerCase().includes(query);
  }).sort((a, b) => sort.value === 'new' ? b.added - a.added : a.added - b.added);
});
const emptyTitle = computed(() => search.value.trim() ? '没有匹配的作品' : !authors.value.length ? '从关注一个创作者开始' : view.value === 'saved' ? '还没有收藏作品' : view.value === 'unwatched' ? '没有待看的作品' : '这里还没有作品');
const emptyDescription = computed(() => search.value.trim() ? '试试其他关键词。' : !authors.value.length ? '添加你喜欢的抖音创作者，自动抓取他们的短视频。' : view.value === 'saved' ? '在作品下方点击收藏，稍后就可以在这里找到它。' : '刷新作品以自动抓取创作者的短视频，也可以手动导入作品链接。');
const managedAuthor = computed(() => authors.value.find(a => a.id === form.author));
const incomingAuthor = computed(() => authors.value.find(a => a.url === incoming.value?.profile));
const modalTitle = computed(() => ({ add: '添加关注', import: '导入作品', manage: '管理关注', help: '导入作品指南', receive: '确认导入作品' })[mode.value]);
const submitLabel = computed(() => ({ add: '添加关注', import: '导入', manage: '保存', receive: '确认导入' })[mode.value]);
const lookupKey = computed(() => shortProfileLink(form.profile) || douyinAccount(form.profile));
const authorProfile = computed(() => profile(form.profile) || (lookupKey.value && lookupKey.value === resolvedLookup.value ? resolvedProfile.value : ''));

const libraryClient = createLibraryClient(state, storageKey, message => { libraryStatus.value = message; }, () => {
  if (!['recommend', 'all', 'unwatched', 'saved', 'settings'].includes(view.value) && !state.authors.some(author => author.id === view.value)) view.value = 'all';
});
function save() { libraryClient.save(); }
function createAuthorId() {
  return crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}
function toast(message) {
  notice.value = message;
  clearTimeout(timer);
  timer = setTimeout(() => { notice.value = ''; }, 3000);
}
async function requestProfile(url, collectVideos, signal) {
  const query = new URLSearchParams({ url, videos: collectVideos ? '1' : '0' });
  const response = await fetch(`/api/profile?${query}`, { signal });
  const result = await response.json();
  if (!response.ok && !result.error) throw Error('抖音主页解析失败。');
  return result;
}
watch([() => form.profile, mode, loginOpen], ([input, type, isLoginOpen], _, onCleanup) => {
  lookupStatus.value = '';
  resolvingName.value = false;
  const direct = profile(input);
  const short = shortProfileLink(input);
  const account = !direct && !short ? douyinAccount(input) : '';
  const lookup = short || account;
  const url = direct || lookup;
  if (resolvedLookup.value !== lookup) { resolvedProfile.value = ''; resolvedLookup.value = ''; resolvedAccount.value = ''; }
  const knownProfile = direct || resolvedProfile.value;
  if (resolvedAccountProfile.value !== knownProfile) { resolvedAccountProfile.value = ''; resolvedAccount.value = ''; }
  if (avatarProfile.value !== knownProfile) { avatarProfile.value = ''; resolvedAvatar.value = ''; }
  if (autoProfile && autoProfile !== knownProfile && form.name === autoName) form.name = '';
  if (autoProfile !== knownProfile) { autoName = ''; autoProfile = ''; }
  if (pagesMode || type !== 'add' || !url || isLoginOpen) return;
  const previousName = form.name;
  const controller = new AbortController();
  const delay = setTimeout(async () => {
    resolvingName.value = true;
    lookupStatus.value = account ? '正在搜索匹配的抖音号…' : short && !direct ? '正在解析作者分享短链接和昵称…' : '正在解析创作者昵称…';
    try {
      const result = await requestProfile(url, false, AbortSignal.any([controller.signal, AbortSignal.timeout(75000)]));
      const name = typeof result.name === 'string' ? result.name : '';
      if (controller.signal.aborted) return;
      const canonical = profile(result.profile || '') || direct;
      if (canonical && result.avatar) { avatarProfile.value = canonical; resolvedAvatar.value = result.avatar; }
      if (canonical && lookup && !direct) { resolvedProfile.value = canonical; resolvedLookup.value = lookup; }
      if (canonical && result.account) { resolvedAccount.value = result.account; resolvedAccountProfile.value = canonical; }
      if (name && form.name === previousName && authorProfile.value === canonical) {
        form.name = autoName = name.trim().slice(0, 60);
        autoProfile = canonical;
      }
      lookupStatus.value = name ? '作者主页和昵称解析成功' : canonical ? '作者主页已解析，请填写昵称或登录抖音后重试。' : result.error || '暂时无法匹配创作者。';
    } catch {
      if (!controller.signal.aborted) lookupStatus.value = '昵称解析失败，请手动填写。';
    } finally {
      if (!controller.signal.aborted) resolvingName.value = false;
    }
  }, account ? 800 : 350);
  onCleanup(() => { clearTimeout(delay); controller.abort(); });
});
async function toggleLogin() {
  if (pagesMode) return toast(backendRequired);
  if (loginBusy.value) return;
  loginBusy.value = true;
  const finishing = loginOpen.value;
  try {
    const response = await fetch(`/api/browser/${finishing ? 'finish' : 'login'}`, { method: 'POST' });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || '无法启动登录窗口。');
    loginOpen.value = data.loginOpen;
    if (finishing) {
      toast('登录窗口已关闭，正在使用保存的会话。');
    } else {
      syncStatus.value = '请在打开的抖音浏览器窗口登录，完成后返回这里点击「完成登录」。';
      toast(syncStatus.value);
    }
  } catch (failure) { toast(failure.message); }
  finally { loginBusy.value = false; }
  if (finishing && !loginOpen.value && authors.value.length) syncAuthors(authors.value);
}
function videoId(value) {
  if (/^\d{16,22}$/.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && ['www.douyin.com', 'douyin.com'].includes(url.hostname)) return url.pathname.match(/^\/video\/(\d{16,22})\/?$/)?.[1] || '';
  } catch {}
  return '';
}
async function openModal(type) {
  mode.value = type;
  error.value = '';
  await nextTick();
  if (!modal.value.open) modal.value.showModal();
}
function addAuthor() {
  autoName = autoProfile = '';
  resolvedProfile.value = resolvedLookup.value = '';
  resolvedAvatar.value = avatarProfile.value = '';
  resolvedAccount.value = resolvedAccountProfile.value = '';
  Object.assign(form, { name: '', profile: '' });
  openModal('add');
}
function importVideos() {
  if (!authors.value.length) return addAuthor();
  Object.assign(form, { author: selectedAuthor.value?.id || authors.value[0].id, links: '' });
  openModal('import');
}
function manage(author) {
  Object.assign(form, { author: author.id, name: author.name });
  openModal('manage');
}
function addVideos(author, list, notify = true) {
  let added = 0;
  for (const video of list) {
    const id = videoId(String(video?.id));
    if (!id) continue;
    const existing = state.videos.find(v => v.id === id);
    const publishedAt = Number(video.publishedAt) || 0;
    if (existing) {
      if (existing.author === author.id && publishedAt) existing.publishedAt = publishedAt;
      continue;
    }
    state.videos.push({ id, author: author.id, title: String(video.title || '抖音作品').slice(0, 240), cover: String(video.cover || ''), publishedAt, added: Date.now() - added, watched: false, saved: false });
    added++;
  }
  save();
  if (notify) toast(`已导入 ${added} 个新作品`);
  return added;
}
const pendingAuthors = new Map();
let activeSync = null;
function syncAuthors(list) {
  if (pagesMode) return toast(backendRequired);
  if (loginOpen.value || loginBusy.value) { syncStatus.value = '请先完成抖音登录，再刷新作品。'; return; }
  for (const author of list) pendingAuthors.set(author.id, author);
  if (activeSync) return activeSync;
  activeSync = (async () => {
    syncing.value = true;
    let imported = 0;
    let failed = 0;
    let failureMessage = '';
    try {
      while (pendingAuthors.size) {
        const [id, author] = pendingAuthors.entries().next().value;
        pendingAuthors.delete(id);
        if (!authors.value.some(a => a.id === id)) continue;
        syncStatus.value = `正在抓取 ${author.name} 的作品…`;
        let list = [];
        try {
          const data = await requestProfile(author.url, true, AbortSignal.timeout(75000));
          if (Array.isArray(data.videos)) list = data.videos;
          if (data.error) failureMessage = data.error;
        } catch { failureMessage = '浏览器抓取超时，请检查本地服务及抖音登录状态。'; }
        if (!authors.value.some(a => a.id === id)) continue;
        if (list.length) imported += addVideos(author, list, false);
        else failed++;
      }
      syncStatus.value = failed ? `新增 ${imported} 条作品，${failed} 位创作者暂未抓取到作品。${failureMessage || '请登录抖音并刷新作品。'}` : `抓取完成，新增 ${imported} 条作品。`;
      toast(syncStatus.value);
    } finally { syncing.value = false; activeSync = null; }
  })();
  return activeSync;
}
function submit() {
  try {
    const name = form.name.trim();
    if (mode.value === 'add') {
      const url = authorProfile.value;
      if (!name || !url) throw Error('请输入昵称与有效的抖音个人主页链接。');
      if (authors.value.some(a => a.url === url)) throw Error('此创作者已经添加。');
      const author = { id: createAuthorId(), name, url, avatar: avatarProfile.value === url ? resolvedAvatar.value : '', account: resolvedAccountProfile.value === url ? resolvedAccount.value : '' };
      state.authors.push(author);
      save(); view.value = author.id;
      if (!pagesMode) syncAuthors([author]);
    } else if (mode.value === 'import') {
      const ids = form.links.split(/\n/).map(line => line.trim()).filter(Boolean).map(videoId);
      if (!ids.length || ids.some(id => !id)) throw Error('请使用完整的视频地址或有效视频 ID。');
      if (!managedAuthor.value) throw Error('请选择创作者。');
      addVideos(managedAuthor.value, ids.map(id => ({ id })));
    } else if (mode.value === 'manage') {
      if (!name) throw Error('请输入昵称');
      managedAuthor.value.name = name; save();
    } else if (mode.value === 'receive') {
      const chosen = form.chosen.map(index => incoming.value.videos[index]);
      if (!chosen.length) throw Error('请选择要导入的作品');
      let author = incomingAuthor.value;
      if (!author) {
        if (!name) throw Error('请输入创作者昵称');
        author = { id: createAuthorId(), name, url: incoming.value.profile };
        state.authors.push(author);
      }
      addVideos(author, chosen); view.value = author.id;
    }
    modal.value.close();
  } catch (failure) { error.value = failure.message; }
}
function removeAuthor() {
  const author = managedAuthor.value;
  if (!author || !confirm(`取消关注 ${author.name} 并移除其全部作品？`)) return;
  state.authors = state.authors.filter(a => a.id !== author.id);
  state.videos = state.videos.filter(v => v.author !== author.id);
  if (view.value === author.id) view.value = 'all';
  save(); modal.value.close();
}
function removeVideo(video) {
  if (confirm('移除此作品？')) {
    state.videos = state.videos.filter(v => v.id !== video.id);
    save();
  }
}
function toggle(video, field) { video[field] = !video[field]; save(); }
function resetComments(video) {
  commentRequest?.abort();
  comments.value = [];
  commentsError.value = '';
  commentsHasMore.value = false;
  commentLimit.value = 20;
  commentsLoading.value = false;
  currentVideo.value = video;
}
async function play(video) {
  video.watched = true; save();
  resetComments(video);
  detailOpen.value = true;
  await nextTick();
  player.value.showModal();
  await loadNativePlayback(video);
  if (currentVideo.value?.id === video.id && player.value.open) loadComments(20);
}
function recommendationDate(video) {
  const time = publishedTime(video);
  return time ? `${video.publishedAt ? '' : '约 '}${new Date(time).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })}` : '发布时间未知';
}
async function loadNativePlayback(video) {
  if (pagesMode) { playbackError.value = backendRequired; return; }
  playbackRequest?.abort();
  const controller = new AbortController();
  playbackRequest = controller;
  playbackSources.value = [];
  sourceIndex.value = 0;
  playbackLoading.value = true;
  playbackError.value = '';
  try {
    const response = await fetch(`/api/playback?id=${encodeURIComponent(video.id)}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]) });
    const result = await response.json();
    if (controller.signal.aborted || currentVideo.value?.id !== video.id) return;
    if (result.publishedAt) { video.publishedAt = result.publishedAt; save(); }
    if (!response.ok || !result.sources?.length) throw Error(result.error || '暂时无法加载原生视频。');
    playbackSources.value = result.sources;
  } catch (failure) {
    if (!controller.signal.aborted) playbackError.value = failure.name === 'TimeoutError' ? '视频加载超时，可以重试或切换下一条。' : failure.message;
  } finally {
    if (!controller.signal.aborted) playbackLoading.value = false;
  }
}
async function downloadVideo(video) {
  if (pagesMode) return toast(backendRequired);
  if (!video || preparingDownloads.has(video.id)) return;
  preparingDownloads.add(video.id);
  try {
    let source = currentVideo.value?.id === video.id ? playbackSource.value : '';
    if (!source) {
      const response = await fetch(`/api/playback?id=${encodeURIComponent(video.id)}`, { signal: AbortSignal.timeout(90000) });
      const result = await response.json();
      if (!response.ok || !result.sources?.length) throw Error(result.error || '无法获取可下载的视频。');
      source = result.sources[0];
    }
    const url = new URL(source, location.origin);
    if (url.origin !== location.origin || url.pathname !== '/api/media') throw Error('下载地址无效，请重新加载视频。');
    url.searchParams.set('download', '1');
    const anchor = document.createElement('a');
    anchor.href = url.href;
    anchor.download = '';
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    toast('下载已开始，请查看浏览器的下载列表。');
  } catch (failure) { toast(failure.name === 'TimeoutError' ? '视频下载准备超时，请重试。' : failure.message); }
  finally { preparingDownloads.delete(video.id); }
}
async function selectRecommendation(video) {
  if (!video) return;
  recommendationId.value = video.id;
  recommendationEnded.value = false;
  resetComments(video);
  await loadNativePlayback(video);
  if (view.value === 'recommend' && recommendationId.value === video.id && recommendationPanel.value === 'comments') loadComments(20);
}
function startRecommendation() {
  recommendedIds.value = newestFirst(videos.value).map(video => video.id);
  recommendationEnded.value = false;
  if (recommendedQueue.value.length) selectRecommendation(recommendedQueue.value[0]);
  else recommendationId.value = null;
}
function stepRecommendation(direction) {
  if (view.value !== 'recommend' || !recommendedVideo.value) return;
  const next = recommendationIndex.value + direction;
  if (next >= 0 && next < recommendedQueue.value.length) selectRecommendation(recommendedQueue.value[next]);
  else if (direction > 0) recommendationEnded.value = true;
}
function onRecommendationPlay() {
  const video = recommendedVideo.value;
  if (video && !video.watched) { video.watched = true; save(); }
}
function onPlaybackError() {
  if (sourceIndex.value + 1 < playbackSources.value.length) sourceIndex.value++;
  else { playbackSources.value = []; playbackError.value = '原生视频暂时无法播放，请重试或切换其他作品。'; }
}
function changeRecommendationPanel(panel) {
  recommendationPanel.value = panel;
  if (panel === 'comments' && currentVideo.value && !comments.value.length && !commentsLoading.value && !playbackLoading.value) loadComments(20);
}
function openMobilePanel(panel) {
  mobilePanelOpen.value = true;
  changeRecommendationPanel(panel);
}
function selectQueueVideo(video) {
  mobilePanelOpen.value = false;
  selectRecommendation(video);
}
watch(view, (next, previous) => {
  mobilePanelOpen.value = false;
  if (next === 'recommend') startRecommendation();
  else if (previous === 'recommend') {
    playbackRequest?.abort();
    playbackSources.value = [];
    recommendationId.value = null;
    resetComments(null);
  }
});
watch(videos, list => {
  if (view.value === 'recommend' && list.length && !recommendedVideo.value) startRecommendation();
  else if (view.value === 'recommend' && list.length) recommendedIds.value = newestFirst(list).map(video => video.id);
  else if (view.value === 'recommend' && !list.length) { playbackRequest?.abort(); recommendationId.value = null; playbackSources.value = []; resetComments(null); }
});
async function loadComments(limit = commentLimit.value) {
  if (pagesMode) { commentsError.value = backendRequired; return; }
  const video = currentVideo.value;
  if (!video) return;
  commentRequest?.abort();
  const controller = new AbortController();
  commentRequest = controller;
  commentsLoading.value = true;
  commentsError.value = '';
  try {
    const query = new URLSearchParams({ id: video.id, limit: String(limit) });
    const response = await fetch(`/api/comments?${query}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]) });
    const data = await response.json();
    if (controller.signal.aborted || currentVideo.value?.id !== video.id) return;
    if (!response.ok) throw Error(data.error || '评论加载失败。');
    const incoming = Array.isArray(data.comments) ? data.comments : [];
    const previous = limit > commentLimit.value ? comments.value : [];
    comments.value = [...new Map([...previous, ...incoming].map(comment => [comment.id, comment])).values()];
    commentLimit.value = limit;
    commentsHasMore.value = Boolean(data.hasMore) && limit < 100;
    commentsError.value = data.error || (previous.length && comments.value.length === previous.length && data.hasMore ? '暂未加载到更多评论，可以刷新后重试。' : '');
  } catch (failure) {
    if (!controller.signal.aborted) commentsError.value = failure.name === 'TimeoutError' ? '评论加载超时，请重试。' : failure.message;
  } finally {
    if (commentRequest === controller) commentsLoading.value = false;
  }
}
function closePlayer() {
  detailOpen.value = false;
  commentRequest?.abort();
  playbackRequest?.abort();
  playbackSources.value = [];
  playbackLoading.value = false;
  currentVideo.value = null;
}
function receiveImport() {
  if (!location.hash.startsWith('#import=')) return;
  try {
    const payload = JSON.parse(decodeURIComponent(location.hash.slice(8)));
    const url = profile(payload.profile);
    if (!url || !Array.isArray(payload.videos)) throw Error('无效的主页数据');
    const items = payload.videos.filter(v => v && videoId(String(v.id))).slice(0, 200);
    if (!items.length) throw Error('没有可导入的作品');
    incoming.value = { profile: url, videos: items };
    Object.assign(form, { name: String(payload.name || '').slice(0, 60), chosen: items.map((_, index) => index) });
    openModal('receive');
  } catch (failure) { toast(failure.message); }
  history.replaceState(null, '', location.pathname);
}
onMounted(async () => {
  await libraryClient.sync();
  receiveImport();
  window.addEventListener('hashchange', receiveImport);
  if (pagesMode) {
    if (view.value === 'recommend' && !recommendationId.value) startRecommendation();
    return;
  }
  try { const response = await fetch('/api/browser/status'); if (response.ok) loginOpen.value = (await response.json()).loginOpen; } catch {}
  const missing = authors.value.filter(author => !state.videos.some(video => video.author === author.id));
  if (missing.length) syncAuthors(missing);
  if (!loginOpen.value) {
    const missingMetadata = authors.value.filter(author => (!author.avatar || !author.account) && !missing.some(item => item.id === author.id));
    for (const author of missingMetadata) {
      try { await requestProfile(author.url, false, AbortSignal.timeout(75000)); } catch {}
    }
    if (missingMetadata.length) await libraryClient.sync();
  }
  scheduleRefresh();
  if (view.value === 'recommend' && !recommendationId.value) startRecommendation();
  libraryTimer = setInterval(() => { if (!document.hidden) libraryClient.sync(); }, 5000);
  document.addEventListener('visibilitychange', refreshLibrary);
});
function scheduleRefresh() {
  clearInterval(refreshTimer);
  if (pagesMode || !settings.refreshMinutes) return;
  refreshTimer = setInterval(async () => {
    try {
      const response = await fetch('/api/schedule');
      if (response.ok && (await response.json()).enabled) return;
    } catch { return; }
    if (authors.value.length && !syncing.value && !loginOpen.value && !loginBusy.value) syncAuthors(authors.value);
  }, settings.refreshMinutes * 60 * 1000);
}
function updateSettings(next) {
  try {
    saveSettings(next);
    Object.assign(settings, next);
    sort.value = settings.sort;
    recommendationMuted.value = settings.muted;
    scheduleRefresh();
    toast('设置已保存');
  } catch {
    toast('设置保存失败，请检查浏览器存储权限。');
  }
}
function refreshLibrary() { if (!document.hidden) libraryClient.sync(); }
onUnmounted(() => { window.removeEventListener('hashchange', receiveImport); document.removeEventListener('visibilitychange', refreshLibrary); clearTimeout(timer); clearInterval(refreshTimer); clearInterval(libraryTimer); commentRequest?.abort(); playbackRequest?.abort(); });
</script>

<template>
  <aside>
    <a class="brand" :href="homeUrl" aria-label="只看首页"><span class="logo">▶</span><span>只看<span class="brand-dot">.</span><small>我的抖音订阅</small></span></a>
    <nav aria-label="视频分类">
      <button v-for="tab in tabs" :key="tab.id" class="nav" :class="{ active: view === tab.id }" @click="view = tab.id"><span>{{ tab.icon }}</span>{{ tab.id === 'saved' ? '已收藏' : tab.label }} <b>{{ counts[tab.id] }}</b></button>
      <button class="nav" :class="{ active: view === 'settings' }" :aria-current="view === 'settings' ? 'page' : undefined" @click="view = 'settings'"><span aria-hidden="true">⚙</span>设置</button>
    </nav>
    <div class="section-label">我的关注 <button aria-label="添加关注" @click="addAuthor">＋</button></div>
    <div id="authors">
      <div v-for="author in authors" :key="author.id" class="author"><button class="nav" :class="{ active: view === author.id }" @click="view = author.id"><AuthorAvatar :author="author" /><span>{{ author.name }}</span></button><button class="author-menu" :aria-label="`管理${author.name}`" @click="manage(author)">⋯</button></div>
      <div v-if="!authors.length" class="empty-authors">还没有关注创作者</div>
    </div>
    <button class="help" @click="openModal('help')">ⓘ　自动抓取指南</button>
  </aside>
  <nav class="mobile-nav" aria-label="手机版底部导航">
    <button v-for="tab in tabs" :key="tab.id" :class="{ active: view === tab.id || (tab.id === 'all' && selectedAuthor) }" :aria-current="view === tab.id || (tab.id === 'all' && selectedAuthor) ? 'page' : undefined" @click="view = tab.id"><span aria-hidden="true">{{ tab.icon }}</span><span>{{ tab.id === 'all' ? '关注' : tab.label }}</span></button>
    <button :class="{ active: view === 'settings' }" :aria-current="view === 'settings' ? 'page' : undefined" @click="view = 'settings'"><span aria-hidden="true">⚙</span><span>设置</span></button>
  </nav>
  <main>
    <p v-if="pagesMode" class="sync-status" role="status">GitHub Pages 版 · 支持手动导入、收藏及观看记录。自动抓取、播放、评论和下载需要本地服务。<a href="https://github.com/YQisme/FollowView#九docker-部署" target="_blank" rel="noopener noreferrer">查看部署说明 ↗</a></p>
    <SettingsPage v-if="view === 'settings'" :settings="settings" @save="updateSettings" />
    <template v-else>
    <header><div class="status"><span></span> 私人订阅空间</div><div class="actions"><button class="secondary" :disabled="syncing || loginBusy" @click="toggleLogin">{{ loginBusy ? '正在处理…' : loginOpen ? '完成登录' : '抖音登录' }}</button><button class="secondary" :disabled="syncing || loginOpen || loginBusy || !authors.length" @click="syncAuthors(selectedAuthor ? [selectedAuthor] : authors)">{{ syncing ? '抓取中…' : '↻ 刷新作品' }}</button><button class="secondary" @click="importVideos">＋ 导入作品</button><button class="primary" @click="addAuthor">添加关注</button></div></header>
    <section class="intro"><div><p class="kicker">抖音 / 关注精选</p><h1>{{ heading }}</h1><p id="subtitle">{{ view === 'recommend' ? '来自全部关注创作者的最新作品，按发布时间浏览。' : '专注于你想看的创作者，按作品收录时间浏览。' }}</p></div><div class="count"><strong>{{ authors.length }}</strong><span>位关注创作者</span></div></section>
    <div class="toolbar"><div class="tabs"><button v-for="tab in tabs" :key="tab.id" class="tab" :class="{ active: view === tab.id }" @click="view = tab.id">{{ tab.label }}</button></div><label v-if="view !== 'recommend'" class="search">⌕ <input v-model="search" placeholder="搜索作品或作者" aria-label="搜索作品或作者"></label><select v-if="view !== 'recommend'" v-model="sort" aria-label="排序"><option value="new">最近收录</option><option value="old">最早收录</option></select><button v-else class="secondary" :disabled="!videos.length" @click="startRecommendation">从最新开始</button></div>
    <p v-if="syncStatus" class="sync-status" role="status">{{ syncStatus }}</p>
    <p v-if="libraryStatus" class="sync-status" role="status">{{ libraryStatus }} 本地修改将在恢复连接后同步。</p>
    <section v-if="view === 'recommend'" class="recommendation-view" aria-label="推荐视频">
      <div v-if="!recommendedVideo" class="empty"><div class="empty-art" aria-hidden="true"><i></i><i></i><i>▶</i></div><h2>{{ syncing ? '正在获取最新作品' : '还没有可播放的作品' }}</h2><p>添加创作者或刷新作品后，最新视频将在这里自动播放。</p><button class="primary" :disabled="syncing" @click="authors.length ? syncAuthors(authors) : addAuthor()">{{ authors.length ? '刷新作品' : '添加关注' }}</button></div>
      <div v-else class="recommendation-layout">
        <div class="recommendation-main">
          <div class="recommendation-screen">
            <div v-if="recommendationEnded" class="playback-state"><div class="playback-symbol">✓</div><h2>本轮播放已完成</h2><button class="primary" @click="startRecommendation">从最新开始</button></div>
            <div v-else-if="playbackLoading" class="playback-state"><div class="playback-symbol">▶</div><p role="status">正在加载视频…</p></div>
            <video v-else-if="playbackSource" :key="`${recommendedVideo.id}-${sourceIndex}`" :src="playbackSource" :muted="recommendationMuted" controls autoplay playsinline :poster="recommendedVideo.cover || undefined" @play="onRecommendationPlay" @ended="settings.autoNext && stepRecommendation(1)" @error="onPlaybackError" @volumechange="recommendationMuted = $event.target.muted"></video>
            <div v-else class="playback-state"><div class="playback-symbol">▶</div><p role="status">{{ playbackError || '视频暂时无法播放' }}</p><button class="primary" @click="selectRecommendation(recommendedVideo)">重新加载</button></div>
          </div>
          <div class="recommendation-information"><div class="recommendation-author"><AuthorAvatar :author="authorById(recommendedVideo.author)" />{{ authorName(recommendedVideo.author) }}<span class="recommendation-date">{{ recommendationDate(recommendedVideo) }}</span></div><h2>{{ recommendedVideo.title }}</h2><div class="recommendation-controls"><button class="secondary" :disabled="recommendationIndex <= 0" @click="stepRecommendation(-1)"><span aria-hidden="true">⏮</span><span>上一条</span></button><button class="primary" :disabled="recommendationIndex >= recommendedQueue.length - 1" @click="stepRecommendation(1)"><span>下一条</span><span aria-hidden="true">⏭</span></button><button class="secondary" @click="toggle(recommendedVideo, 'saved')">{{ recommendedVideo.saved ? '★ 已收藏' : '☆ 收藏' }}</button><button class="secondary" :disabled="preparingDownloads.has(recommendedVideo.id)" @click="downloadVideo(recommendedVideo)">{{ preparingDownloads.has(recommendedVideo.id) ? '准备中' : '下载' }}</button><button class="secondary mobile-only" @click="openMobilePanel('comments')">评论</button><button class="secondary mobile-only" @click="openMobilePanel('queue')">队列</button><span class="recommendation-progress">{{ recommendationIndex + 1 }} / {{ recommendedQueue.length }}</span></div></div>
        </div>
        <button v-if="mobilePanelOpen" class="mobile-panel-backdrop mobile-only" aria-label="关闭视频面板" @click="mobilePanelOpen = false"></button>
        <div class="recommendation-side" :class="{ 'mobile-panel-open': mobilePanelOpen }"><div class="recommendation-side-tabs"><button class="tab" :class="{ active: recommendationPanel === 'queue' }" @click="changeRecommendationPanel('queue')">播放队列</button><button class="tab" :class="{ active: recommendationPanel === 'comments' }" @click="changeRecommendationPanel('comments')">评论</button><button class="mobile-panel-close mobile-only" aria-label="关闭视频面板" @click="mobilePanelOpen = false">✕</button></div>
          <div v-if="recommendationPanel === 'queue'" class="recommendation-queue"><button v-for="(video,index) in recommendedQueue" :key="video.id" class="queue-item" :class="{ active: video.id === recommendationId }" @click="selectQueueVideo(video)"><span class="queue-number">{{ video.id === recommendationId ? '▶' : index + 1 }}</span><span class="queue-cover"><img v-if="video.cover" :src="video.cover" alt="" loading="lazy" @error="video.cover = ''"><span v-else>▶</span></span><span class="queue-text"><strong>{{ video.title }}</strong><small>{{ authorName(video.author) }}</small><small>{{ recommendationDate(video) }}</small></span></button></div>
          <CommentsPanel v-else :comments="comments" :loading="commentsLoading || playbackLoading" :error="commentsError" :has-more="commentsHasMore" @refresh="loadComments()" @more="loadComments(Math.min(commentLimit + 20, 100))" />
        </div>
      </div>
    </section>
    <section v-else aria-live="polite">
      <div v-if="!filteredVideos.length" class="empty"><div class="empty-art" aria-hidden="true"><i></i><i></i><i>▶</i></div><h2>{{ syncing ? '正在抓取作品' : emptyTitle }}</h2><p>{{ emptyDescription }}</p><button v-if="!search.trim() && view !== 'saved'" class="primary" :disabled="syncing && !!authors.length" @click="authors.length ? syncAuthors(selectedAuthor ? [selectedAuthor] : authors) : addAuthor()">{{ authors.length ? (syncing ? '抓取中…' : '刷新作品') : '＋ 添加创作者' }}</button></div>
      <div v-else class="grid">
        <article v-for="video in filteredVideos" :key="video.id" class="card"><button class="cover" :aria-label="`播放${video.title}`" @click="play(video)"><img v-if="video.cover && /^https:\/\//.test(video.cover)" :src="video.cover" alt="" loading="lazy" referrerpolicy="no-referrer" @error="video.cover = ''"><span>▶</span></button><div class="card-body"><h3>{{ video.title }}</h3><p class="card-author"><AuthorAvatar :author="authorById(video.author)" /><span>{{ authorName(video.author) }} · {{ new Date(video.added).toLocaleDateString('zh-CN') }}</span></p><div class="card-actions"><button @click="toggle(video, 'watched')">{{ video.watched ? '已看 ✓' : '待看' }}</button><button @click="toggle(video, 'saved')">{{ video.saved ? '★ 已收藏' : '☆ 收藏' }}</button><button :disabled="preparingDownloads.has(video.id)" @click="downloadVideo(video)">{{ preparingDownloads.has(video.id) ? '准备中' : '下载' }}</button><button aria-label="移除作品" @click="removeVideo(video)">移除</button></div></div></article>
      </div>
    </section>
    </template>
  </main>
  <dialog ref="modal" @close="mode = ''">
    <form @submit.prevent="submit">
      <h2>{{ modalTitle }}</h2>
      <template v-if="mode === 'add'"><p>输入抖音号，或粘贴作者主页、分享短链接及整段分享文案。</p><label for="profile">抖音号或主页链接</label><textarea id="profile" class="profile-input" v-model="form.profile" required placeholder="输入抖音号，或粘贴 https://v.douyin.com/…"></textarea><p v-if="authorProfile && lookupKey">已解析主页：<a :href="authorProfile" target="_blank" rel="noopener noreferrer">查看作者主页 ↗</a></p><label for="name">创作者昵称</label><input id="name" v-model="form.name" required maxlength="60" :placeholder="resolvingName ? '正在解析…' : '自动解析或手动填写'"><p v-if="lookupStatus" role="status">{{ lookupStatus }}</p><p v-if="loginOpen">请在打开的浏览器中登录抖音，完成后点击下方按钮。</p><button type="button" class="secondary" :disabled="loginBusy || syncing" @click="toggleLogin">{{ loginBusy ? '正在处理…' : loginOpen ? '完成登录' : '打开抖音登录窗口' }}</button></template>
      <template v-if="mode === 'import'"><p>选择创作者，粘贴其抖音网页版视频地址或视频 ID，每行一条。</p><label for="author">创作者</label><select id="author" v-model="form.author"><option v-for="author in authors" :key="author.id" :value="author.id">{{ author.name }}</option></select><label for="links">作品地址</label><textarea id="links" v-model="form.links" required placeholder="https://www.douyin.com/video/…"></textarea><p>请确认这些视频均出自所选创作者。</p></template>
      <template v-if="mode === 'manage' && managedAuthor"><p><a :href="managedAuthor.url" target="_blank" rel="noopener noreferrer">打开抖音主页 ↗</a></p><label for="edit-name">创作者昵称</label><input id="edit-name" v-model="form.name" required maxlength="60"><p><button type="button" class="danger" @click="removeAuthor">取消关注并移除其作品</button></p></template>
      <template v-if="mode === 'help'"><p>1. 点击「抖音登录」打开独立的浏览器窗口，在抖音网站完成登录，再点击「完成登录」。登录会话保存在本机。</p><p>2. 添加创作者主页链接，应用自动解析昵称并抓取作品。</p><p>3. 点击「刷新作品」即时同步。页面打开期间，按设置中的自动刷新间隔获取关注创作者的新作品。</p><p>同一局域网内的设备共享关注、视频、收藏与观看记录，也可手动导入作品链接。</p></template>
      <template v-if="mode === 'receive' && incoming"><p>从 <a :href="incoming.profile" target="_blank" rel="noopener noreferrer">抖音作者主页</a> 找到 {{ incoming.videos.length }} 条作品。请核对均属于该创作者。</p><p v-if="incomingAuthor">创作者：{{ incomingAuthor.name }}</p><template v-else><label for="incoming-name">创作者昵称</label><input id="incoming-name" v-model="form.name" maxlength="60" required></template><div class="incoming-list"><label v-for="(video, index) in incoming.videos" :key="index"><input v-model="form.chosen" type="checkbox" :value="index">{{ video.title || video.id }}</label></div></template>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <div class="form-actions"><button type="button" class="secondary" @click="modal.close()">关闭</button><button v-if="submitLabel" type="submit" class="primary">{{ submitLabel }}</button></div>
    </form>
  </dialog>
  <dialog id="player" ref="player" @close="closePlayer">
    <template v-if="currentVideo && detailOpen">
      <div class="player-head"><h2>{{ currentVideo.title }}</h2><button aria-label="关闭播放器" @click="player.close()">✕</button></div>
      <div class="video-detail">
        <div class="video-pane"><div class="detail-player"><div v-if="playbackLoading" class="playback-state"><p role="status">正在加载原生视频…</p></div><video v-else-if="playbackSource" :key="`${currentVideo.id}-${sourceIndex}`" :src="playbackSource" controls autoplay playsinline :muted="settings.muted" :poster="currentVideo.cover || undefined" @error="onPlaybackError"></video><div v-else class="playback-state"><p role="status">{{ playbackError || '视频暂时无法播放' }}</p><button class="primary" @click="loadNativePlayback(currentVideo)">重新加载</button></div></div><div class="detail-actions"><button class="primary" :disabled="preparingDownloads.has(currentVideo.id)" @click="downloadVideo(currentVideo)">{{ preparingDownloads.has(currentVideo.id) ? '正在准备…' : '下载视频' }}</button><a :href="`https://www.douyin.com/video/${currentVideo.id}`" target="_blank" rel="noopener noreferrer">在抖音打开 ↗</a></div></div>
        <CommentsPanel :comments="comments" :loading="commentsLoading || playbackLoading" :error="commentsError" :has-more="commentsHasMore" @refresh="loadComments()" @more="loadComments(Math.min(commentLimit + 20, 100))" />
      </div>
    </template>
  </dialog>
  <div id="toast" role="status" :class="{ show: notice }">{{ notice }}</div>
</template>
