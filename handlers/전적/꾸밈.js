// 꾸밈.js — 전적 그림 네 가지(롤·발로란트·이터널 리턴·오버워치)가 같이 쓰는 그림 도구: 게임별 색, 캐릭터 그림이 스며드는 판, 승패 고리·막대·최근 흐름.
// 크기: 디스코드는 그림을 550×350 안에 들어가게 줄여 보여 준다(2026-12 PC 화면에서 잰 값). 정사각형으로 만들면 세로에 걸려 350×350 으로 작아지므로
//   큰 화면은 같은 비율인 1120×712 로 만들고, 내용이 적은 화면은 폭과 높이를 줄여 글자가 더 크게 보이게 한다. 본문 글자는 22px 이상(화면에서 약 11px).
// 줄마다 색이 다른 것은 장식이 아니라 그 줄 캐릭터·티어 그림에서 뽑은 색이다(tintOf).
const fs = require('fs');
const path = require('path');
const { Painter, loadFont, sharedPainter } = require('../레이드/그림판');
const { decodePng } = require('../공통/png');
const { drawIconFile } = require('./아이콘');
const { ringContours } = require('./표시');

const MAX_W = 1120, MAX_H = 712, RENDER_SCALE = 0.8;
const X = 16, GAP = 8;                 // 가장자리 여백, 판 사이 간격
const BODY = 146, BOTTOM = 676;        // 머리 판 아래 본문이 놓이는 위·아래 끝
const SIDE = 306, RX = X + SIDE + GAP; // 왼쪽 통계 칸의 폭, 오른쪽 목록이 시작하는 x
const BADGE = 80;                      // 머리 판의 배지(오버워치 추천 레벨) 크기
const FONT_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');

const BASE = { text: '#ffffff', muted: '#a7b0c0', hole: '#333c4d', vacant: '#0d1420', gold: '#ffd166', win: '#1fb5a3', lose: '#ff4655', winText: '#6ee7d8', loseText: '#ff9a90', even: '#7c8596' };
const THEMES = {
  lol: { ...BASE, bg: '#070d16', panel: '#121c2b', accent: '#c8aa6e', win: '#3b82f6', lose: '#ff4a3a', winText: '#8fc0ff', radius: 6 },
  valorant: { ...BASE, muted: '#b6c0ce', bg: '#0b1219', panel: '#17222d', accent: '#ff4655', big: '#ffffff', cut: 16 }, // 게임 화면처럼 모서리를 비스듬히 자른다. 강조색이 패배색과 같아 숫자에는 흰색을 쓴다
  er: { ...BASE, bg: '#0a0f18', panel: '#151d2b', accent: '#4db8ea', radius: 14 },
  ow: { ...BASE, bg: '#0f131c', panel: '#1b2131', accent: '#f99e1a', radius: 10 },
  weekly: { ...BASE, bg: '#0d0f16', panel: '#1a1e2a', accent: '#ffd166', up: '#7ee2a8', radius: 12 }, // 주간 결산(레벨/주간그림.js)
};

const hexRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const mixRgb = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = t => t * t * (3 - 2 * t);
const toHex = rgb => `#${rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;

// 글자로 읽히게 밝힌 색
const bright = hex => hex && toHex(mixRgb(hexRgb(hex).map(v => v * 1.3), [255, 255, 255], 0.2));

function remember(map, limit, key, value) {
  if (map.size >= limit) map.delete(map.keys().next().value);
  map.set(key, value);
  return value;
}

// ── 그림에서 색 뽑기 ── 선명한 칸에 무게를 둔 평균색을, 어두운 판에 섞기 좋은 밝기로 맞춘다. 못 읽으면 null.
const tints = new Map();
function tintOf(file) {
  if (!file) return null;
  if (tints.has(file)) return tints.get(file);
  let tint = null;
  try {
    const { data } = decodePng(fs.readFileSync(file));
    const sum = [0, 0, 0];
    let weight = 0;
    for (let i = 0; i < data.length; i += 16) { // 4칸에 하나면 충분하다
      const hi = Math.max(data[i], data[i + 1], data[i + 2]), lo = Math.min(data[i], data[i + 1], data[i + 2]);
      const w = data[i + 3] / 255 * (((hi - lo) / 255) ** 2 + 0.002);
      for (let c = 0; c < 3; c++) sum[c] += data[i + c] * w;
      weight += w;
    }
    if (weight) {
      const mean = sum.map(v => v / weight), top = Math.max(...mean) || 1;
      const grey = (mean[0] + mean[1] + mean[2]) / 3;
      tint = toHex(mean.map(v => (grey + (v - grey) * 1.5) * 190 / top)); // 조금 더 선명하게, 밝기는 일정하게
    }
  } catch { /* 그림이 없으면 게임 색을 쓴다 */ }
  return remember(tints, 300, file, tint);
}

// ── 그림의 한 부분을 잘라 딱 맞는 크기로 ── size: 그림 전체 폭이 차지할 픽셀, focus: 칸 가운데에 올 지점(0~1). 'head' 면 서 있는 전신 그림의 머리.
const crops = new Map();
function headOf({ w, h, data }) {
  const solid = y => { let n = 0; for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 128) n++; return n; };
  let top = 0;
  while (top < h - 1 && solid(top) < w * 0.03) top++;
  let sum = 0, n = 0;
  for (let y = top; y < Math.min(h, top + h * 0.12); y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 128) { sum += x; n++; }
  return [n ? sum / n / w : 0.5, (top + h * 0.13) / h];
}
function cropArt(file, w, h, size, focus) {
  const key = [file, w, h, size, focus].join('|');
  if (crops.has(key)) return crops.get(key);
  let out = null;
  try {
    const src = decodePng(fs.readFileSync(file));
    const [fx, fy] = focus === 'head' ? headOf(src) : focus;
    const k = src.w / size, n = Math.max(1, Math.min(4, Math.ceil(k)));
    out = new Uint8ClampedArray(w * h * 4);
    const x0 = fx * src.w - w * k / 2;
    const y0 = src.h < h * k ? (src.h - h * k) / 2 : Math.max(0, Math.min(src.h - h * k, fy * src.h - h * k / 2)); // 위아래로는 그림 밖이 보이지 않게
    const px = (x, y, c) => (x < 0 || y < 0 || x >= src.w || y >= src.h ? 0 : src.data[(y * src.w + x) * 4 + c]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { // 이웃 네 칸을 섞어 읽어 확대해도 계단이 지지 않는다
        const sx = x0 + (x + (i + 0.5) / n) * k - 0.5, sy = y0 + (y + (j + 0.5) / n) * k - 0.5;
        const ix = Math.floor(sx), iy = Math.floor(sy), tx = sx - ix, ty = sy - iy;
        for (const [dx, dy, t] of [[0, 0, (1 - tx) * (1 - ty)], [1, 0, tx * (1 - ty)], [0, 1, (1 - tx) * ty], [1, 1, tx * ty]]) {
          const al = px(ix + dx, iy + dy, 3) * t;
          if (!al) continue;
          r += px(ix + dx, iy + dy, 0) * al; g += px(ix + dx, iy + dy, 1) * al; b += px(ix + dx, iy + dy, 2) * al; a += al;
        }
      }
      const o = (y * w + x) * 4;
      if (a) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; out[o + 3] = a / (n * n); }
    }
  } catch { out = null; }
  return remember(crops, 40, key, out); // 한 화면에 10장 안팎(한 장 30~120KB)
}

// ── 화면 하나를 그리는 동안 쓰는 도구 묶음 ──
function createKit(p, fonts, C) {
  let W = MAX_W; // 지금 그리는 화면의 폭
  const page = w => { W = w; };
  const T = (s, x, y, o = {}) => p.text(o.bold ? fonts.bold : fonts.regular, String(s), x, y, { size: 22, color: C.text, align: 'left', ...o });
  // 제목용 굵은 글씨(검은고딕). 여기 없는 글자는 나눔고딕으로 나온다
  const D = (s, x, y, o = {}) => p.text(fonts.display, String(s), x, y, { size: 40, color: C.text, align: 'left', ...o });
  const muted = (s, x, y, o = {}) => T(s, x, y, { color: C.muted, ...o });
  const width = (s, size, bold) => p.textWidth(bold ? fonts.bold : fonts.regular, String(s), size);
  // 그림 위에 놓이는 글자: 어두운 테두리를 둘러 어떤 그림 위에서도 읽힌다
  const title = (s, x, y, o = {}) => {
    for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [1.5, 1.5], [-1.5, 1.5]]) T(s, x + dx, y + dy, { ...o, color: '#0a0f18', under: true });
    T(s, x, y, o);
  };
  // 글자를 min 크기까지 줄여도 폭 wide 를 넘는 이름은 끝을 줄임표로 바꾼다
  const fit = (s, wide, min = 24) => {
    if (width(s, min, true) <= wide) return s;
    const chars = [...s];
    while (chars.length > 1 && width(`${chars.join('')}…`, min, true) > wide) chars.pop();
    return `${chars.join('').trimEnd()}…`;
  };
  const shape = (x, y, w, h) => {
    if (!C.cut) return Painter.roundRectPts(x, y, w, h, C.radius);
    const c = Math.min(C.cut, h / 4);
    return [x, y, x + w - c, y, x + w, y + c, x + w, y + h, x + c, y + h, x, y + h - c];
  };

  // 판: 한쪽 끝에서 tint 색이 번져 나와 바탕으로 사라진다. edge 는 왼쪽(edgeAt: 'right' 면 오른쪽) 끝의 색 띠. far 를 주면 반대쪽 끝에서도 그 색이 번진다.
  function panel(x, y, w, h, { tint, strength = 0.4, reach = 1, from = 'left', edge, edgeAt = 'left', far, base = C.panel } = {}) {
    if (!tint && !edge) return p.fill([shape(x, y, w, h)], base);
    const flat = hexRgb(base), strong = tint ? mixRgb(flat, hexRgb(tint), strength) : flat, strip = edge && hexRgb(edge), other = far && mixRgb(flat, hexRgb(far.tint), far.strength);
    const x0 = x * p.s, len = w * p.s, colors = [];
    for (let i = 0; i <= Math.ceil(len) + 1; i++) {
      const t = i / len, away = from === 'left' ? t : 1 - t; // 색이 번지기 시작한 끝에서 떨어진 정도
      const ground = other ? mixRgb(other, flat, smooth(clamp01((1 - away) / reach))) : flat;
      colors.push(strip && (edgeAt === 'left' ? i : len - i) < 6 * p.s ? [...strip, 1] : [...mixRgb(strong, ground, smooth(clamp01(away / reach))), 1]);
    }
    p.shade([shape(x, y, w, h)], px => colors[Math.max(0, Math.min(colors.length - 1, Math.round(px - x0)))]);
  }

  // 판(clip) 안에 그림을 깔고 양옆을 흐리게 지운다. fade 는 [왼쪽, 오른쪽] 이 지워지는 비율. below 를 주면 아래쪽 그 비율만큼도 지운다.
  function art(file, [cx, cy, cw, ch], x, w, { size = w, focus = [0.5, 0.4], fade = [0, 0.5], below = 0, alpha = 1, round = false } = {}) {
    if (!file) return;
    const pw = Math.round(w * p.s), ph = Math.round(ch * p.s), x0 = Math.round(x * p.s), y0 = Math.round(cy * p.s);
    const img = cropArt(file, pw, ph, Math.round(size * p.s), focus);
    if (!img) return;
    const veil = Array.from({ length: pw }, (_, i) => { const t = i / pw; return alpha * (fade[0] ? smooth(clamp01(t / fade[0])) : 1) * (fade[1] ? smooth(clamp01((1 - t) / fade[1])) : 1); });
    const color = [0, 0, 0, 0], none = [0, 0, 0, 0];
    p.shade([round ? Painter.roundRectPts(cx, cy, cw, ch, cw / 2) : shape(cx, cy, cw, ch)], (px, py) => {
      const i = px - x0, j = py - y0;
      if (i < 0 || j < 0 || i >= pw || j >= ph) return none;
      const o = (j * pw + i) * 4;
      color[0] = img[o]; color[1] = img[o + 1]; color[2] = img[o + 2];
      color[3] = img[o + 3] / 255 * veil[i] * (below ? smooth(clamp01((1 - j / ph) / below)) : 1);
      return color;
    });
  }

  // 동그란 얼굴. crop({ size, focus })을 주면 큰 그림에서 얼굴 부분만 잘라 쓴다
  const face = (file, cx, cy, size, crop) => {
    p.circle(cx, cy, size / 2, C.hole);
    if (crop) art(file, [cx - size / 2, cy - size / 2, size, size], cx - size / 2, size, { fade: [0, 0], round: true, ...crop });
    else drawIconFile(p, file, cx, cy, size, { circle: true });
  };
  const icon = (file, cx, cy, size, o) => drawIconFile(p, file, cx, cy, size, o);
  // 아이템·스펠이 들어가는 어두운 칸
  const slot = (file, cx, cy, size, { circle = false, inner = size, color = '#05080e', alpha = 0.5 } = {}) => {
    if (circle) p.circle(cx, cy, size / 2, color, alpha); else p.roundRect(cx - size / 2, cy - size / 2, size, size, 5, color, alpha);
    icon(file, cx, cy, inner, { circle });
  };
  // 큰 값 아래에 작은 이름
  function stack(cx, cy, value, label, { size = 28, color, maxWidth = 84 } = {}) {
    T(value, cx, cy - 15, { size, bold: true, align: 'center', color: color ?? C.text, maxWidth });
    muted(label, cx, cy + 19, { align: 'center', maxWidth });
  }
  const rateColor = r => (r !== null && r >= 0.5 ? C.winText : C.text);
  const pct = r => (r === null || !Number.isFinite(r) ? '-' : `${Math.round(100 * r)}%`);
  function bar(x, y, w, frac, color = C.win, h = 8) {
    p.roundRect(x, y, w, h, h / 2, C.hole);
    if (frac > 0) p.roundRect(x, y, Math.max(h, w * Math.min(1, frac)), h, h / 2, color);
  }
  // 이긴 판 · 비긴 판 · 진 판을 이어 붙인 막대. 폭이 곧 판수라 많이 한 시즌이 길게 보인다. 조각 사이는 2px 띄운다.
  function splitBar(x, y, w, h, { wins, draws = 0, losses }) {
    const parts = [[wins, C.win], [draws, C.even], [losses, C.lose]].filter(([n]) => n > 0);
    const total = parts.reduce((n, [v]) => n + v, 0), room = w - 2 * (parts.length - 1);
    let left = x;
    for (const [n, color] of parts) { const len = Math.max(4, room * n / total); p.roundRect(left, y, len, h, 3, color); left += len + 2; }
  }
  // 승률 고리(무승부·승패 없는 판은 빈 고리로 남는다)
  function ring(cx, cy, r, { wins, losses, games }, thick = 16) {
    const start = -Math.PI / 2, turn = Math.PI * 2, total = Math.max(1, games);
    p.fill(ringContours(cx, cy, r, r - thick, start, start + turn), C.hole);
    if (wins) p.fill(ringContours(cx, cy, r, r - thick, start, start + turn * wins / total), C.win);
    if (losses) p.fill(ringContours(cx, cy, r, r - thick, start + turn * wins / total, start + turn * (wins + losses) / total), C.lose);
    T(pct(wins + losses ? wins / (wins + losses) : null), cx, cy, { align: 'center', size: 27, bold: true });
  }

  // ── 네 게임이 똑같이 쓰는 칸 ──
  // 머리 판(높이 120): 왼쪽에 얼굴·티어와 이름, 오른쪽에 가장 많이 한 캐릭터가 크게 스며든다
  // card: 플레이어 카드처럼 가로로 긴 그림(정사각형 가운데에 담아 둔 파일). 높이를 판에 맞춰 통째로 넣고 왼쪽만 흐린다. 있으면 art 대신 쓴다.
  function header({ name, line, detail, corner, note, badge, emblem, circle, tint, art: file, artOpt, card, cardWidth = 600, w = W - 2 * X, aw = 360 }) {
    if (card) { file = card; aw = Math.min(cardWidth, w - 330); artOpt = { size: cardWidth, focus: [1 - aw / cardWidth / 2, 0.5], fade: [0.55, 0] }; }
    const box = [X, X, w, 120], cy = X + 60, right = X + w, tx = X + 128;
    panel(...box, { tint: tint ?? tintOf(file) ?? C.accent, strength: 0.5, reach: 0.95, from: 'right', edge: C.accent });
    art(file, box, right - aw, aw, { size: 300, fade: [0.5, 0], ...artOpt });
    if (circle) { p.circle(X + 66, cy, 49, C.accent); face(emblem, X + 66, cy, 92); }
    else if (emblem) icon(emblem, X + 66, cy, 106);
    else p.circle(X + 66, cy, 44, C.hole);
    const wide = w - 128 - (card ? aw * 0.68 : file ? Math.min(240, w * 0.25) : 20) - (badge ? BADGE + 12 : 0);
    const head = corner ? wide - width(corner, 24) - 14 : wide, shown = Math.min(head, width(name, 40, true));
    T(name, tx, cy - (line ? 31 : 18), { size: 40, bold: true, maxWidth: head });
    if (corner) muted(corner, tx + shown + 14, cy - (line ? 27 : 14), { size: 24 });
    if (line) T(line, tx, cy + 11, { size: 28, bold: true, color: (!circle && bright(tintOf(emblem))) || C.accent, maxWidth: wide }); // 티어 이름은 엠블럼 색으로
    if (detail) muted(detail, tx, cy + (line ? 43 : 26), { maxWidth: wide });
    if (badge) icon(badge, tx + Math.min(wide, Math.max(shown + (corner ? 14 + width(corner, 24) : 0), detail ? width(detail, 22) : 0)) + 12 + BADGE / 2, cy, BADGE); // 이름과 설명 글자 바로 오른쪽
    if (note) {
      const nw = width(note, 22, true) + 28;
      p.roundRect(right - nw - 12, cy + 18, nw, 34, C.cut ? 2 : 8, '#05080e', 0.8);
      T(note, right - 12 - nw / 2, cy + 35, { align: 'center', bold: true, color: C.gold });
    }
  }

  // 왼쪽 첫 칸: 승률 고리 · 승패 · 큰 숫자, 아래에 최근 흐름(왼쪽이 예전 판, 오른쪽 끝이 방금 판). results 는 최신 순 'win' | 'loss' | 그 밖.
  // 경기별 기록이 없는 게임은 흐름 대신 note 한 줄을 적는다.
  function record({ title, total, main, big, small, note, results = [] }) {
    const y = BODY, h = 186;
    panel(X, y, SIDE, h, { tint: total.wins >= total.losses ? C.win : C.lose, strength: total.wins + total.losses ? 0.24 : 0 });
    ring(X + 68, y + 76, 54, total);
    muted(title, X + 136, y + 28, { maxWidth: 160 });
    T(main ?? `${total.wins}승 ${total.losses}패`, X + 136, y + 62, { size: 27, bold: true, maxWidth: 160 });
    T(big, X + 136, y + 95, { size: 24, bold: true, color: C.big ?? C.accent, maxWidth: 160 });
    muted(small, X + 136, y + 125, { maxWidth: 160 });
    if (note) muted(note, X + SIDE / 2, y + 158, { align: 'center', maxWidth: SIDE - 28 });
    const list = results.slice(0, 20).reverse(), cell = (SIDE - 28) / 20;
    list.forEach((r, i) => p.roundRect(X + 14 + (20 - list.length + i) * cell, y + 152, cell - 3, 20, 3, r === 'win' ? C.win : r === 'loss' ? C.lose : C.hole));
    return y + h + GAP;
  }
  // 왼쪽 둘째 칸: 많이 한 캐릭터 셋. rows 는 { file, name, games, sub, rate }
  function most(rows) {
    const y = BODY + 194;
    panel(X, y, SIDE, 208);
    rows.slice(0, 3).forEach((r, i) => {
      const cy = y + 38 + i * 66;
      face(r.file, X + 42, cy, 54, r.crop);
      T(r.name, X + 80, cy - 14, { size: 24, bold: true, maxWidth: 138 });
      T(pct(r.rate), X + SIDE - 14, cy - 14, { size: 26, bold: true, align: 'right', color: rateColor(r.rate) });
      muted(`${r.games}판 · ${r.sub}`, X + 80, cy + 16, { maxWidth: 212 });
    });
  }
  // 왼쪽 셋째 칸: 숫자 셋을 나란히 [이름, 값]
  function facts(rows) {
    const y = BODY + 410, w = SIDE / rows.length;
    panel(X, y, SIDE, 120);
    rows.forEach(([name, value], i) => stack(X + w * (i + 0.5), y + 60, value, name, { size: 30, maxWidth: w - 10 }));
  }
  // 오른쪽 목록: 줄 수로 본문 높이를 나눠 줄마다 each(줄, 위 y, 높이) 를 부른다. 덜 찬 자리는 빈 칸으로 남긴다.
  function list(items, count, each, top = BODY) {
    const pitch = (BOTTOM + GAP - top) / count, h = pitch - GAP;
    items.slice(0, count).forEach((it, i) => each(it, top + i * pitch, h));
    if (items.length < count) panel(RX, top + items.length * pitch, W - X - RX, (count - items.length) * pitch - GAP, { base: C.vacant });
  }
  // 목록 한 줄의 바탕: 색이 왼쪽에서 번지고 그 줄의 캐릭터가 스며든다
  function row(y, h, { tint, strength = 0.42, edge, art: file, artOpt, x = RX, w = W - X - RX }) {
    panel(x, y, w, h, { tint, strength, reach: 1.25, edge });
    art(file, [x, y, w, h], x + (edge ? 6 : 0), 126, { size: 136, fade: [0, 0.45], ...artOpt });
  }
  const resultColor = result => (result === 'win' ? [C.win, C.winText] : result === 'loss' ? [C.lose, C.loseText] : [C.even, C.muted]);

  // 기록이 없을 때: 폭을 줄인 짧은 화면
  function empty(message, top = BODY) {
    panel(X, top, W - 2 * X, 210, { tint: C.accent, strength: 0.14 });
    T('기록 없음', W / 2, top + 82, { size: 36, bold: true, align: 'center' });
    muted(message, W / 2, top + 134, { size: 25, align: 'center', maxWidth: W - 80 });
    return top + 210;
  }
  // 맨 아래 출처 줄을 적고 그림 크기를 돌려준다. bottom: 본문이 끝난 높이
  const footer = (s, bottom = BOTTOM) => { muted(s, W / 2, bottom + 18, { align: 'center', maxWidth: W - 40 }); return { width: W, height: bottom + 36 }; };

  return { p, C, page, T, D, muted, title, fit, width, panel, art, face, icon, slot, stack, ring, rateColor, pct, bar, splitBar, header, record, most, facts, list, row, resultColor, empty, footer };
}

// draw(kit, view) 는 그림 크기(footer 의 결과)를 돌려준다. 폰트·그림판을 못 쓰거나 그리다 실패하면 render 는 null(호출부가 글자 화면으로 대신 보여 준다).
function cardRenderer({ name, theme, draw, sample }) {
  return function createRenderer({ fontDir = FONT_DIR } = {}) {
    let kit = null, unavailable = false;
    function load() {
      if (kit || unavailable) return kit;
      try {
        const fonts = { regular: loadFont(path.join(fontDir, 'NanumGothic-Regular.ttf')), bold: loadFont(path.join(fontDir, 'NanumGothic-Bold.ttf')) };
        const fallback = loadFont(path.join(fontDir, 'DejaVuSans.ttf')); // 나눔고딕에 없는 글자(그리스 문자 등)는 이 폰트로
        fonts.display = loadFont(path.join(fontDir, 'BlackHanSans-Regular.ttf')); fonts.display.fallback = fonts.bold;
        fonts.regular.fallback = fallback; fonts.bold.fallback = fallback;
        kit = createKit(sharedPainter(MAX_W, MAX_H, RENDER_SCALE), fonts, THEMES[theme]); // 네 게임이 그림판 하나를 함께 쓴다
      } catch (err) {
        unavailable = true;
        console.error(`${name} 그림을 쓸 수 없어 글자 화면으로 대신합니다:`, err.message);
      }
      return kit;
    }
    function render(view) {
      if (!load()) return null;
      try {
        kit.p.clear(kit.C.bg);
        kit.page(MAX_W);
        return kit.p.png({ ...draw(kit, view), smooth: true });
      } catch (err) {
        console.error(`${name} 그림 그리기 실패(글자 화면으로 대신):`, err);
        return null;
      }
    }
    return { render, warm: () => render(sample()) !== null }; // warm: 샘플을 한 번 그려 글자 모양·JIT 를 준비한다
  };
}

module.exports = { cardRenderer, tintOf, bright, X, GAP, BODY, BOTTOM, SIDE, RX };
