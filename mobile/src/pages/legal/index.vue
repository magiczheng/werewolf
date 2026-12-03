<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';

const kind = ref<'privacy' | 'terms'>('privacy');
const title = computed(() => kind.value === 'privacy' ? '隐私政策' : '用户服务协议');
onLoad(options => {
  if (options?.kind === 'terms') kind.value = 'terms';
  uni.setNavigationBarTitle({ title: title.value });
});
</script>

<template>
  <view class="legal">
    <text class="title">{{ title }}</text>
    <template v-if="kind === 'privacy'">
      <view class="section">
        <text class="heading">游客体验</text>
        <text>无需登录即可查看角色和玩法、完成投票试玩、预览房间设置。游客试玩在本机运行，试玩选择不会提交到游戏服务器。</text>
      </view>
      <view class="section">
        <text class="heading">账号与游戏数据</text>
        <text>你主动同意协议并选择微信登录后，小程序会取得一次性登录凭证，游戏服务器用它向微信换取本小程序的 OpenID，用于创建或找回账号和恢复座位。微信快捷登录不读取手机号、微信头像或微信昵称。</text>
        <text>你主动使用邮箱注册、登录或绑定时，我们使用你填写的邮箱和密码验证身份。邮箱和登录所需的密码加盐哈希由游戏服务器保存。登录凭证保存在设备上，用于保持登录和重连。</text>
        <text>创建或加入房间时，服务器保存昵称、座位和对局操作，用于运行游戏、恢复进度和展示复盘。你填写的本局昵称和公开对局信息会显示给同房玩家。角色和夜间操作按玩法权限展示。</text>
      </view>
      <view class="section">
        <text class="heading">设备功能</text>
        <text>只有主动点击「扫一扫」或「粘贴房间号」时，才会读取扫码结果或剪贴板内容，用于提取邀请中的房间号。语音播报在设备上播放，无需麦克风权限。</text>
      </view>
      <view class="section">
        <text class="heading">修改和注销账号</text>
        <text>在房间首页的「账号设置」可修改默认昵称或注销账号。正在对局时，请在本局结束后再注销。确认后，游戏服务器删除账号、登录身份和会话，并清理可关联的房间成员信息。为保留其他玩家的游戏记录，相关对局记录会在可关联的范围内匿名处理。</text>
      </view>
    </template>
    <template v-else>
      <view class="section">
        <text class="heading">服务内容</text>
        <text>月夜俱乐部提供狼人杀聚会工具。游客可以查看玩法并试玩，经同意后可登录、创建房间或加入好友房间。服务用于组织发牌、主持、投票和结算。</text>
      </view>
      <view class="section">
        <text class="heading">账号与房间规则</text>
        <text>请妥善保管账号和邀请码。使用合法、尊重他人的昵称，不得冒用他人身份、辱骂其他玩家或利用本服务组织赌博等违法活动。房主可以按游戏规则管理房间。</text>
      </view>
      <view class="section">
        <text class="heading">退出与注销</text>
        <text>可在房间首页的「账号设置」退出登录或注销账号。注销会同时移除该游戏账号关联的邮箱和微信登录身份。个人信息的处理方式见《隐私政策》。</text>
      </view>
    </template>
    <view class="section">
      <text class="heading">问题反馈</text>
      <text>如对账号、隐私或游戏内容有疑问，可通过微信小程序右上角菜单的「反馈与投诉」提交。</text>
    </view>
  </view>
</template>

<style scoped>
.legal { min-height: 100vh; box-sizing: border-box; padding: 24px 20px calc(24px + env(safe-area-inset-bottom)); background: #101d18; color: #d1dbcf; }
.title { display: block; margin-bottom: 20px; color: #f1dfb7; font-size: 26px; font-weight: 700; }
.section { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; padding: 14px; border: 1px solid #ad92544d; border-radius: 12px; background: #192b23; font-size: 14px; line-height: 1.65; }
.heading { color: #f1dfb7; font-size: 16px; font-weight: 650; }
</style>
