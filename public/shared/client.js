// オーバーレイ・設定画面で共通に使う処理
(function (global) {
  'use strict';

  /**
   * サーバーへ接続し、切れたら自動で再接続する
   * @param {{role?: string, kind?: string, onMessage?: (msg:any)=>void, onOpen?: ()=>void, onClose?: ()=>void}} opts
   */
  function connect(opts) {
    let ws = null;
    let closedByUser = false;
    const api = {
      send(obj) {
        if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
      },
      get connected() {
        return !!ws && ws.readyState === 1;
      },
      close() {
        closedByUser = true;
        if (ws) ws.close();
      },
    };
    function open() {
      ws = new WebSocket(`ws://${location.host}/ws`);
      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'hello', role: opts.role || 'viewer', kind: opts.kind }));
        opts.onOpen && opts.onOpen();
      };
      ws.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        opts.onMessage && opts.onMessage(msg);
      };
      ws.onclose = () => {
        opts.onClose && opts.onClose();
        if (!closedByUser) setTimeout(open, 1500);
      };
    }
    open();
    return api;
  }

  /** 受信時刻と再生速度から現在の再生位置を推定する */
  function currentPosition(pb, now = Date.now()) {
    if (!pb || !pb.connected) return 0;
    let pos = pb.position || 0;
    if (pb.advancing) pos += ((now - pb.receivedAt) / 1000) * (pb.rate || 1);
    if (pb.duration && pos > pb.duration) pos = pb.duration;
    return pos;
  }

  function formatTime(sec, forceHours = false) {
    if (!Number.isFinite(sec)) return '--:--';
    const neg = sec < 0;
    let s = Math.floor(Math.abs(sec));
    const h = Math.floor(s / 3600);
    s -= h * 3600;
    const m = Math.floor(s / 60);
    s -= m * 60;
    const pad = (n) => String(n).padStart(2, '0');
    const body = h > 0 || forceHours ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
    return (neg ? '-' : '') + body;
  }

  /** 秒数 or "h:mm:ss" / "m:ss" 形式の文字列を秒数に */
  function parseTime(text) {
    const t = String(text || '').trim();
    if (!t) return 0;
    if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
    const parts = t.split(':').map(Number);
    if (parts.some((n) => !Number.isFinite(n))) return NaN;
    return parts.reduce((acc, n) => acc * 60 + n, 0);
  }

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return [0, 0, 0];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgba(hex, alpha) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  /** プレビュー用のデモデータ */
  function demoPlayback(now = Date.now()) {
    const duration = 754;
    const t0 = Math.floor(now / 1000) % duration;
    return {
      connected: true,
      demo: true,
      videoId: 'demo',
      title: 'デモ動画タイトル – Watch Party Overlay',
      author: 'Demo',
      status: 'playing',
      kind: 'video',
      position: t0,
      duration,
      rate: 1,
      advancing: true,
      receivedAt: Math.floor(now / 1000) * 1000,
    };
  }

  function demoColors(now = Date.now()) {
    const t = now / 1000;
    const c = (phase) => {
      const h = (t * 20 + phase) % 360;
      return hslToRgb(h / 360, 0.75, 0.5);
    };
    return {
      all: c(0), top: c(0), bottom: c(180), left: c(90), right: c(270), center: c(45),
      topLeft: c(30), topRight: c(300), bottomLeft: c(120), bottomRight: c(220), luma: 0.3,
    };
  }

  function hslToRgb(h, s, l) {
    let r, g, b;
    if (s === 0) r = g = b = l;
    else {
      const hue2rgb = (p, q, t) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
      };
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1 / 3);
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }

  const params = new URLSearchParams(location.search);

  global.WPO = {
    connect,
    currentPosition,
    formatTime,
    parseTime,
    hexToRgb,
    rgba,
    demoPlayback,
    demoColors,
    hslToRgb,
    rgbToHsl,
    params,
    isPreview: params.get('preview') === '1',
  };
})(window);
