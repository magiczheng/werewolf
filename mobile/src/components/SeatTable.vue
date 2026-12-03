<script setup lang="ts">
import type { Player } from '../protocol';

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
          <image v-if="finished && seat.player.role" class="result-art" :src="'/static/roles/' + seat.player.role + '.jpg'" mode="aspectFill" />
          <text class="number">{{ seat.player.seat }}</text>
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
.felt { box-sizing: border-box; position: relative; padding: 11px; border: 3px double #9d8050; border-radius: 31px; background: #15332a; background-image: repeating-linear-gradient(131deg, #ffffff06 0 1px, transparent 1px 4px), radial-gradient(ellipse at 50% 30%, #2a5140, #11251e 88%); box-shadow: inset 0 0 0 3px #13221a, inset 0 8px 24px #071810b3, 0 12px 25px #0003; }
.felt.night { border-color: #716a4b; background-color: #152728; background-image: repeating-linear-gradient(131deg, #ffffff05 0 1px, transparent 1px 4px), radial-gradient(ellipse at 50% 30%, #29453f, #122323 88%); }
.felt::before { content: ''; position: absolute; inset: 5px; border: 1px dashed #c9ac6d47; border-radius: 23px; pointer-events: none; }
.seat-grid { position: relative; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: stretch; gap: 4px; }
.dense .seat-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.seat { display: flex; flex-direction: column; align-items: center; justify-content: center; box-sizing: border-box; min-width: 0; width: 100%; min-height: 74px; line-height: 1.2; margin: 0; padding: 5px 2px 4px; border: 1px solid transparent; border-radius: 12px; background: transparent; color: #f5e8c8; gap: 3px; }
.seat.tappable { border-color: #dbbc7538; background: #10221d55; }
.seat.own { border-color: #dfbf7d75; background: #ba985421; }
.seat.selected, .seat.speaking { border-color: #e2bf74; background: #38462c; }
.speaking .token { box-shadow: 0 0 0 2px #e2bf7452; }
.done .marker { color: #caefd5; border-color: #73aa88; }
.empty .marker { color: #f2d791; }
.seat.out { opacity: .65; }
.token { position: relative; width: 34px; height: 34px; flex: none; display: flex; align-items: center; justify-content: center; border-radius: 50%; color: #f0dfb5; border: 1px solid #d7b76e80; background: radial-gradient(circle at 50% 10%, #405141, #1c3128 85%); }
.placing .token { box-shadow: 0 0 0 2px #d5b779; }
.own .token { color: #271e10; border-color: #f4d797; background: radial-gradient(circle at 50% 25%, #efd99f, #bd9551 85%); outline: 1px solid #d5b779; outline-offset: 2px; }
.empty .token { border-style: dashed; }
.pending .token { border-color: #dbbd7f; }
.done .token { border-color: #86bf9b; }
.number { position: relative; z-index: 1; font-family: Georgia, serif; font-size: 19px; font-weight: 700; line-height: 1; }
.marker { position: absolute; z-index: 2; right: -7px; top: -3px; min-width: 14px; height: 14px; padding: 0 1px; text-align: center; line-height: 14px; border: 1px solid #b49256; border-radius: 9px; background: #273c2b; color: #f2db9e; font-size: 9px; }
.result-art { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 50%; }
.result-art + .number { color: #fff4d6; text-shadow: 0 1px 3px #000, 0 1px 4px #000; }
.name, .status { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.name { color: #f5e8c8; font-size: 12px; font-weight: 600; }
.status { min-height: 12px; color: #c2cfbb; font-size: 10px; line-height: 12px; }
.empty .name, .pending .status { color: #dfc796; }
.done .status { color: #a5d9b9; }
.speaking .status { color: #f8dc99; }
.dense .seat { min-height: 66px; }
.dense .token { width: 28px; height: 28px; }
.dense .number { font-size: 16px; }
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
