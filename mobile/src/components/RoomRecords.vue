<script setup lang="ts">
import { computed } from 'vue';
import { groupBallots } from '../../../public/js/voteGroups.js';
import type { RoomState } from '../protocol';

const props = defineProps<{ room: RoomState }>();
const rounds = computed(() => [...props.room.voteHistory].reverse().map(round => ({
  ...round,
  groups: groupBallots(round, props.room.players).map(group => ({
    ...group,
    names: group.voters.map(voter => group.seat && voter.weight !== 1 ? voter.name + '（' + voter.weight + '票）' : voter.name).join('、'),
  })),
})));
</script>

<template>
  <view class="record-stack">
    <view v-if="!rounds.length" class="empty-record">{{ room.gameOver ? '本局没有已结算的投票。' : '每轮投票结束后会在这里显示票型。' }}</view>
    <view v-for="round in rounds" :key="round.day + '-' + round.kind + '-' + round.t" class="round">
      <text class="round-title">第 {{ round.day }} 天 · {{ round.kind }}</text>
      <text v-if="!round.groups.length" class="empty-record">本轮无有效票</text>
      <view v-for="group in round.groups" :key="group.seat" class="group">
        <text class="voters">{{ group.names }}</text>
        <text class="arrow">→</text>
        <text class="target">{{ group.name }}</text>
        <text class="total">{{ group.seat ? group.total + ' 票' : group.voters.length + ' 人' }}</text>
      </view>
    </view>
    <view v-if="room.gameOver && room.replay?.length" class="round">
      <text class="round-title">本局时间线</text>
      <text v-for="(item, index) in room.replay" :key="item.seq || index" class="timeline">{{ item.day ? '第 ' + item.day + ' 天' : '开局' }} · {{ item.text }}</text>
    </view>
  </view>
</template>

<style scoped>
.record-stack { display: flex; flex-direction: column; gap: 10px; padding-bottom: 7px; }
.round { padding: var(--ww-space-3); border: 1px solid var(--ww-divider); border-radius: var(--ww-radius); background: var(--ww-field); }
.round-title { display: block; font-size: 13px; font-weight: 700; color: var(--ww-ink); margin-bottom: 5px; }
.group { display: grid; grid-template-columns: minmax(0, 1fr) 14px minmax(44px, .48fr) auto; gap: 6px; align-items: center; padding: 9px 0; border-top: 1px solid var(--ww-divider); font-size: 13px; line-height: 1.5; }
.total { white-space: nowrap; font-size: 12px; }
.arrow { text-align: center; }
.voters, .target { overflow-wrap: anywhere; word-break: break-word; }
.arrow, .total { color: var(--ww-accent); }
.target { font-weight: 700; }
.empty-record, .timeline { display: block; font-size: 13px; color: var(--ww-muted); line-height: 1.55; padding: 6px 0; }
.timeline + .timeline { border-top: 1px solid var(--ww-divider); }
</style>
