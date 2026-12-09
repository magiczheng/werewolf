<script setup lang="ts">
import { version as buildVersion } from '../../package.json';

function versionLabel() {
  try {
    const { miniProgram } = uni.getAccountInfoSync();
    if (miniProgram.envVersion === 'release') return `版本 ${miniProgram.version?.trim() || buildVersion} · 正式版`;
    if (miniProgram.envVersion === 'trial') return `版本 ${buildVersion} · 体验版`;
    if (miniProgram.envVersion === 'develop') return `版本 ${buildVersion} · 开发版`;
  } catch { /* The simulator may omit account information. */ }
  return `版本 ${buildVersion}`;
}

const label = versionLabel();
</script>

<template>
  <text class="mini-version">{{ label }}</text>
</template>

<style scoped>
.mini-version { display: block; color: var(--ww-quiet); font-size: 12px; line-height: 1.5; font-variant-numeric: tabular-nums; }
</style>
