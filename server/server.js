'use strict';

// YouTube Watch Party Overlay ローカルサーバー
// - ブラウザ拡張機能（またはキャプチャページ）から再生情報と色情報を受け取り、OBSのブラウザソースへ中継する
// - 映像フレームそのものは受け取らない・保存しない（数値の色情報のみ）
// - 127.0.0.1 にのみバインドする

const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { WebSocketServer } = require('ws');
const DEFAULTS = require('./defaults');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const EXTENSION_DIR = path.join(ROOT, 'extension');
const DATA_DIR = process.env.WPO_DATA_DIR || path.join(ROOT, 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const HOST = '127.0.0.1';
const PORT = Number(process.env.WPO_PORT || process.env.PORT || 18765);
const OPEN_BROWSER = process.argv.includes('--open');

// ---------------------------------------------------------------- 設定

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// 既定値の形に合わせてマージする（未知のキーや型違いは捨てる）
function mergeWithSchema(schema, value) {
  if (!isPlainObject(schema)) {
    if (value === undefined) return schema;
    if (typeof schema === 'number') {
      const n = Number(value);
      return Number.isFinite(n) ? n : schema;
    }
    if (typeof schema === 'boolean') return typeof value === 'boolean' ? value : schema;
    if (typeof schema === 'string') return typeof value === 'string' ? value : schema;
    return schema;
  }
  const out = {};
  const src = isPlainObject(value) ? value : {};
  for (const key of Object.keys(schema)) out[key] = mergeWithSchema(schema[key], src[key]);
  return out;
}

function deepMerge(base, patch) {
  if (!isPlainObject(patch)) return patch === undefined ? base : patch;
  const out = isPlainObject(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(patch)) out[k] = deepMerge(out[k], v);
  return out;
}

function loadConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    return mergeWithSchema(DEFAULTS, raw);
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('[config] 読み込みに失敗したため既定値を使います:', e.message);
    return mergeWithSchema(DEFAULTS, {});
  }
}

let config = loadConfig();
let saveTimer = null;

function saveConfigSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = CONFIG_PATH + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(config, null, 2));
      fs.renameSync(tmp, CONFIG_PATH);
    } catch (e) {
      console.error('[config] 保存に失敗しました:', e.message);
    }
  }, 200);
}

function updateConfig(patch, replace = false) {
  config = mergeWithSchema(DEFAULTS, replace ? patch : deepMerge(config, patch));
  saveConfigSoon();
  broadcast(viewers(), { type: 'config', data: config });
  broadcast(sourceSockets(), { type: 'config', data: config });
  broadcastPlayback();
}

// ---------------------------------------------------------------- 再生情報

/** @type {Map<string, {id:string, kind:string, ws:any, playback:any, playbackAt:number, colors:any, colorsAt:number, colorStatus:string, label:string}>} */
const sources = new Map();
/** @type {Set<any>} */
const viewerSet = new Set();

function viewers() {
  return viewerSet;
}
function sourceSockets() {
  const s = new Set();
  for (const src of sources.values()) if (src.ws) s.add(src.ws);
  return s;
}

const STALE_MS = 5000;

// 再生情報の送信元を選ぶ：再生中で最近更新されたものを優先
function pickPlaybackSource() {
  const now = Date.now();
  let best = null;
  for (const s of sources.values()) {
    if (!s.playback || now - s.playbackAt > STALE_MS) continue;
    const p = s.playback;
    const score = (p.status === 'playing' || p.status === 'ad' ? 2 : 0) + (p.focused ? 1 : 0);
    if (!best || score > best.score || (score === best.score && s.playbackAt > best.src.playbackAt)) {
      best = { src: s, score };
    }
  }
  return best ? best.src : null;
}

function resolvePlayback() {
  const src = pickPlaybackSource();
  if (!src) return { connected: false, status: 'idle', receivedAt: Date.now() };
  const p = src.playback;
  const pb = config.playback;
  let position = Number.isFinite(p.position) ? p.position : 0;
  let duration = Number.isFinite(p.duration) && p.duration > 0 ? p.duration : null;
  if (pb.offset && pb.offsetVideoId && pb.offsetVideoId === p.videoId) position += pb.offset;
  if (pb.manualDuration > 0 && pb.manualDurationVideoId === p.videoId) duration = pb.manualDuration;
  return {
    connected: true,
    sourceId: src.id,
    videoId: p.videoId || '',
    title: p.title || '',
    author: p.author || '',
    status: p.status || 'idle',
    kind: p.kind || 'video',
    position,
    duration,
    rate: Number.isFinite(p.rate) && p.rate > 0 ? p.rate : 1,
    advancing: p.status === 'playing',
    scheduledStart: p.scheduledStart || null,
    receivedAt: src.playbackAt,
    offsetApplied: !!(pb.offset && pb.offsetVideoId === p.videoId),
    rawPosition: p.position,
    debug: p.debug || null,
  };
}

