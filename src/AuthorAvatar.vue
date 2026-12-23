<script setup>
import { ref, watch } from 'vue';
const props = defineProps({ author: Object });
const failed = ref(false);
watch(() => props.author?.avatar, () => { failed.value = false; });
</script>

<template>
  <span class="avatar" aria-hidden="true"><img v-if="author?.avatar && !failed" :src="author.avatar" alt="" referrerpolicy="no-referrer" loading="lazy" @error="failed = true"><span v-else>{{ author?.name?.[0] || '抖' }}</span></span>
</template>
