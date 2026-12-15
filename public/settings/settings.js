(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const base = `${location.protocol}//${location.host}`;

  let config = null;
  let playback = null;
  let status = null;
  let lastColors = null;
  let lastColorsAt = 0;
  let pendingPatch = null;
  let sendTimer = null;

  // ------------------------------------------------------------ 設定項目の定義
  const FONT_CHOICES = [
    '"Noto Sans JP", "Yu Gothic UI", "Meiryo", sans-serif',
    '"Yu Gothic UI", sans-serif',
    '"Meiryo", sans-serif',
    '"BIZ UDPGothic", sans-serif',
    '"M PLUS Rounded 1c", sans-serif',
    '"Noto Serif JP", "Yu Mincho", serif',
    'Consolas, monospace',
  ];

  const SECTIONS = [
    { title: '接続状態', template: 'tpl-status' },
    { title: 'OBSに登録するURL', template: 'tpl-urls' },
    { title: '再生時間の補正', template: 'tpl-adjust' },
    {
      title: '表示項目',
      checks: [
        ['info.show.title', '動画タイトル'],
        ['info.show.state', '再生状態・LIVE表示'],
        ['info.show.current', '現在の再生時間'],
        ['info.show.duration', '総再生時間'],
        ['info.show.remaining', '残り時間'],
        ['info.show.progress', 'プログレスバー'],
      ],
    },
    {
      title: '文字',
      fields: [
        { path: 'info.fontFamily', label: 'フォント', type: 'text', list: FONT_CHOICES },
        { path: 'info.fontWeight', label: '太さ', type: 'select', options: [[400, '標準'], [500, '中'], [700, '太字'], [900, '極太']] },
        { path: 'info.titleSize', label: 'タイトルの文字サイズ', type: 'range', min: 10, max: 96, unit: 'px' },
        { path: 'info.timeSize', label: '時間の文字サイズ', type: 'range', min: 10, max: 140, unit: 'px' },
        { path: 'info.textColor', label: '文字色', type: 'color' },
        { path: 'info.subTextColor', label: '補助の文字色', type: 'color' },
        { path: 'info.outlineWidth', label: '縁取りの太さ', type: 'range', min: 0, max: 10, step: 0.5, unit: 'px' },
        { path: 'info.outlineColor', label: '縁取りの色', type: 'color' },
        { path: 'info.shadow', label: '影', type: 'checkbox' },
      ],
    },
    {
      title: 'レイアウト',
      fields: [
        { path: 'info.layout', label: '配置', type: 'select', options: [['stack', 'タイトル・時間・バーを縦に並べる'], ['compact', '時間とバーを1行にまとめる']] },
        { path: 'info.align', label: '寄せ', type: 'select', options: [['left', '左'], ['center', '中央'], ['right', '右']] },
        { path: 'info.width', label: '幅', type: 'range', min: 200, max: 1880, step: 10, unit: 'px' },
      ],
    },
    {
      title: 'プログレスバー',
      fields: [
        { path: 'info.bar.shape', label: '形', type: 'select', options: [['pill', '丸い端'], ['rounded', '角丸'], ['square', '四角']] },
        { path: 'info.bar.height', label: '太さ', type: 'range', min: 2, max: 48, unit: 'px' },
        { path: 'info.bar.color', label: '色', type: 'color' },
        { path: 'info.bar.gradient', label: 'グラデーション', type: 'checkbox' },
        { path: 'info.bar.color2', label: 'グラデーションの終わりの色', type: 'color', when: (c) => c.info.bar.gradient },
        { path: 'info.bar.bgColor', label: '背景の色', type: 'color' },
        { path: 'info.bar.bgOpacity', label: '背景の不透明度', type: 'range', min: 0, max: 1, step: 0.05 },
        { path: 'info.bar.knob', label: 'つまみを表示', type: 'checkbox' },
      ],
    },
    {
      title: '背景・透過',
      fields: [
        { path: 'info.panel.enabled', label: '背景パネルを表示', type: 'checkbox' },
        { path: 'info.panel.color', label: 'パネルの色', type: 'color', when: (c) => c.info.panel.enabled },
        { path: 'info.panel.opacity', label: 'パネルの不透明度', type: 'range', min: 0, max: 1, step: 0.05, when: (c) => c.info.panel.enabled },
        { path: 'info.panel.padding', label: 'パネルの余白', type: 'range', min: 0, max: 80, unit: 'px', when: (c) => c.info.panel.enabled },
        { path: 'info.panel.radius', label: 'パネルの角丸', type: 'range', min: 0, max: 60, unit: 'px', when: (c) => c.info.panel.enabled },
        { path: 'info.pageBackground', label: 'ページ背景', type: 'text', hint: '通常は transparent（透過）。クロマキー用なら #00ff00 など' },
        { path: 'info.hideWhenNoSource', label: 'YouTube未接続のときは隠す', type: 'checkbox' },
      ],
    },
    {
      title: 'アンビエントライト',
      fields: [
        { path: 'ambient.enabled', label: '有効', type: 'checkbox' },
        { path: 'ambient.mode', label: '演出', type: 'select', options: [['edges', '画面の上下左右から光らせる'], ['full', '画面全体を照らす'], ['frame', '指定した枠の周りを光らせる']] },
        { path: 'ambient.intensity', label: '強度（不透明度）', type: 'range', min: 0, max: 1, step: 0.05 },
        { path: 'ambient.brightness', label: '明るさ', type: 'range', min: 0.2, max: 3, step: 0.05, unit: '倍' },
        { path: 'ambient.saturation', label: '彩度', type: 'range', min: 0, max: 3, step: 0.05, unit: '倍' },
        { path: 'ambient.smoothing', label: '追従のなめらかさ', type: 'range', min: 0, max: 3000, step: 50, unit: 'ms', hint: '小さいほど素早く追従、大きいほどゆっくり変化' },
        { path: 'ambient.sampleFps', label: '色の取得頻度', type: 'range', min: 1, max: 30, unit: '回/秒' },
        { path: 'ambient.spread', label: '光の広がり', type: 'range', min: 5, max: 100, unit: '%', when: (c) => c.ambient.mode === 'edges' },
        { path: 'ambient.pausedDim', label: '一時停止中の明るさ', type: 'range', min: 0, max: 1, step: 0.05, unit: '倍' },
        { path: 'ambient.letterboxCrop', label: '黒帯を無視する', type: 'checkbox' },
        { path: 'ambient.source', label: '色の取得元', type: 'select', options: [['auto', '自動（拡張機能を優先）'], ['extension', 'ブラウザ拡張機能'], ['capture', '画面キャプチャ']] },
        { path: 'ambient.frame.x', label: '枠の位置 X', type: 'range', min: 0, max: 100, step: 0.5, unit: '%', when: (c) => c.ambient.mode === 'frame' },
        { path: 'ambient.frame.y', label: '枠の位置 Y', type: 'range', min: 0, max: 100, step: 0.5, unit: '%', when: (c) => c.ambient.mode === 'frame' },
        { path: 'ambient.frame.width', label: '枠の幅', type: 'range', min: 1, max: 100, step: 0.5, unit: '%', when: (c) => c.ambient.mode === 'frame' },
        { path: 'ambient.frame.height', label: '枠の高さ', type: 'range', min: 1, max: 100, step: 0.5, unit: '%', when: (c) => c.ambient.mode === 'frame' },
        { path: 'ambient.frame.radius', label: '枠の角丸', type: 'range', min: 0, max: 200, unit: 'px', when: (c) => c.ambient.mode === 'frame' },
        { path: 'ambient.frame.glow', label: '光の大きさ', type: 'range', min: 10, max: 400, unit: 'px', when: (c) => c.ambient.mode === 'frame' },
        { path: 'ambient.pageBackground', label: 'ページ背景', type: 'text' },
      ],
    },
    {
      title: '表示ラベル',
      fields: [
        ['playing', '再生中'], ['paused', '一時停止中'], ['buffering', '読み込み中'], ['ended', '終了'],
        ['live', 'ライブ'], ['premiere', 'プレミア公開'], ['upcoming', '開始前'], ['ad', '広告'], ['noSource', '未接続'],
      ].map(([k, label]) => ({ path: `info.labels.${k}`, label, type: 'text' })),
    },
    {
      title: 'カスタムCSS（上級者向け）',
      fields: [{ path: 'info.customCss', label: '再生情報に追加するCSS', type: 'textarea', hint: '例: .title { letter-spacing: .05em; }' }],
    },
    { title: '設定の管理', template: 'tpl-manage' },
  ];

  // ------------------------------------------------------------ ユーティリティ
  const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  function setPath(obj, path, value) {
    const keys = path.split('.');
    let o = obj;
    for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]] = o[keys[i]] || {};
    o[keys[keys.length - 1]] = value;
  }
  function mergeInto(target, patch) {
    for (const [k, v] of Object.entries(patch)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        target[k] = target[k] || {};
        mergeInto(target[k], v);
      } else target[k] = v;
    }
  }
  function el(tag, attrs = {}, children = []) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') e.textContent = v;
      else if (k === 'class') e.className = v;
      else e.setAttribute(k, v);
    }
    for (const c of [].concat(children)) if (c) e.append(c);
    return e;
  }
  function fmtVal(f, v) {
    const n = Number(v);
    const s = f.step && f.step < 1 ? n.toFixed(2) : String(Math.round(n));
    return s + (f.unit || '');
  }

  // ------------------------------------------------------------ 送信
  function setState(text, err = false) {
    const s = $('saveState');
    s.textContent = text;
    s.className = 'save-state' + (err ? ' err' : '');
  }

  function change(path, value) {
    setPath(config, path, value);
    pendingPatch = pendingPatch || {};
    setPath(pendingPatch, path, value);
    updateVisibility();
    clearTimeout(sendTimer);
    sendTimer = setTimeout(flush, 80);
    setState('保存中…');
  }

  async function flush() {
    if (!pendingPatch) return;
    const patch = pendingPatch;
    pendingPatch = null;
    try {
      const res = await fetch('/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
      if (!res.ok) throw new Error(res.status);
      setState('保存しました ✓');
    } catch (e) {
      setState('保存に失敗しました（サーバーは起動していますか？）', true);
    }
  }

  // ------------------------------------------------------------ フォーム生成
  const bindings = []; // {path, input, valEl, field, row}

  function buildField(f) {
    const id = 'f_' + f.path.replace(/\./g, '_');
    const row = el('div', { class: 'field' });
    row.append(el('label', { for: id, text: f.label }));
    const ctl = el('div', { class: 'ctl' });
    let input;
    let valEl = null;
    if (f.type === 'checkbox') {
      input = el('input', { type: 'checkbox', id });
      input.addEventListener('change', () => change(f.path, input.checked));
    } else if (f.type === 'range') {
      input = el('input', { type: 'range', id, min: f.min, max: f.max, step: f.step || 1 });
      valEl = el('span', { class: 'val' });
      input.addEventListener('input', () => {
        valEl.textContent = fmtVal(f, input.value);
        change(f.path, Number(input.value));
      });
    } else if (f.type === 'color') {
      input = el('input', { type: 'color', id });
      input.addEventListener('input', () => change(f.path, input.value));
    } else if (f.type === 'select') {
      input = el('select', { id });
      for (const [v, t] of f.options) input.append(el('option', { value: v, text: t }));
      input.addEventListener('change', () => {
        const isNum = typeof f.options[0][0] === 'number';
        change(f.path, isNum ? Number(input.value) : input.value);
      });
    } else if (f.type === 'textarea') {
      input = el('textarea', { id, spellcheck: 'false' });
      input.addEventListener('input', () => change(f.path, input.value));
    } else {
      input = el('input', { type: 'text', id });
      if (f.list) {
        const listId = id + '_list';
        input.setAttribute('list', listId);
        const dl = el('datalist', { id: listId });
        for (const o of f.list) dl.append(el('option', { value: o }));
        ctl.append(dl);
      }
      input.addEventListener('input', () => change(f.path, input.value));
    }
    ctl.prepend(input);
    if (valEl) ctl.append(valEl);
    row.append(ctl);
    const wrap = el('div');
    wrap.append(row);
    if (f.hint) wrap.append(el('div', { class: 'hint', text: f.hint }));
    bindings.push({ path: f.path, input, valEl, field: f, row: wrap });
    return wrap;
  }

  function buildForm() {
    const form = $('form');
    for (const sec of SECTIONS) {
      const card = el('section', { class: 'card' });
      card.append(el('h2', { text: sec.title }));
      if (sec.template) card.append($(sec.template).content.cloneNode(true));
      if (sec.checks) {
        const box = el('div', { class: 'checks' });
        for (const [path, label] of sec.checks) {
          const input = el('input', { type: 'checkbox' });
          input.addEventListener('change', () => change(path, input.checked));
          box.append(el('label', {}, [input, label]));
          bindings.push({ path, input, field: { type: 'checkbox' } });
        }
        card.append(box);
      }
      if (sec.fields) for (const f of sec.fields) card.append(buildField(f));
      form.append(card);
    }
  }

  function fillForm() {
    for (const b of bindings) {
      if (document.activeElement === b.input) continue;
      const v = getPath(config, b.path);
      if (b.field.type === 'checkbox') b.input.checked = !!v;
      else b.input.value = v;
      if (b.valEl) b.valEl.textContent = fmtVal(b.field, v);
    }
    updateVisibility();
  }

  function updateVisibility() {
    for (const b of bindings) {
      if (b.field.when && b.row) b.row.classList.toggle('sub-hidden', !b.field.when(config));
    }
  }

  // ------------------------------------------------------------ プレビュー
  function buildPreviews() {
    const box = $('preview');
    const frames = [...box.querySelectorAll('iframe')];
    const fit = () => frames.forEach((f) => (f.style.transform = `scale(${box.clientWidth / 1920})`));
    new ResizeObserver(fit).observe(box);
    fit();
    for (const cb of document.querySelectorAll('[data-toggle]')) {
      cb.onchange = () => {
        box.querySelector(`iframe[data-layer="${cb.dataset.toggle}"]`).style.display = cb.checked ? '' : 'none';
      };
    }
  }

  // ------------------------------------------------------------ URL・補正・管理
  function setupStatic() {
    $('urlInfo').value = `${base}/overlay/info`;
    $('urlAmbient').value = `${base}/overlay/ambient`;
    $('urlCapture').value = `${base}/capture`;
    for (const b of document.querySelectorAll('[data-copy]')) {
      b.onclick = async () => {
        const input = $(b.dataset.copy);
        try {
          await navigator.clipboard.writeText(input.value);
        } catch {
          input.select();
          document.execCommand('copy');
        }
        const t = b.textContent;
        b.textContent = 'コピーしました';
        setTimeout(() => (b.textContent = t), 1200);
      };
    }
    for (const b of document.querySelectorAll('[data-open]')) b.onclick = () => window.open($(b.dataset.open).value, '_blank');

    const curVideo = () => (playback && playback.connected ? playback.videoId : '');
    const currentOffset = () => (config.playback.offsetVideoId === curVideo() ? config.playback.offset : 0);
    $('adjZero').onclick = () => {
      if (!curVideo()) return alertNoVideo();
      // 補正前の位置を 0 にする
      const raw = WPO.currentPosition(playback) - currentOffset();
      setOffset(-raw);
    };
    $('adjMinus').onclick = () => curVideo() ? setOffset(currentOffset() - 1) : alertNoVideo();
    $('adjPlus').onclick = () => curVideo() ? setOffset(currentOffset() + 1) : alertNoVideo();
    $('adjReset').onclick = () => setOffset(0);
    function setOffset(v) {
      change('playback.offset', Math.round(v * 10) / 10);
      change('playback.offsetVideoId', curVideo());
    }
    $('adjDurSet').onclick = () => {
      if (!curVideo()) return alertNoVideo();
      const sec = WPO.parseTime($('adjDur').value);
      if (!(sec > 0)) {
        $('adjDur').focus();
        return;
      }
      change('playback.manualDuration', sec);
      change('playback.manualDurationVideoId', curVideo());
    };
    $('adjDurReset').onclick = () => {
      change('playback.manualDuration', 0);
      change('playback.manualDurationVideoId', '');
      $('adjDur').value = '';
    };
    function alertNoVideo() {
      setState('YouTubeが接続されていないため補正できません', true);
    }

    $('exportBtn').onclick = () => {
      const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
      const a = el('a', { href: URL.createObjectURL(blob), download: 'watch-party-overlay-config.json' });
      a.click();
    };
    $('importFile').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        await fetch('/api/config?replace=1', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
        setState('設定を読み込みました ✓');
      } catch {
        setState('設定ファイルを読み込めませんでした', true);
      }
      e.target.value = '';
    };
    const reset = async (section, label) => {
      if (!confirm(`${label}の設定を初期値に戻しますか？`)) return;
      await fetch(`/api/config/reset?section=${section}`, { method: 'POST' });
      setState('初期化しました');
    };
    $('resetInfo').onclick = () => reset('info', '再生情報');
    $('resetAmbient').onclick = () => reset('ambient', 'アンビエントライト');
  }

  // ------------------------------------------------------------ 状態表示
  const STATUS_LABEL = { playing: '再生中', paused: '一時停止', buffering: '読み込み中', ended: '終了', ad: '広告', upcoming: '開始前', idle: '待機' };
  const KIND_LABEL = { video: '動画', live: 'ライブ', premiere: 'プレミア公開' };
  const COLOR_LABEL = {
    ok: '取得中',
    blocked: '取得できません（ブラウザに拒否されました）→ 画面キャプチャを使ってください',
    nosignal: '映像待ち',
    disabled: '無効',
    none: '未取得',
  };

  function renderStatus(connected) {
    const sv = $('stServer');
    sv.className = 'dot ' + (connected ? 'ok' : 'ng');
    $('stServerText').textContent = connected ? '接続中' : '切断（サーバーを起動してください）';
    if (!status) return;
    const ext = status.sources.filter((s) => s.kind === 'extension');
    const cap = status.sources.filter((s) => s.kind === 'capture');
    $('stExt').className = 'dot ' + (ext.length ? 'ok' : 'ng');
    $('stExtText').textContent = ext.length
      ? `接続中（YouTubeタブ ${ext.length} 個）` + (cap.length ? ` / 画面キャプチャ ${cap.length}` : '')
      : cap.length ? `未接続 / 画面キャプチャ ${cap.length}` : '未接続（YouTubeのページを開き、拡張機能が有効か確認してください）';

    if (playback && playback.connected) {
      const durText = playback.duration ? WPO.formatTime(playback.duration) : '不明';
      $('stPlayback').textContent = `${playback.title || '(タイトルなし)'} ／ ${STATUS_LABEL[playback.status] || playback.status} ／ ${KIND_LABEL[playback.kind] || playback.kind} ／ 総時間 ${durText} ／ 速度 ${playback.rate}x`;
    } else {
      $('stPlayback').textContent = '再生中の動画はありません';
    }

    const used = status.sources.find((s) => s.usedForColors);
    const anyStatus = used ? used.colorStatus : (status.sources.find((s) => s.colorStatus && s.colorStatus !== 'none') || {}).colorStatus;
    $('stColors').textContent = (used ? `${used.kind === 'capture' ? '画面キャプチャ' : '拡張機能'}から` : '') + (COLOR_LABEL[anyStatus] || anyStatus || '未取得');
    if (!config.ambient.enabled) $('stColors').textContent = '無効（アンビエントライトがオフ）';
    if (lastColors && Date.now() - lastColorsAt < 2000) {
      const c = lastColors.all;
      $('stSwatch').style.background = `rgb(${c[0]},${c[1]},${c[2]})`;
    }
  }

  function renderAdjust() {
    if (!config) return;
    const pb = playback;
    const vid = pb && pb.connected ? pb.videoId : '';
    $('adjCur').textContent = vid ? WPO.formatTime(WPO.currentPosition(pb)) : '-';
    $('adjOffset').textContent = config.playback.offsetVideoId === vid && vid ? config.playback.offset : 0;
    if (pb && pb.debug && document.querySelector('details[open] #adjDebug')) {
      $('adjDebug').textContent = JSON.stringify({ ...pb.debug, kind: pb.kind, status: pb.status, position: pb.rawPosition, duration: pb.duration }, null, 2);
    }
  }

  // ------------------------------------------------------------ 起動
  let wsConnected = false;
  buildForm();
  setupStatic();
  buildPreviews();

  WPO.connect({
    role: 'viewer',
    onOpen() {
      wsConnected = true;
      setState('接続しました');
    },
    onClose() {
      wsConnected = false;
      setState('サーバーに接続できません', true);
      if (config) renderStatus(false);
    },
    onMessage(msg) {
      if (msg.type === 'config') {
        config = msg.data;
        if (pendingPatch) mergeInto(config, pendingPatch);
        fillForm();
      } else if (msg.type === 'playback') {
        playback = msg.data;
      } else if (msg.type === 'status') {
        status = msg.data;
        if (config) renderStatus(wsConnected);
      } else if (msg.type === 'colors') {
        lastColors = msg.data;
        lastColorsAt = Date.now();
      }
    },
  });
  setInterval(renderAdjust, 250);
})();
