// YouTubeページ内（拡張機能の隔離環境）で動くスクリプト。
// - page-probe.js が送ってくる再生情報を background.js に中継する
// - 再生中の映像から照明用の色（数値）だけを計算して background.js に送る
(() => {
  if (window.__wpoContent) return;
  window.__wpoContent = true;

  let port = null;
  let config = null; // サーバーから受け取った設定
  let alive = true;

  function connect() {
    if (!alive) return;
    try {
      port = chrome.runtime.connect({ name: 'wpo' });
    } catch {
      // 拡張機能が再読み込みされた場合など
      alive = false;
      return;
    }
    port.onMessage.addListener((msg) => {
      if (msg && msg.type === 'config') config = msg.data;
    });
    port.onDisconnect.addListener(() => {
      port = null;
      setTimeout(connect, 1000);
    });
  }

  function post(msg) {
    if (!port) return;
    try {
      port.postMessage(msg);
    } catch {
      port = null;
    }
  }

  // ------------------------------------------------ 再生情報
  document.addEventListener('wpo:playback', (ev) => {
    let data = null;
    try {
      data = JSON.parse(ev.detail);
    } catch {
      return;
    }
    if (data) post({ type: 'playback', data });
    else post({ type: 'source-gone' });
  });

  // ------------------------------------------------ 色情報
  const sampler = WPOSampler.createSampler();
  let lastStatusSent = 0;

  function findVideo() {
    const p = document.getElementById('movie_player');
    return (p && (p.querySelector('video.html5-main-video') || p.querySelector('video'))) || null;
  }

  function loop() {
    const amb = config && config.ambient;
    const enabled = !amb || amb.enabled;
    const fps = Math.max(1, Math.min(30, (amb && amb.sampleFps) || 15));
    let delay = 1000 / fps;

    if (!enabled) {
      if (Date.now() - lastStatusSent > 2000) {
        post({ type: 'colors', status: 'disabled' });
        lastStatusSent = Date.now();
      }
      delay = 1000;
    } else {
      const video = findVideo();
      if (!video) {
        delay = 1000;
      } else {
        // 一時停止中は映像が変わらないので取得頻度を落とす（シーク時は即反映）
        if (video.paused && !video.seeking) delay = Math.max(delay, 500);
        const r = sampler.sample(video, { letterboxCrop: !amb || amb.letterboxCrop });
        if (r.status === 'ok') post({ type: 'colors', status: 'ok', data: r.colors });
        else if (Date.now() - lastStatusSent > 2000) {
          post({ type: 'colors', status: r.status, error: r.error });
          lastStatusSent = Date.now();
        }
      }
    }
    if (alive) setTimeout(loop, delay);
  }

  connect();
  loop();
})();