let lastPlaybackJson = '';
function broadcastPlayback(force = false) {
  const data = resolvePlayback();
  const json = JSON.stringify({ type: 'playback', data });
  if (!force && json === lastPlaybackJson) return;
  lastPlaybackJson = json;
  for (const ws of viewerSet) sendRaw(ws, json);
}

// 色情報の送信元を選ぶ
function pickColors() {
  const now = Date.now();
  const mode = config.ambient.source;
  const fresh = (s) => s.colors && now - s.colorsAt < 1500 && s.colorStatus === 'ok';
  const list = [...sources.values()].filter(fresh);
  const ext = list.filter((s) => s.kind === 'extension');
  const cap = list.filter((s) => s.kind === 'capture');
  const newest = (arr) => arr.sort((a, b) => b.colorsAt - a.colorsAt)[0] || null;
  if (mode === 'extension') return newest(ext);
  if (mode === 'capture') return newest(cap);
  const pbSrc = pickPlaybackSource();
  if (pbSrc && fresh(pbSrc)) return pbSrc;
  return newest(ext) || newest(cap);
}

function statusSnapshot() {
  const now = Date.now();
  const colorSrc = pickColors();
  return {
    serverTime: now,
    port: PORT,
    sources: [...sources.values()].map((s) => ({
      id: s.id,
      kind: s.kind,
      label: s.label,
      videoId: s.playback && s.playback.videoId,
      title: s.playback && s.playback.title,
      status: s.playback && s.playback.status,
      playbackAge: s.playbackAt ? now - s.playbackAt : null,
      colorStatus: s.colorStatus,
      colorsAge: s.colorsAt ? now - s.colorsAt : null,
      usedForPlayback: pickPlaybackSource() === s,
      usedForColors: colorSrc === s,
    })),
    viewers: viewerSet.size,
  };
}

// ---------------------------------------------------------------- HTTP

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const ROUTES = {
  '/': '/settings/index.html',
  '/settings': '/settings/index.html',
  '/settings/': '/settings/index.html',
  '/overlay/info': '/overlay/info.html',
  '/overlay/ambient': '/overlay/ambient.html',
  '/capture': '/capture/index.html',
  '/capture/': '/capture/index.html',
};

function allowedHost(req) {
  const host = String(req.headers.host || '').toLowerCase();
  return host === `127.0.0.1:${PORT}` || host === `localhost:${PORT}`;
}

// ブラウザから来たリクエストは自分自身か拡張機能のオリジンだけ許可する
function allowedOrigin(origin) {
  if (!origin) return true; // OBS・curl など
  if (origin === `http://127.0.0.1:${PORT}` || origin === `http://localhost:${PORT}`) return true;
  if (/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return true;
  if (/^moz-extension:\/\//.test(origin)) return true;
  return false;
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  if (!allowedHost(req) || !allowedOrigin(req.headers.origin)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;

  try {
    if (p === '/api/config') {
      if (req.method === 'GET') return sendJson(res, 200, config);
      if (req.method === 'PUT' || req.method === 'POST') {
        const body = JSON.parse(await readBody(req) || '{}');
        updateConfig(body, url.searchParams.get('replace') === '1');
        return sendJson(res, 200, config);
      }
    }
    if (p === '/api/config/defaults' && req.method === 'GET') return sendJson(res, 200, DEFAULTS);
    if (p === '/api/config/reset' && req.method === 'POST') {
      const section = url.searchParams.get('section');
      if (section && DEFAULTS[section]) updateConfig({ [section]: DEFAULTS[section] });
      else updateConfig(DEFAULTS, true);
      return sendJson(res, 200, config);
    }
    if (p === '/api/status' && req.method === 'GET') return sendJson(res, 200, statusSnapshot());
    if (p === '/api/playback' && req.method === 'GET') return sendJson(res, 200, resolvePlayback());

    // 拡張機能のサンプラーをキャプチャページと共有する
    if (p === '/shared/sampler.js') return serveFile(res, path.join(EXTENSION_DIR, 'sampler.js'));

    const mapped = ROUTES[p] || p;
    const filePath = path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(mapped)));
    if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
      res.writeHead(403);
      res.end();
      return;
    }
    return serveFile(res, filePath);
  } catch (e) {
    return sendJson(res, 400, { error: String(e.message || e) });
  }
});

// ---------------------------------------------------------------- WebSocket

const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname !== '/ws' || !allowedHost(req) || !allowedOrigin(req.headers.origin)) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

