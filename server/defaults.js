'use strict';

// 設定の既定値。data/config.json にはこの既定値との差分ではなく全体を保存する。
// 新しい項目を足した場合は、読み込み時に既定値とマージされるので既存の設定は壊れない。
module.exports = {
  info: {
    show: {
      title: true,
      state: true,
      current: true,
      duration: true,
      remaining: true,
      progress: true,
    },
    // stack: タイトル → 時間 → バー / compact: 1行にまとめる
    layout: 'stack',
    align: 'left',
    width: 960,
    fontFamily: '"Noto Sans JP", "Yu Gothic UI", "Meiryo", sans-serif',
    fontWeight: 700,
    titleSize: 30,
    timeSize: 40,
    textColor: '#ffffff',
    subTextColor: '#d0d0d0',
    outlineWidth: 3,
    outlineColor: '#000000',
    shadow: true,
    bar: {
      height: 12,
      // square / rounded / pill
      shape: 'pill',
      color: '#ff3b5c',
      color2: '#ffb03b',
      gradient: true,
      bgColor: '#ffffff',
      bgOpacity: 0.25,
      knob: true,
    },
    panel: {
      enabled: false,
      color: '#000000',
      opacity: 0.5,
      padding: 20,
      radius: 16,
    },
    // OBSでは通常 transparent のまま。クロマキー用などに色を付けることもできる。
    pageBackground: 'transparent',
    hideWhenNoSource: false,
    labels: {
      playing: '再生中',
      paused: '一時停止中',
      buffering: '読み込み中',
      ended: '終了',
      live: 'LIVE',
      premiere: 'プレミア公開',
      upcoming: 'まもなく開始',
      ad: '広告',
      noSource: 'YouTube未接続',
    },
    customCss: '',
  },
  ambient: {
    enabled: true,
    // edges: 画面の上下左右から光が差す / full: 全体を平均色で照らす / frame: 指定した枠の周りを光らせる
    mode: 'edges',
    intensity: 0.85,
    brightness: 1.1,
    saturation: 1.3,
    // 追従時間（ミリ秒）。大きいほどゆっくり変化する
    smoothing: 350,
    // 色の取得頻度（回/秒）
    sampleFps: 15,
    // 端からどこまで光を伸ばすか（画面の％）
    spread: 40,
    // 上下の黒帯を無視して色を取る
    letterboxCrop: true,
    // 色の取得元: auto / extension / capture
    source: 'auto',
    // 一時停止中の明るさ（1 = そのまま）
    pausedDim: 0.7,
    frame: {
      x: 10,
      y: 10,
      width: 80,
      height: 80,
      radius: 24,
      glow: 120,
    },
    pageBackground: 'transparent',
  },
  playback: {
    // プレミア公開などで時間がずれる場合の補正（秒）。videoId が一致するときだけ適用する
    offset: 0,
    offsetVideoId: '',
    // 総再生時間を手動指定（秒）。0 なら自動
    manualDuration: 0,
    manualDurationVideoId: '',
  },
};
