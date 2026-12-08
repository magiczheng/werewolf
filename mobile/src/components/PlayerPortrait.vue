<script setup lang="ts">
import { ref, watch } from 'vue';

defineOptions({ options: { virtualHost: true } });
const props = defineProps<{ src: string; label: string | number; seatBadge?: boolean }>();
const loaded = ref(false);
watch(() => props.src, () => { loaded.value = false; }, { flush: 'sync' });
</script>

<template>
  <view class="portrait" aria-hidden="true">
    <image v-if="src" :key="src" class="photo" :src="src" mode="aspectFill" @load="loaded = true" @error="loaded = false" />
    <text v-if="!loaded || seatBadge" class="monogram" :class="{ badge: loaded && seatBadge }">{{ label }}</text>
  </view>
</template>

<style scoped>
.portrait { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
.photo { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 50%; }
.monogram { position: relative; font: inherit; line-height: 1; }
.badge { position: absolute; bottom: -2px; left: -6px; min-width: 16px; height: 14px; box-sizing: border-box; padding: 0 2px; border: 1px solid #bda77d; border-radius: 7px; background: #17281f; color: #fff2cf; font-size: 10px; font-weight: 700; line-height: 12px; text-align: center; }
</style>
