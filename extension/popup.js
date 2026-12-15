const $ = (id) => document.getElementById(id);
const LABEL = { connected: '接続中', connecting: '接続しています…', disconnected: '未接続' };

function refresh() {
  chrome.runtime.sendMessage({ type: 'get-status' }, (s) => {
    if (!s) return;
    $('state').textContent = LABEL[s.wsState] || s.wsState;
    $('dot').className = 'dot ' + (s.wsState === 'connected' ? 'ok' : s.wsState === 'connecting' ? 'warn' : 'ng');
    $('tabs').textContent = s.tabs ? `${s.tabs} 個` : 'なし（YouTubeを開くと接続します）';
    $('err').textContent = s.wsState === 'connected' ? '' : s.lastError;
    if (document.activeElement !== $('port')) $('port').value = s.serverPort;
    $('settings').href = `http://127.0.0.1:${s.serverPort}/settings`;
  });
}

$('save').onclick = () => {
  const v = Number($('port').value);
  if (v > 0 && v < 65536) chrome.storage.local.set({ serverPort: v }, refresh);
};
$('reconnect').onclick = () => chrome.runtime.sendMessage({ type: 'reconnect' }, refresh);
$('settings').onclick = (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: $('settings').href });
};
refresh();
setInterval(refresh, 1000);
