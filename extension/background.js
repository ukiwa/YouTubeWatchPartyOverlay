// 拡張機能のバックグラウンド（Service Worker）。
// YouTubeタブから受け取った再生情報・色情報を、ローカルサーバーへ WebSocket で送る。
// ページ側から直接 localhost に接続しないのは、YouTubeのCSPやローカルネットワークアクセス制限を避けるため。

const DEFAULT_PORT = 18765;
let serverPort = DEFAULT_PORT;
let ws = null;
let wsState = 'disconnected';
let lastError = '';
let reconnectTimer = null;
let latestConfig = null;
const ports = new Map(); // tabId -> Port

chrome.storage.local.get({ serverPort: DEFAULT_PORT }).then((v) => {
  serverPort = Number(v.serverPort) || DEFAULT_PORT;
  if (ports.size) ensureSocket();
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.serverPort) {
    serverPort = Number(changes.serverPort.newValue) || DEFAULT_PORT;
    if (ws) ws.close();
  }
});

function ensureSocket() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  clearTimeout(reconnectTimer);
  wsState = 'connecting';
  try {
    ws = new WebSocket(`ws://127.0.0.1:${serverPort}/ws`);
  } catch (e) {
    lastError = String(e);
    scheduleReconnect();
    return;
  }
  ws.onopen = () => {
    wsState = 'connected';
    lastError = '';
    ws.send(JSON.stringify({ type: 'hello', role: 'source', kind: 'extension' }));
  };
  ws.onmessage = (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    if (msg.type === 'config') {
      latestConfig = msg.data;
      for (const p of ports.values()) safePost(p, { type: 'config', data: latestConfig });
    }
  };
  ws.onerror = () => {
    lastError = `ws://127.0.0.1:${serverPort} に接続できません（サーバーは起動していますか？）`;
  };
  ws.onclose = () => {
    wsState = 'disconnected';
    ws = null;
    scheduleReconnect();
  };
}

function scheduleReconnect() {
  clearTimeout(reconnectTimer);
  if (!ports.size) return; // YouTubeタブが無いときは接続しない
  reconnectTimer = setTimeout(ensureSocket, 2000);
}

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  else ensureSocket();
}

function safePost(port, msg) {
  try {
    port.postMessage(msg);
  } catch {}
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'wpo' || !port.sender || !port.sender.tab) return;
  const tabId = port.sender.tab.id;
  ports.set(tabId, port);
  ensureSocket();
  if (latestConfig) safePost(port, { type: 'config', data: latestConfig });

  port.onMessage.addListener((msg) => {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'playback') send({ type: 'playback', sourceId: tabId, data: msg.data });
    else if (msg.type === 'colors') send({ type: 'colors', sourceId: tabId, status: msg.status, data: msg.data, error: msg.error });
    else if (msg.type === 'source-gone') send({ type: 'source-gone', sourceId: tabId });
  });
  port.onDisconnect.addListener(() => {
    if (ports.get(tabId) === port) ports.delete(tabId);
    send({ type: 'source-gone', sourceId: tabId });
  });
});

// ポップアップからの状態問い合わせ
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === 'get-status') {
    sendResponse({ wsState, lastError, serverPort, tabs: ports.size });
  } else if (msg && msg.type === 'reconnect') {
    if (ws) ws.close();
    else ensureSocket();
    sendResponse({ ok: true });
  }
});
