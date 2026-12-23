<script setup>
import { reactive } from 'vue';
import { defaultSettings } from './settings.js';

const props = defineProps({ settings: { type: Object, required: true } });
const emit = defineEmits(['save']);
const draft = reactive({ ...props.settings });
</script>

<template>
  <section class="settings-page">
    <div class="settings-heading">
      <h1>设置</h1>
      <p>自定义当前设备的浏览、播放和作品刷新方式。</p>
    </div>
    <form @submit.prevent="emit('save', { ...draft })">
      <section class="settings-group">
        <h2>浏览偏好</h2>
        <label class="settings-row"><span><strong>默认首页</strong><small>打开只看时首先进入的页面</small></span><select v-model="draft.home"><option value="all">全部作品</option><option value="recommend">推荐</option><option value="unwatched">待看</option><option value="saved">收藏</option></select></label>
        <label class="settings-row"><span><strong>默认排序</strong><small>作品列表的初始排序方式</small></span><select v-model="draft.sort"><option value="new">最近收录</option><option value="old">最早收录</option></select></label>
      </section>
      <section class="settings-group">
        <h2>视频播放</h2>
        <label class="settings-row"><span><strong>播放下一条</strong><small>推荐视频播放结束后自动切换</small></span><input v-model="draft.autoNext" type="checkbox" class="settings-switch"></label>
        <label class="settings-row"><span><strong>默认静音</strong><small>打开视频时默认关闭声音</small></span><input v-model="draft.muted" type="checkbox" class="settings-switch"></label>
      </section>
      <section class="settings-group">
        <h2>作品刷新</h2>
        <label class="settings-row"><span><strong>自动刷新间隔</strong><small>页面打开期间自动获取关注创作者的新作品</small></span><select v-model.number="draft.refreshMinutes"><option :value="0">关闭</option><option v-for="minutes in [5, 10, 15, 30, 60]" :key="minutes" :value="minutes">{{ minutes }} 分钟</option></select></label>
      </section>
      <div class="settings-actions"><button type="button" class="secondary" @click="Object.assign(draft, defaultSettings)">恢复默认</button><button class="primary" type="submit">保存设置</button></div>
    </form>
  </section>
</template>
