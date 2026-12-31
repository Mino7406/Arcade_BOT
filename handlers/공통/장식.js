// 장식.js — 자랑용 그림(전적 대결 · 주간 결산)이 같이 쓰는 장식: 배경 그림, 빛과 그림자, 금속 테두리 카드, 동그란 사진, 메달, 왕관, 그림자 글자.
// 크기는 전적 카드와 같은 1120×712(디스코드가 550×350 안으로 줄여 보여 준다). 좌표는 모두 설계 좌표다.
const fs = require('fs');
const path = require('path');
const { Painter, loadFont, sharedPainter } = require('../레이드/그림판');
const { decodePng } = require('./png');

const W = 1120, H = 712, SCALE = 0.8;
const FONT_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');
const INK = { bg: '#0a0d14', text: '#ffffff', label: '#b4bdcf', dim: '#8892a6', gold: '#ffd873', up: '#86e6b0' };
const METAL = { gold: '#e8b84a', silver: '#aeb9cc', bronze: '#c98352' };
// 숫자에 입히는 위→아래 그러데이션
const GOLD = ['#fff1c2', '#ffd76a', '#f0ab35'], WHITE = ['#ffffff', '#f3f6fc', '#c5cee0'];

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`; };
const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = t => { const v = clamp01(t); return v * v * (3 - 2 * v); };
// 빛을 받은 금속처럼 밝고 어두운 띠가 번갈아 나오는 색
const metal = c => [[0, mix(c, '#ffffff', 0.7)], [0.35, c], [0.6, mix(c, '#000000', 0.45)], [1, mix(c, '#ffffff', 0.35)]];

function createDecor(p, fonts) {
  // ── 글자 ── font: 'extra'(이름·숫자) | 'semi'(설명)
  const text = (s, x, y, { font = 'extra', ...o } = {}) => p.text(fonts[font], String(s), x, y, { size: 24, color: INK.text, ...o });
  const SHADOW = [[0, 6, 0.16], [0, 3, 0.4], [-3, 3, 0.12], [3, 3, 0.12], [-2, 1, 0.16], [2, 1, 0.16], [0, -2, 0.12]];
  // 그림 위에서도 읽히게 부드러운 그림자를 깐 글자
  const soft = (s, x, y, o = {}) => { for (const [dx, dy, a] of SHADOW) text(s, x + dx, y + dy, { ...o, color: '#000000', alpha: a * (o.alpha ?? 1), under: true }); text(s, x, y, o); };
  const width = (s, size, font = 'extra') => p.textWidth(fonts[font], String(s), size);
  // 글자를 min 크기까지 줄여도 폭 wide 를 넘는 이름은 끝을 줄임표로 바꾼다
  const fit = (s, wide, min) => {
    if (width(s, min) <= wide) return s;
    const chars = [...s];
    while (chars.length > 1 && width(`${chars.join('')}…`, min) > wide) chars.pop();
    return `${chars.join('').trimEnd()}…`;
  };

  // ── 칠하기 ──
  const box = (x, y, w, h, r) => Painter.roundRectPts(x, y, w, h, r);
  const disc = (cx, cy, r) => Array.from({ length: 180 }, (_, i) => (i % 2 ? cy + Math.sin((i - 1) * Math.PI / 90) * r : cx + Math.cos(i * Math.PI / 90) * r));
  // 윤곽선 안을 from~to 사이 그러데이션으로. stops: [[자리 0~1, 색, 불투명도]], slant 면 왼쪽 위 → 오른쪽 아래
  function grad(contours, stops, from, to, slant = false) {
    const table = Array.from({ length: 257 }, (_, n) => {
      const t = n / 256;
      let i = 0;
      while (i < stops.length - 2 && t > stops[i + 1][0]) i++;
      const [t0, c0, a0 = 1] = stops[i], [t1, c1, a1 = 1] = stops[i + 1], u = clamp01((t - t0) / (t1 - t0 || 1)), a = rgb(c0), b = rgb(c1);
      return [...a.map((v, c) => v + (b[c] - v) * u), a0 + (a1 - a0) * u];
    });
    const k = 256 / (to - from);
    p.shade(contours, (px, py) => table[Math.max(0, Math.min(256, Math.round(((slant ? (px + py) / 2 : py) / p.s - from) * k)))]);
  }
  // 둥근 네모 둘레로 spread 만큼 번지는 빛(검은색이면 그림자). drop: 아래로 미는 정도
  function glow(x, y, w, h, r, spread, color, alpha, drop = 0) {
    const out = [...rgb(color), 0], cx = (x + w / 2) * p.s, cy = (y + drop + h / 2) * p.s, hw = (w / 2 - r) * p.s, hh = (h / 2 - r) * p.s, rr = r * p.s, far = spread * p.s;
    const x0 = Math.max(0, x - spread), x1 = Math.min(W, x + w + spread), y0 = Math.max(0, y + drop - spread), y1 = Math.min(H, y + drop + h + spread);
    p.shade([[x0, y0, x1, y0, x1, y1, x0, y1]], (px, py) => {
      const qx = Math.abs(px + 0.5 - cx) - hw, qy = Math.abs(py + 0.5 - cy) - hh;
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rr;
      out[3] = d >= far ? 0 : d <= 0 ? alpha : alpha * (1 - d / far) ** 2;
      return out;
    });
  }
  const frame = (x, y, w, h, r, line, stops) => grad([box(x, y, w, h, r), Painter.reversed(box(x + line, y + line, w - 2 * line, h - 2 * line, Math.max(0, r - line)))], stops, (x + y) / 2, (x + y + w + h) / 2, true);

  // ── 그림 ──
  // 파일을 w×h 칸에 맞게 잘라 온다. size: 그림 폭이 칸 폭의 몇 배인지, focus: 그림에서 칸의 at 자리에 올 지점(모두 0~1. 읽은 그림을 보고 정하는 함수도 된다)
  function cut(file, w, h, { size = 1, focus = [0.5, 0.5], at = [0.5, 0.5] } = {}) {
    const src = decodePng(fs.readFileSync(file)), k = src.w / (size * w), n = Math.max(1, Math.min(6, Math.ceil(k))), out = new Float32Array(w * h * 4);
    const [fx, fy] = typeof focus === 'function' ? focus(src) : focus, x0 = fx * src.w - w * at[0] * k, y0 = fy * src.h - h * at[1] * k;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { // 이웃 네 칸을 섞어 읽어 확대해도 계단이 지지 않는다
        const sx = x0 + (x + (i + 0.5) / n) * k - 0.5, sy = y0 + (y + (j + 0.5) / n) * k - 0.5, ix = Math.floor(sx), iy = Math.floor(sy), tx = sx - ix, ty = sy - iy;
        for (let c = 0; c < 4; c++) {
          const qx = ix + (c & 1), qy = iy + (c >> 1);
          if (qx < 0 || qy < 0 || qx >= src.w || qy >= src.h) continue;
          const o = (qy * src.w + qx) * 4, al = src.data[o + 3] * (c & 1 ? tx : 1 - tx) * (c >> 1 ? ty : 1 - ty);
          r += src.data[o] * al; g += src.data[o + 1] * al; b += src.data[o + 2] * al; a += al;
        }
      }
      const o = (y * w + x) * 4;
      if (a) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; out[o + 3] = a / (n * n * 255); }
    }
    return { w, h, data: out };
  }
  // 칸(윤곽선) 안에 그림을 놓는다. veil(v): 세로 자리(0~1)마다 곱할 불투명도
  function picture(file, contours, x, y, w, h, { veil, ...opt } = {}) {
    if (!file) return;
    const img = cut(file, Math.round(w * p.s), Math.round(h * p.s), opt), x0 = Math.round(x * p.s), y0 = Math.round(y * p.s), out = [0, 0, 0, 0];
    p.shade(contours, (px, py) => {
      const i = Math.max(0, Math.min(img.w - 1, px - x0)), j = Math.max(0, Math.min(img.h - 1, py - y0)), o = (j * img.w + i) * 4;
      out[0] = img.data[o]; out[1] = img.data[o + 1]; out[2] = img.data[o + 2]; out[3] = img.data[o + 3] * (veil ? veil(j / img.h) : 1);
      return out;
    });
  }
  const emblem = (file, cx, cy, d) => picture(file, [box(cx - d / 2, cy - d / 2, d, d, 0)], cx - d / 2, cy - d / 2, d, d);

  // 미리 손질해 둔 배경 그림(그림판과 같은 크기)을 깔고, 두 사람의 색을 왼쪽 · 오른쪽 가장자리에 조명처럼 비춘다
  function scene(file, tints = []) {
    const src = decodePng(fs.readFileSync(file)), [left, right] = [tints[0], tints[1] ?? tints[0]].map(t => t && rgb(t));
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = (y * src.w + x) * 4, o = (y * p.w + x) * 3, u = x / (p.w - 1) * 2 - 1, light = u < 0 ? left : right, a = light ? 0.4 * smooth((Math.abs(u) - 0.3) / 0.7) : 0;
      const gray = src.data[i] * 0.3 + src.data[i + 1] * 0.59 + src.data[i + 2] * 0.11;
      for (let c = 0; c < 3; c++) p.buf[o + c] = Math.min(255, src.data[i + c] * (1 - a) + (light ? light[c] * Math.min(1, 0.1 + gray / 140) : 0) * a);
    }
  }

  // ── 빛 ──
  // 네 갈래로 반짝이는 별
  function sparkle(cx, cy, r, color) {
    glow(cx - r * 0.2, cy - r * 0.2, r * 0.4, r * 0.4, r * 0.2, r * 1.3, color, 0.5);
    p.poly(Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4, d = i % 2 ? r * 0.16 : r; return [cx + Math.sin(a) * d, cy - Math.cos(a) * d]; }).flat(), mix(color, '#ffffff', 0.55));
  }
  // 양 끝이 사라지는 가로 띠. peak: 가장 진한 자리(0~1). h 를 2px 로 주면 줄이 된다
  function streak(x, y, w, h, color, alpha, peak = 0.5) {
    const out = [...rgb(color), 0], y0 = Math.round(y * p.s) / p.s, h0 = Math.max(1, Math.round(h * p.s)) / p.s; // 줄마다 굵기가 같게 픽셀에 맞춘다
    p.shade([[x, y0, x + w, y0, x + w, y0 + h0, x, y0 + h0]], px => {
      const t = ((px + 0.5) / p.s - x) / w;
      out[3] = alpha * smooth(t < peak ? t / peak : (1 - t) / (1 - peak));
      return out;
    });
  }

  // ── 부품 ──
  function crown(cx, cy, s) {
    const shape = [-1, 0.72, -1, -0.42, -0.48, 0.12, 0, -0.74, 0.48, 0.12, 1, -0.42, 1, 0.72].map((n, i) => (i % 2 ? cy : cx) + n * s);
    grad([shape], [[0, '#ffe5a8'], [1, '#e0ab45']], cy - s, cy + s * 0.8);
    for (const [x, y] of [[-1, -0.5], [0, -0.84], [1, -0.5]]) p.circle(cx + x * s, cy + y * s, s * 0.17, '#ffe09a');
  }
  // 금속 고리를 두른 동그란 판. face: 안쪽 색(위, 아래)
  function plate(cx, cy, r, color, face, ring = 4) {
    glow(cx - r, cy - r, 2 * r, 2 * r, r, 14, '#000000', 0.55, 3);
    grad([disc(cx, cy, r)], metal(color), (cx + cy) / 2 - r * 0.7, (cx + cy) / 2 + r * 0.7, true);
    grad([disc(cx, cy, r - ring)], [[0, face[0]], [1, face[1]]], cy - r, cy + r);
  }
  function medal(cx, cy, r, n, color) {
    plate(cx, cy, r, color, [mix(color, '#ffffff', 0.25), mix(color, '#000000', 0.2)]);
    text(n, cx, cy, { size: r * 1.15, color: '#20160a' });
  }
  // 동그란 사진. 사진이 없으면 이름 첫 글자
  function portrait(file, cx, cy, d, { letter, tint }) {
    glow(cx - d / 2, cy - d / 2, d, d, d / 2, 10, '#000000', 0.5, 3);
    if (file) picture(file, [disc(cx, cy, d / 2)], cx - d / 2, cy - d / 2, d, d);
    else { grad([disc(cx, cy, d / 2)], [[0, mix(tint, '#ffffff', 0.12)], [1, mix(tint, '#000000', 0.35)]], cy - d / 2, cy + d / 2); text(letter, cx, cy, { size: d * 0.48, maxWidth: d * 0.6 }); }
    grad([disc(cx, cy, d / 2 + 2), Painter.reversed(disc(cx, cy, d / 2 - 1))], [[0, '#ffffff', 0.7], [1, '#ffffff', 0.2]], cy - d / 2, cy + d / 2);
  }
  // 금속 테두리를 두른 세로 카드. 아래쪽은 글자를 놓을 수 있게 어두워진다. first 면 금테에 빛이 난다
  function card(x, y, w, h, { file, art, tint, color, first = false, letter, shade = 0.5 }) {
    const shape = [box(x, y, w, h, 20)], mid = x + w / 2;
    glow(x, y, w, h, 20, 32, '#000000', 0.6, 9);
    if (first) glow(x, y, w, h, 20, 40, '#ffcf5c', 0.42);
    grad(shape, [[0, mix(tint, INK.bg, 0.25)], [1, mix(tint, INK.bg, 0.75)]], y, y + h);
    if (file) picture(file, shape, x, y, w, h, art); else text(letter, mid, y + h * 0.34, { size: w * 0.5, color: mix(tint, '#ffffff', 0.45), maxWidth: w * 0.6 });
    grad(shape, [[0, '#05070c', 0], [shade, '#05070c', 0], [shade + (1 - shade) * 0.56, '#05070c', 0.78], [1, '#05070c', 0.96]], y, y + h);
    frame(x, y, w, h, 20, 5, metal(first ? METAL.gold : color));
    frame(x + 9, y + 9, w - 18, h - 18, 12, 1.5, [[0, '#ffffff', 0.45], [0.5, '#ffffff', 0.08], [1, '#ffffff', 0.3]]);
    grad([[x + w * 0.52, y + 5, x + w * 0.86, y + 5, x + w * 0.3, y + h * 0.62, x + 5, y + h * 0.62, x + 5, y + h * 0.56]], [[0, '#ffffff', 0.1], [1, '#ffffff', 0]], y, y + h * 0.6); // 비스듬히 비치는 빛
  }
  // 카드 위에 얹는 왕관. (mid, y): 카드 윗변의 가운데
  function wear(mid, y) {
    glow(mid - 14, y - 12, 28, 18, 9, 26, '#ffcf5c', 0.5);
    crown(mid, y - 6, 27);
  }
  // 어두운 유리 같은 판
  function glass(x, y, w, h) {
    glow(x, y, w, h, 22, 18, '#000000', 0.35, 6);
    p.roundRect(x, y, w, h, 22, '#0b0e15', 0.62);
    frame(x, y, w, h, 22, 1.5, [[0, '#ffffff', 0.28], [0.5, '#ffffff', 0.06], [1, '#ffffff', 0.18]]);
  }

  return { p, text, soft, width, fit, grad, glow, frame, picture, emblem, scene, sparkle, streak, crown, plate, medal, portrait, card, wear, glass };
}

// 그림판과 폰트를 쥔 도구 묶음. 한 벌만 만들어 여러 그림이 같이 쓴다
let decor = null;
function decorTools() {
  if (!decor) {
    const [extra, semi, more] = ['Pretendard-ExtraBold.ttf', 'Pretendard-SemiBold.ttf', 'NanumGothic-Bold.ttf'].map(f => loadFont(path.join(FONT_DIR, f)));
    extra.fallback = semi.fallback = more; // 한자처럼 Pretendard 에 없는 글자
    decor = createDecor(sharedPainter(W, H, SCALE), { extra, semi });
  }
  return decor;
}
// draw(장식, view) 로 그림 한 장을 만드는 함수를 돌려준다. 폰트를 못 읽거나 그리다 실패하면 null(부른 쪽이 글자로 대신한다).
function decorRenderer(name, draw) {
  return function render(view) {
    try {
      const d = decorTools();
      d.p.clear(INK.bg);
      draw(d, view);
      return d.p.png({ width: W, height: H, smooth: true });
    } catch (err) {
      console.error(`${name} 그림 그리기 실패:`, err);
      return null;
    }
  };
}

module.exports = { decorRenderer, decorTools, W, H, INK, METAL, GOLD, WHITE, mix, smooth };
