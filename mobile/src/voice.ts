import { ref } from 'vue';
import { announcementClips } from './voice-lines.js';
import type { RoomState } from './protocol';

declare const wx: {
  env: { USER_DATA_PATH: string };
  getFileSystemManager(): {
    readFileSync(path: string): ArrayBuffer;
    writeFileSync(path: string, data: ArrayBuffer): void;
  };
};

const preferenceKey = 'ww:wechat-voice';
const freshMs = 9000;
const timeoutMs = 12000;

interface Cue {
  clips: string[];
  gap: number;
}

export function useVoice() {
  const enabled = ref(false);
  const testing = ref(false);
  const message = ref('');
  let foreground = false;
  let current: UniApp.InnerAudioContext | null = null;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let pauseTimer: ReturnType<typeof setTimeout> | undefined;
  let roomCode = '';
  let gameId = '';
  let seen = 0;
  let narrator = false;
  const queue: Cue[] = [];
  const cached = new Map<string, string>();

  // #ifdef MP-WEIXIN
  try { enabled.value = uni.getStorageSync(preferenceKey) === true; } catch { /* In-memory preference. */ }
  // #endif

  function disposeClip() {
    clearTimeout(watchdog);
    const previous = current;
    current = null;
    previous?.destroy();
  }

  function stop() {
    queue.length = 0;
    clearTimeout(pauseTimer);
    pauseTimer = undefined;
    disposeClip();
    testing.value = false;
  }

  function fileFor(id: string) {
    // #ifdef MP-WEIXIN
    const existing = cached.get(id);
    if (existing) return existing;
    const fs = wx.getFileSystemManager();
    const path = wx.env.USER_DATA_PATH + '/ww-voice-' + id + '.m4a';
    const data = fs.readFileSync('/static/voice/' + id + '.m4a');
    fs.writeFileSync(path, data);
    cached.set(id, path);
    return path;
    // #endif
    // #ifndef MP-WEIXIN
    return '/static/voice/' + id + '.m4a';
    // #endif
  }

  function play(cue: Cue) {
    const id = cue.clips.shift();
    if (!id) return;
    let audio: UniApp.InnerAudioContext;
    try { audio = uni.createInnerAudioContext(); }
    catch {
      stop();
      message.value = '此设备暂时无法播放语音';
      return;
    }
    current = audio;
    const finish = (failed: boolean) => {
      if (current !== audio) return;
      disposeClip();
      if (failed) {
        stop();
        message.value = '语音播放失败，请重试试听';
        return;
      }
      if (cue.clips.length) {
        play(cue);
      } else if (testing.value) {
        testing.value = false;
        message.value = '试听结束。如未听到声音，请检查媒体音量';
        pump();
      } else {
        pauseTimer = setTimeout(() => { pauseTimer = undefined; pump(); }, cue.gap);
      }
    };
    try {
      audio.obeyMuteSwitch = false;
      audio.onEnded(() => finish(false));
      audio.onError(() => finish(true));
      audio.src = fileFor(id);
      watchdog = setTimeout(() => finish(true), timeoutMs);
      audio.play();
    } catch {
      finish(true);
    }
  }

  function pump() {
    if (!foreground || current || pauseTimer) return;
    const cue = queue.shift();
    if (cue) play(cue);
  }

  function test() {
    if (!foreground || testing.value) return;
    stop();
    testing.value = true;
    message.value = '正在试听…';
    play({ clips: ['test'], gap: 0 });
  }

  function setEnabled(value: boolean) {
    enabled.value = value;
    // #ifdef MP-WEIXIN
    try { uni.setStorageSync(preferenceKey, value); } catch { /* In-memory preference. */ }
    // #endif
    if (!value && !testing.value) stop();
    message.value = value ? '已开启，本机担任房主或法官时播报' : '已关闭自动播报';
  }

  function observe(room: RoomState | null, online: boolean) {
    const nextRoom = room?.roomCode || '';
    const nextGame = room?.gameId || '';
    const canRead = !!room?.gameStarted && !!(room.me?.isHost || room.me?.isJudge) && online;
    const sameRoom = nextRoom !== '' && nextRoom === roomCode;
    const newGame = nextGame !== gameId;
    if (!sameRoom || newGame || (!canRead && narrator)) {
      if (!testing.value) stop();
      else queue.length = 0;
    }
    roomCode = nextRoom;
    gameId = nextGame;
    narrator = canRead;
    if (!sameRoom || newGame) seen = 0;
    const now = Date.now();
    for (const entry of room?.news || []) {
      const id = entry.id;
      if (typeof id !== 'number' || id <= seen) continue;
      seen = id;
      if (!sameRoom || !canRead || !enabled.value || !foreground) continue;
      if (typeof entry.t === 'number' && now - entry.t > freshMs) continue;
      const clips = announcementClips(entry.text);
      if (!clips.length) continue;
      const gap = clips[0] === 'dark' ? 1700 : /Close$/.test(clips[0]) ? 950 : 350;
      queue.push({ clips, gap });
    }
    pump();
  }

  function show() { foreground = true; }
  function hide() {
    foreground = false;
    stop();
    message.value = '';
  }

  return { enabled, testing, message, test, setEnabled, observe, show, hide };
}
