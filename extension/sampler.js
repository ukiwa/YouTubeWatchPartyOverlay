// 映像から照明演出用の色だけを取り出すサンプラー。
// 拡張機能（content.js）とキャプチャページ（/capture）の両方で使う。
// 映像を小さな canvas に縮小して領域ごとの平均色を計算する。フレーム自体はどこにも送らない。
(function (global) {
  'use strict';

  const MAX_W = 48;

  // sRGB <-> リニア変換（平均はリニア空間で取ると明るさが自然になる）
  const TO_LIN = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    TO_LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function toSrgb(l) {
    const c = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(c * 255)));
  }

  function createSampler() {
    let canvas;
    if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(MAX_W, 27);
    else canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    /**
     * @param {HTMLVideoElement} source
     * @param {{letterboxCrop?: boolean}} opts
     * @returns {{status: string, colors?: object, error?: string}}
     */
    function sample(source, opts = {}) {
      const sw = source.videoWidth;
      const sh = source.videoHeight;
      if (!sw || !sh || source.readyState < 2) return { status: 'nosignal' };
      const w = MAX_W;
      const h = Math.max(8, Math.min(MAX_W, Math.round((w * sh) / sw)));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;

      let data;
      try {
        ctx.drawImage(source, 0, 0, w, h);
        data = ctx.getImageData(0, 0, w, h).data;
      } catch (e) {
        return { status: 'blocked', error: e && e.name };
      }

      // 黒帯（レターボックス／ピラーボックス）の検出
      let x0 = 0, x1 = w, y0 = 0, y1 = h;
      if (opts.letterboxCrop !== false) {
        const TH = 20;
        const rowMax = (y) => {
          let m = 0;
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            const v = data[i] + data[i + 1] + data[i + 2];
            if (v > m) m = v;
          }
          return m / 3;
        };
        const colMax = (x) => {
          let m = 0;
          for (let y = y0; y < y1; y++) {
            const i = (y * w + x) * 4;
            const v = data[i] + data[i + 1] + data[i + 2];
            if (v > m) m = v;
          }
          return m / 3;
        };
        while (y0 < h * 0.3 && rowMax(y0) < TH) y0++;
        while (y1 > h * 0.7 && rowMax(y1 - 1) < TH) y1--;
        while (x0 < w * 0.3 && colMax(x0) < TH) x0++;
        while (x1 > w * 0.7 && colMax(x1 - 1) < TH) x1--;
        // ほぼ真っ黒な画面のときは切り取らない
        if (y1 - y0 < 4 || x1 - x0 < 4 || (y0 >= h * 0.3 && y1 <= h * 0.7)) {
          x0 = 0; x1 = w; y0 = 0; y1 = h;
        }
      }

      const cw = x1 - x0;
      const ch = y1 - y0;
      const bw = Math.max(1, Math.round(cw * 0.25));
      const bh = Math.max(1, Math.round(ch * 0.25));

      function avg(rx0, ry0, rx1, ry1) {
        let r = 0, g = 0, b = 0, n = 0;
        for (let y = ry0; y < ry1; y++) {
          for (let x = rx0; x < rx1; x++) {
            const i = (y * w + x) * 4;
            r += TO_LIN[data[i]];
            g += TO_LIN[data[i + 1]];
            b += TO_LIN[data[i + 2]];
            n++;
          }
        }
        if (!n) return [0, 0, 0, 0];
        return [r / n, g / n, b / n];
      }
      const srgb = (l) => [toSrgb(l[0]), toSrgb(l[1]), toSrgb(l[2])];

      const all = avg(x0, y0, x1, y1);
      const colors = {
        all: srgb(all),
        top: srgb(avg(x0, y0, x1, y0 + bh)),
        bottom: srgb(avg(x0, y1 - bh, x1, y1)),
        left: srgb(avg(x0, y0, x0 + bw, y1)),
        right: srgb(avg(x1 - bw, y0, x1, y1)),
        center: srgb(avg(x0 + bw, y0 + bh, x1 - bw, y1 - bh)),
        topLeft: srgb(avg(x0, y0, x0 + bw, y0 + bh)),
        topRight: srgb(avg(x1 - bw, y0, x1, y0 + bh)),
        bottomLeft: srgb(avg(x0, y1 - bh, x0 + bw, y1)),
        bottomRight: srgb(avg(x1 - bw, y1 - bh, x1, y1)),
        luma: 0.2126 * all[0] + 0.7152 * all[1] + 0.0722 * all[2],
      };
      return { status: 'ok', colors };
    }

    return { sample };
  }

  global.WPOSampler = { createSampler };
})(typeof globalThis !== 'undefined' ? globalThis : window);
