<script lang="ts">
export default {};
</script>

<style>
page {
  --ww-bg: #101a17;
  --ww-field: #0d1714;
  --ww-surface: #182822;
  --ww-raised: #1a2b25;
  --ww-active: #2a4036;
  --ww-hover: #253b32;
  --ww-line: #394e44;
  --ww-divider: #2d4138;
  --ww-input-line: #5d7468;
  --ww-ink: #f4f0e6;
  --ww-muted: #c2cec4;
  --ww-quiet: #9caf9f;
  --ww-accent: #e2c899;
  --ww-accent-hover: #f0d9af;
  --ww-on-accent: #242117;
  --ww-good: #a9d9bd;
  --ww-danger: #e8a69a;
  --ww-radius-sm: 9px;
  --ww-radius: 14px;
  --ww-radius-lg: 20px;
  --ww-shadow: 0 8px 24px #050d0b30;
  --ww-space-2: 8px;
  --ww-space-3: 12px;
  --ww-space-4: 16px;
  --ww-press: 140ms;

  background: radial-gradient(ellipse at 50% 0%, #1c3028, transparent 58%), var(--ww-bg);
  color: var(--ww-ink);
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "HarmonyOS Sans SC", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, sans-serif;
}
button, input { box-sizing: border-box; }
button::after { border: 0; }
button, navigator, input {
  transition: background-color var(--ww-press) ease, border-color var(--ww-press) ease, color var(--ww-press) ease;
}
/* #ifdef H5 */
:is(button, uni-button, navigator, uni-navigator, input):focus-visible {
  outline: 2px solid var(--ww-accent);
  outline-offset: 2px;
}
/* #endif */
@keyframes ww-sheet-enter {
  from { opacity: .65; transform: translateY(10px); }
  to { opacity: 1; transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) {
  button, navigator, input { transition: none; }
}
</style>
