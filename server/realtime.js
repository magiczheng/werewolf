import { WebSocket, WebSocketServer } from 'ws';

const PATH = '/realtime/v1';

export function initRealtime(server, connect) {
  const realtime = new WebSocketServer({ noServer: true, maxPayload: 32768 });
  const unresponsive = new Set();
  const upgrade = (request, socket, head) => {
    if (request.url !== PATH) return;
    realtime.handleUpgrade(request, socket, head, peer => {
      const handlers = new Map();
      const handshakeTimeout = setTimeout(() => peer.close(1008, 'Handshake required'), 5000);
      let client;
      let ready = false;
      const send = frame => {
        if (peer.readyState !== WebSocket.OPEN) return;
        if (peer.bufferedAmount > 2 * 1024 * 1024) peer.terminate();
        else peer.send(JSON.stringify(frame));
      };
      peer.on('error', () => peer.terminate());
      peer.on('pong', () => unresponsive.delete(peer));
      peer.on('close', () => {
        clearTimeout(handshakeTimeout);
        unresponsive.delete(peer);
        handlers.get('disconnect')?.();
      });
      peer.on('message', (bytes, binary) => {
        let frame;
        try { if (!binary) frame = JSON.parse(bytes.toString()); } catch { /* Invalid JSON */ }
        if (!frame || typeof frame !== 'object') { peer.close(1008, 'Invalid message'); return; }
        if (!client) {
          const { token = null } = frame;
          if (frame.type !== 'hello' || (token !== null && (typeof token !== 'string' || token.length > 128))) {
            peer.close(1008, 'Invalid handshake'); return;
          }
          client = {
            request,
            handshake: { headers: request.headers, address: request.socket.remoteAddress, auth: { token, protocol: 2 } },
            get connected() { return peer.readyState === WebSocket.OPEN; },
            disconnect() { peer.close(1000, 'Session revoked'); },
            on(event, fn) { handlers.set(event, fn); },
            emit(event, data) { send({ type: 'event', event, data }); },
          };
          void connect(client).then(authenticated => {
            clearTimeout(handshakeTimeout);
            ready = true;
            send({ type: 'ready', authenticated });
          }).catch(() => peer.close(1011, 'Session unavailable'));
          return;
        }
        if (!ready) { peer.close(1008, 'Handshake pending'); return; }
        const { id, event, payload } = frame;
        if (frame.type !== 'command' || !Number.isSafeInteger(id) || id < 1 ||
            typeof event !== 'string' || event === 'disconnect') {
          peer.close(1008, 'Invalid command'); return;
        }
        const respond = result => send({ type: 'ack', id, result });
        const handler = handlers.get(event);
        if (handler) handler(payload, respond);
        else respond({ error: '未知操作' });
      });
    });
  };
  server.on('upgrade', upgrade);
  const heartbeat = setInterval(() => {
    for (const peer of realtime.clients) {
      if (unresponsive.has(peer)) peer.terminate();
      else if (peer.readyState === WebSocket.OPEN) { unresponsive.add(peer); peer.ping(); }
    }
  }, 20000).unref();
  function close() {
    clearInterval(heartbeat);
    server.off('close', close);
    server.off('upgrade', upgrade);
    for (const peer of realtime.clients) peer.terminate();
    return new Promise(resolve => realtime.close(() => resolve()));
  }
  server.once('close', close);
  return close;
}
