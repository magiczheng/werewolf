import type { RoomState } from './protocol';

type Result = { error?: string } & Record<string, unknown>;
type Frame =
  | { type: 'ready'; authenticated: boolean }
  | { type: 'ack'; id: number; result: Result }
  | { type: 'event'; event: 'state'; data: RoomState }
  | { type: 'event'; event: 'sessionExpired' };

export class CommandError extends Error {}

function connectionMessage(error: { errMsg?: string } | undefined, fallback: string) {
  return /not in (?:the )?domain list|合法域名|域名校验/i.test(error?.errMsg || '')
    ? '微信未放行游戏服务器，请检查 socket 合法域名'
    : fallback;
}

export function openGameSocket(
  url: string,
  token: string | null,
  onState: (state: RoomState) => void,
  onExpired: () => void,
  onLost: (message: string) => void,
) {
  let stopped = false;
  let taskCreated = false;
  let nextId = 0;
  const pending = new Map<number, { timer: ReturnType<typeof setTimeout>; done: (result: Result) => void; reject: (error: Error) => void }>();
  let readyResolve!: (authenticated: boolean) => void;
  let readyReject!: (error: Error) => void;
  const ready = new Promise<boolean>((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  // Callbacks return a SocketTask on uni-app targets that support promise wrapping.
  const task = uni.connectSocket({
    url,
    success: () => {
      taskCreated = true;
      if (stopped) void Promise.resolve().then(closeTask);
    },
    fail: error => {
      taskCreated = false;
      void Promise.resolve().then(() => fail(connectionMessage(error, '无法连接游戏服务器')));
    },
  });
  const readyTimer = setTimeout(() => fail('连接游戏服务器超时'), 8000);

  function closeTask() {
    if (!taskCreated) return;
    taskCreated = false;
    // Some runtimes remove the native task before delivering onError/onClose.
    task.close({ fail: () => {} });
  }

  function close(message = '连接中断，正在同步对局') {
    if (stopped) return;
    stopped = true;
    clearTimeout(readyTimer);
    readyReject(new Error(message));
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.reject(new Error(message));
    }
    pending.clear();
    closeTask();
  }
  function fail(message: string) {
    if (stopped) return;
    close(message);
    onLost(message);
  }
  function send(frame: object, onFailure: () => void) {
    task.send({ data: JSON.stringify(frame), fail: onFailure });
  }

  task.onOpen(() => {
    taskCreated = true;
    if (stopped) closeTask();
    else send({ type: 'hello', token }, () => fail('登录握手失败'));
  });
  task.onError(error => fail(connectionMessage(error, '游戏连接已中断')));
  task.onClose(() => {
    taskCreated = false;
    fail('游戏连接已关闭');
  });
  task.onMessage(({ data }) => {
    if (stopped || typeof data !== 'string') return;
    let frame: Frame;
    try { frame = JSON.parse(data); } catch { return; }
    if (frame.type === 'ready') {
      clearTimeout(readyTimer);
      readyResolve(frame.authenticated);
    } else if (frame.type === 'ack') {
      pending.get(frame.id)?.done(frame.result);
    } else if (frame.type === 'event') {
      if (frame.event === 'state') onState(frame.data);
      if (frame.event === 'sessionExpired') onExpired();
    }
  });

  function command<T extends object = { ok: boolean }>(event: string, payload: object = {}): Promise<T> {
    if (stopped) return Promise.reject(new Error('网络未连接'));
    const id = ++nextId;
    return new Promise<T>((resolve, reject) => {
      function settle(result?: Result) {
        const item = pending.get(id);
        if (!item) return;
        clearTimeout(item.timer);
        pending.delete(id);
        if (result?.error) reject(new CommandError(result.error));
        else if (result) resolve(result as T);
        else reject(new Error('操作回执未收到'));
      }
      const timer = setTimeout(() => settle(), 8000);
      pending.set(id, { timer, done: settle, reject });
      send({ type: 'command', id, event, payload }, () => settle());
    });
  }

  return { ready, command, close };
}
