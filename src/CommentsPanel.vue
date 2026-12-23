<script setup>
defineProps({ comments: Array, loading: Boolean, error: String, hasMore: Boolean });
defineEmits(['refresh', 'more']);
const commentDate = time => time ? new Date(time * 1000).toLocaleDateString('zh-CN') : '';
</script>

<template>
  <section class="comments-pane" aria-label="视频评论">
    <div class="comments-head"><h3>评论 <span v-if="comments.length">{{ comments.length }}</span></h3><button class="secondary" :disabled="loading" @click="$emit('refresh')">刷新</button></div>
    <div class="comments-list" aria-live="polite">
      <article v-for="comment in comments" :key="comment.id" class="comment-row">
        <div class="comment-avatar"><img v-if="comment.avatar && /^https:\/\//.test(comment.avatar)" :src="comment.avatar" alt="" loading="lazy" referrerpolicy="no-referrer" @error="comment.avatar = ''"><span v-else>{{ comment.name?.[0] || '评' }}</span></div>
        <div class="comment-content"><strong>{{ comment.name }}</strong><p>{{ comment.text }}</p><div class="comment-meta"><span v-if="commentDate(comment.time)">{{ commentDate(comment.time) }}</span><span v-if="comment.likes !== null && comment.likes !== undefined">♡ {{ comment.likes }}</span></div></div>
      </article>
      <p v-if="loading" class="comment-message" role="status">正在加载抖音评论…</p>
      <div v-else-if="error" class="comment-message"><p>{{ error }}</p><button class="secondary" @click="$emit('refresh')">重试</button></div>
      <p v-else-if="!comments.length" class="comment-message">暂无评论</p>
      <button v-if="hasMore && !loading" class="secondary more-comments" @click="$emit('more')">加载更多评论</button>
    </div>
  </section>
</template>