function sendRaw(ws, json) {
  if (ws.readyState === 1) ws.send(json);
}
function send(ws, obj) {
  sendRaw(ws, JSON.stringify(obj));
}
function broadcast(set, obj) {
  const json = JSON.stringify(obj);
  for (const ws of set) sendRaw(ws, json);
}

let nextAnon = 1;

wss.on('connection', (ws) => {
  ws.role = null;
  ws.sourceIds = new Set();
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));

  ws.on('message', (buf) => {
    let msg;
    try {
      msg = JSON.parse(buf.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'hello': {
        ws.role = msg.role === 'source' ? 'source' : 'viewer';
        ws.kind = msg.kind === 'capture' ? 'capture' : 'extension';
        if (ws.role === 'viewer') {
          viewerSet.add(ws);
          send(ws, { type: 'config', data: config });
          send(ws, { type: 'playback', data: resolvePlayback() });
          const c = pickColors();
          if (c) send(ws, { type: 'colors', data: c.colors });
        } else {
          send(ws, { type: 'config', data: config });
        }
        break;
      }
      case 'playback': {
        if (ws.role !== 'source' || !isPlainObject(msg.data)) return;
        const src = getSource(ws, msg.sourceId);
        src.playback = msg.data;
        src.playbackAt = Date.now();
        // 送信側で測った時刻からの経過分を補正
        if (Number.isFinite(msg.data.age) && msg.data.age > 0 && msg.data.age < 2000) src.playbackAt -= msg.data.age;
        if (msg.data.label) src.label = String(msg.data.label).slice(0, 100);
        broadcastPlayback();
        break;
      }
      case 'colors': {
        if (ws.role !== 'source') return;
        const src = getSource(ws, msg.sourceId);
        src.colorStatus = typeof msg.status === 'string' ? msg.status : 'ok';
        if (isPlainObject(msg.data)) {
          src.colors = sanitizeColors(msg.data);
          src.colorsAt = Date.now();
        }
        if (src.colorStatus === 'ok' && src.colors && pickColors() === src) {
          broadcast(viewerSet, { type: 'colors', data: src.colors });
        }
        break;
      }
      case 'source-gone': {
        if (ws.role !== 'source') return;
        const id = `${ws.kind}:${msg.sourceId}`;
        sources.delete(id);
        ws.sourceIds.delete(id);
        broadcastPlayback();
        break;
      }
      case 'set-config': {
        if (ws.role !== 'viewer' || !isPlainObject(msg.data)) return;
        updateConfig(msg.data);
        break;
      }
      default:
        break;
    }
  });

  ws.on('close', () => {
    viewerSet.delete(ws);
    for (const id of ws.sourceIds) sources.delete(id);
    broadcastPlayback();
  });
});

function getSource(ws, sourceId) {
  const id = `${ws.kind}:${sourceId != null ? String(sourceId).slice(0, 64) : 'anon' + nextAnon++}`;
  let src = sources.get(id);
  if (!src) {
    src = { id, kind: ws.kind, ws, playback: null, playbackAt: 0, colors: null, colorsAt: 0, colorStatus: 'none', label: '' };
    sources.set(id, src);
    ws.sourceIds.add(id);
  }
  src.ws = ws;
  return src;
}

const COLOR_KEYS = ['all', 'top', 'bottom', 'left', 'right', 'center', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
function sanitizeColors(data) {
  const out = {};
  for (const k of COLOR_KEYS) {
    const c = data[k];
    if (Array.isArray(c) && c.length >= 3) out[k] = c.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0))));
  }
  if (Number.isFinite(data.luma)) out.luma = Math.max(0, Math.min(1, data.luma));
  return out;
}

// 定期処理：古い送信元の掃除・状態通知・接続確認
setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sources) {
    if (now - Math.max(s.playbackAt, s.colorsAt) > 30000) sources.delete(id);
  }
  broadcastPlayback();
  broadcast(viewerSet, { type: 'status', data: statusSnapshot() });
}, 1000);

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 15000);

// ---------------------------------------------------------------- 起動

function openBrowser(url) {
  const cmd =
    process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`ポート ${PORT} は使用中です。すでに起動している可能性があります。`);
    if (OPEN_BROWSER) openBrowser(`http://${HOST}:${PORT}/settings`);
    setTimeout(() => process.exit(0), 500);
    return;
  }
  console.error(e);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const base = `http://${HOST}:${PORT}`;
  console.log('YouTube Watch Party Overlay を起動しました');
  console.log(`  設定画面          : ${base}/settings`);
  console.log(`  再生情報オーバーレイ: ${base}/overlay/info`);
  console.log(`  アンビエントライト : ${base}/overlay/ambient`);
  console.log('  終了するには このウィンドウを閉じるか Ctrl+C を押してください');
  if (OPEN_BROWSER) openBrowser(`${base}/settings`);
});

module.exports = { mergeWithSchema, deepMerge };
