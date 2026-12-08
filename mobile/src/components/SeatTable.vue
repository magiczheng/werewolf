<script setup lang="ts">
import type { Player } from '../protocol';
import { avatarUrl } from '../server';
import PlayerPortrait from './PlayerPortrait.vue';

defineProps<{
  seats: { player: Player; own: boolean; status: string; activity: string; enabled: boolean; selected: boolean }[];
  night: boolean;
  lobby: boolean;
  finished: boolean;
  sittingSeat: number | null;
  locked: boolean;
}>();
defineEmits<{ choose: [seat: number] }>();
</script>

<template>
  <view class="felt" :class="{ night, lobby, dense: seats.length > 9, 'four-rows': seats.length > 12 }">
    <view class="seat-grid">
      <button v-for="seat in seats" :key="seat.player.seat" class="seat"
        :class="[seat.activity, { own: seat.own, empty: !seat.player.name, out: seat.player.name && !seat.player.alive && !finished, selected: seat.selected, tappable: seat.enabled, placing: sittingSeat === seat.player.seat && seat.enabled }]"
        :aria-disabled="locked || !seat.enabled"
        :aria-busy="sittingSeat === seat.player.seat && seat.enabled"
        :aria-label="seat.player.seat + '号 ' + (seat.player.name || '空位') + ' ' + seat.status"
        hover-class="none" @tap="!locked && seat.enabled && $emit('choose', seat.player.seat)">
        <view class="token">
          <PlayerPortrait v-if="seat.player.avatarKey" :key="seat.player.avatarKey" :src="avatarUrl(seat.player.avatarKey)" :label="seat.player.seat" seat-badge />
          <template v-else>
            <image v-if="finished && seat.player.role" class="result-art" :src="'/static/roles/' + seat.player.role + '.jpg'" mode="aspectFill" />
            <text class="number">{{ seat.player.seat }}</text>
          </template>
          <text v-if="seat.activity === 'done' || seat.enabled && !seat.player.name || seat.player.isSheriff"
            class="marker">{{ seat.player.isSheriff ? '警' : seat.activity === 'done' ? '✓' : '+' }}</text>
        </view>
        <text class="name">{{ seat.player.name || '空位' }}</text>
        <text class="status">{{ seat.status }}</text>
      </button>
    </view>
  </view>
</template>

<style scoped>
.felt {
  box-sizing: border-box;
  position: relative;
  padding: var(--ww-space-2);
  border: 1px solid var(--ww-divider);
  border-radius: var(--ww-radius);
  background: linear-gradient(150deg, #1e352b, #14251f);
}
.felt.night { border-color: #31524a; background: linear-gradient(150deg, #1b342f, #142621); }
.seat-grid { position: relative; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: stretch; gap: 5px; }
.dense .seat-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.seat { display: flex; flex-direction: column; align-items: center; justify-content: center; box-sizing: border-box; min-width: 0; width: 100%; min-height: 74px; line-height: 1.2; margin: 0; padding: 5px 2px 4px; border: 1px solid #bcd7c61e; border-radius: var(--ww-radius-sm); background: #bcd7c609; color: var(--ww-ink); gap: 3px; }
.seat.tappable { border-color: #bfa5748c; }
.seat.own { border-color: #e2c89973; background: #e2c89912; }
.seat.selected, .seat.speaking { border-color: var(--ww-accent); background: #e2c89920; }
.speaking .token { box-shadow: 0 0 0 2px #e2bf7452; }
.done .marker { color: var(--ww-good); border-color: #80b099; }
.empty .marker { color: var(--ww-accent); }
.seat.out { opacity: .65; }
.token { position: relative; width: 34px; height: 34px; flex: none; display: flex; align-items: center; justify-content: center; border-radius: 50%; color: var(--ww-ink); border: 1px solid #71877b; background: var(--ww-active); }
.placing .token { box-shadow: 0 0 0 2px var(--ww-accent); }
.own .token { color: var(--ww-on-accent); border-color: var(--ww-accent); background: var(--ww-accent); }
.empty .token { border-style: dashed; background: var(--ww-surface); }
.pending .token { border-color: #dbbd7f; }
.done .token { border-color: #86bf9b; }
.token { font-variant-numeric: tabular-nums; font-size: 18px; font-weight: 720; }
.number { position: relative; z-index: 1; font-size: inherit; line-height: 1; }
.marker { position: absolute; z-index: 2; right: -8px; top: -3px; min-width: 14px; height: 14px; padding: 0 1px; text-align: center; line-height: 14px; border: 1px solid #b49256; border-radius: 9px; background: #273c2b; color: #f2db9e; font-size: 9px; }
.result-art { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 50%; }
.result-art + .number { color: #fff4d6; text-shadow: 0 1px 3px #000, 0 1px 4px #000; }
.name, .status { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.name { color: var(--ww-ink); font-size: 12px; font-weight: 600; }
.status { min-height: 12px; color: var(--ww-muted); font-size: 10px; line-height: 12px; }
.empty .name, .pending .status { color: var(--ww-accent); }
.done .status { color: var(--ww-good); }
.speaking .status { color: #f8dc99; }
.dense .seat { min-height: 66px; }
.dense .token { width: 28px; height: 28px; }
.dense .number { font-size: 16px; }
.dense .marker { right: -11px; top: -4px; min-width: 12px; height: 12px; padding: 0; line-height: 12px; font-size: 8px; }
.felt.night .seat.tappable { border-color: #91baaf9e; }
.felt.night .seat.tappable.selected { border-color: #abd4c8; background: #abd4c827; }
.seat.tappable[aria-disabled="false"]:active { background: #e2c89928; }
/* #ifdef H5 */
@media (hover: hover) and (pointer: fine) {
  .seat.tappable[aria-disabled="false"]:hover { border-color: var(--ww-accent); background: #e2c89920; }
}
/* #endif */
@media (min-width: 375px) and (min-height: 680px) {
  .felt { padding: 13px; }
  .lobby .seat { min-height: 84px; }
  .lobby.dense .seat { min-height: 71px; }
  .lobby .token { width: 38px; height: 38px; }
  .lobby.dense .token { width: 30px; height: 30px; }
  .name { font-size: 13px; }
  .dense .name { font-size: 12px; }
}
@media (min-height: 681px) and (max-height: 820px) {
  .felt.four-rows { padding: 10px; }
  .four-rows .seat { min-height: 58px; gap: 2px; padding: 3px 2px; }
  .four-rows .token { width: 25px; height: 25px; }
}
@media (max-height: 680px) {
  .felt { padding: 9px; }
  .seat { min-height: 65px; padding-block: 3px; gap: 2px; }
  .dense .seat { min-height: 53px; padding: 2px; gap: 1px; }
  .dense .name { font-size: 11px; line-height: 13px; }
  .token { width: 29px; height: 29px; }
  .dense .token { width: 23px; height: 23px; }
  .felt.four-rows { padding: 7px; }
  .four-rows .seat-grid { gap: 3px; }
  .four-rows .seat { min-height: 49px; padding: 1px; }
  .four-rows .token { width: 21px; height: 21px; }
  .four-rows .number { font-size: 14px; }
  .four-rows .name { line-height: 12px; }
  .four-rows .status { min-height: 10px; line-height: 10px; }
}
</style>
