// 메이플그림.js — 메이플 캐릭터 그림 세 가지: 캐릭터 카드, 넥슨 API 를 못 쓸 때의 작은 랭킹 카드, 캐릭터 고르기.
// 윤수봇의 bot/games/maplecard.py 를 그대로 옮긴 것이다(자리·크기·색이 같고 안내 문구만 이 봇의 말투다). 게임 화면처럼 캐릭터가 들판에 서 있고
// 장비창은 게임과 같은 자리에 칸이 있으며 글자는 메이플스토리 서체다.
// 원본처럼 두 배로 그린 뒤 반으로 줄인다. 그래서 도트 그림을 반 배 단위로 키울 수 있다.
const fs = require('fs');
const path = require('path');
const { Painter, loadFont, sharedPainter } = require('../레이드/그림판');
const { decodePng } = require('../공통/png');
const { mix } = require('../공통/장식');

const FONT_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');
const S = 2, WIDTH = 1120, HEIGHT = 712, X = 16, GAP = 8, BOTTOM = 676; // BOTTOM: 내용이 끝나는 높이(그 아래는 출처 줄)
const MIN_TEXT = 21; // 이보다 작으면 디스코드 화면에서 읽기 어렵다
const PAGE = '#10141b', WINDOW = '#242d39', TITLE = '#303b4a', INSET = '#1a212b', SLOT = '#313c4a', FRAME = '#46546a';
const INK = '#f4f5f9', YELLOW = '#ffd94a', SOFT = '#a9b7c9', EXP_BACK = '#39432a';
const GRADES = { 레전드리: '#8fdc4f', 유니크: '#ffbe2e', 에픽: '#a77bff', 레어: '#55c4f2' }; // 게임의 잠재능력 등급 색
const LEFT = 272, RIGHT = 324, CELL = 80; // 캐릭터 칸 폭, 숫자 칸 폭, 장비 한 칸
const FOOTER = '데이터: 넥슨 오픈 API (게임 반영까지 약 15분) · 메이플스토리 서체: 넥슨';
const RANK_FOOTER = '데이터: 메이플스토리 공식 랭킹 · 메이플스토리 서체: 넥슨';
const LIST_HINT = '아래에서 골라 주세요 · 여기 없는 캐릭터는 닉네임으로 검색해 주세요';
const LIST_FOOTER = '데이터: 넥슨 · 메이플스토리 서체: 넥슨';
const LIST_CELL = 214, LIST_ROW = 282, LIST_PAGE = 10; // 캐릭터 고르기: 한 사람 폭, 한 줄 높이, 그림 한 장에 서는 수
// 게임의 장비창, 위에서부터 한 줄씩: [API 의 칸 이름, 비었을 때 보이는 이름]
const WINDOW_SLOTS = [
  [['반지4', '반지'], null, ['모자', '모자'], null, ['엠블렘', '엠블렘']],
  [['반지3', '반지'], ['펜던트2', '펜던트'], ['얼굴장식', '얼굴'], null, ['뱃지', '뱃지']],
  [['반지2', '반지'], ['펜던트', '펜던트'], ['눈장식', '눈'], ['귀고리', '귀고리'], ['훈장', '훈장']],
  [['반지1', '반지'], ['무기', '무기'], ['상의', '상의'], ['어깨장식', '어깨'], ['보조무기', '보조']],
  [['포켓 아이템', '포켓'], ['벨트', '벨트'], ['하의', '하의'], ['장갑', '장갑'], ['망토', '망토']],
  [null, null, ['신발', '신발'], null, ['기계 심장', '심장']],
];
const CORE_ORDER = { '스킬 코어': 0, '마스터리 코어': 1, '강화 코어': 2, '공용 코어': 3 };

// ── 그림 파일 ── { w, h, data(RGBA) }
function open(file) {
  if (!file) return null;
  try { return decodePng(fs.readFileSync(file)); } catch { return null; }
}
// 투명도가 over 를 넘는 칸이 있는 자리 [왼, 위, 오른, 아래]. 없으면 그림 전체
function bounds({ w, h, data }, over) {
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > over) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
  }
  return x1 ? [x0, y0, x1, y1] : [0, 0, w, h];
}
const body = img => bounds(img, 200); // 캐릭터가 서 있는 자리(둘레의 빛은 빼고)
function trim(img) {
  const [x0, y0, x1, y1] = bounds(img, 0), w = x1 - x0, h = y1 - y0, data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.w + x0) * 4, ((y0 + y) * img.w + x1) * 4), y * w * 4);
  return { w, h, data };
}
// 도트를 살려 정수배로 키우기
function enlarge({ w, h, data }, k) {
  const out = Buffer.alloc(w * k * h * k * 4);
  for (let y = 0; y < h * k; y++) for (let x = 0; x < w * k; x++) {
    const from = (Math.floor(y / k) * w + Math.floor(x / k)) * 4, to = (y * w * k + x) * 4;
    for (let c = 0; c < 4; c++) out[to + c] = data[from + c];
  }
  return { w: w * k, h: h * k, data: out };
}

// ── 부드럽게 크기 바꾸기 ── 원본이 쓰는 Pillow 의 LANCZOS 와 같은 계산
const sinc = x => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
function spread(from, to) { // 나올 칸마다 { lo: 처음 칸, w: 그 칸부터의 비중 }
  const scale = from / to, wide = Math.max(1, scale);
  return Array.from({ length: to }, (_, i) => {
    const mid = (i + 0.5) * scale, lo = Math.max(0, Math.floor(mid - 3 * wide + 0.5)), hi = Math.min(from, Math.floor(mid + 3 * wide + 0.5));
    const w = Array.from({ length: hi - lo }, (__, k) => { const t = (lo + k + 0.5 - mid) / wide; return Math.abs(t) < 3 ? sinc(t) * sinc(t / 3) : 0; });
    const sum = w.reduce((a, b) => a + b, 0);
    return { lo, w: Float32Array.from(w, v => v / sum) };
  });
}
// data: 한 칸에 값 ch 개, 한 줄 stride 개. 앞의 w×h 칸을 W×H 로
function resample(data, stride, w, h, ch, W, H) {
  const across = spread(w, W), down = spread(h, H), mid = new Float32Array(W * h * ch), out = new Uint8ClampedArray(W * H * ch), line = new Float32Array(W * ch);
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) {
    const { lo, w: weight } = across[x], from = y * stride + lo * ch, to = (y * W + x) * ch;
    for (let c = 0; c < ch; c++) {
      let v = 0;
      for (let k = 0; k < weight.length; k++) v += data[from + k * ch + c] * weight[k];
      mid[to + c] = v;
    }
  }
  for (let y = 0; y < H; y++) {
    const { lo, w: weight } = down[y];
    line.fill(0);
    for (let k = 0; k < weight.length; k++) for (let i = 0, from = (lo + k) * W * ch, m = weight[k]; i < line.length; i++) line[i] += mid[from + i] * m;
    out.set(line, y * W * ch);
  }
  return out;
}
// 투명한 칸의 색이 번지지 않게 투명도를 곱해 두고 바꾼다
function resize({ w, h, data }, W, H) {
  const soft = Uint8Array.from(data);
  for (let i = 0; i < soft.length; i += 4) for (let c = 0; c < 3; c++) soft[i + c] = Math.round(soft[i + c] * soft[i + 3] / 255);
  const out = resample(soft, w * 4, w, h, 4, W, H);
  for (let i = 0; i < out.length; i += 4) if (out[i + 3]) for (let c = 0; c < 3; c++) out[i + c] = Math.round(out[i + c] * 255 / out[i + 3]);
  return { w: W, h: H, data: out };
}
const grown = v => Math.max(1, Math.round(v));
// 도트 그림을 room(설계 크기) 안에서 가장 크게, 정수배로(most 배까지). 원래 더 크면 부드럽게 줄인다
function pixels(file, room, most) {
  const img = open(file);
  if (!img) return null;
  const cut = trim(img), k = room * S / Math.max(cut.w, cut.h);
  return k < 1 ? resize(cut, grown(cut.w * k), grown(cut.h * k)) : enlarge(cut, Math.min(most, Math.floor(k)));
}
// 그림을 (x, y) 실제 칸부터 겹쳐 찍는다
function stamp(p, img, x, y) {
  x = Math.round(x); y = Math.round(y);
  const { w, h, data } = img, c = [0, 0, 0];
  for (let r = Math.max(0, -y); r < Math.min(h, p.h - y); r++) for (let q = Math.max(0, -x); q < Math.min(w, p.w - x); q++) {
    const i = (r * w + q) * 4;
    if (!data[i + 3]) continue;
    c[0] = data[i]; c[1] = data[i + 1]; c[2] = data[i + 2];
    p.blend(((y + r) * p.w + x + q) * 3, c, data[i + 3] / 255);
  }
}

// ── 종이 ── 좌표는 설계 크기이고 상자는 [왼, 위, 오른, 아래]
let fonts = null;
function loadFonts() {
  if (fonts) return;
  const [light, bold] = [['Maplestory-Light.ttf', 'NanumGothic-Regular.ttf'], ['Maplestory-Bold.ttf', 'NanumGothic-Bold.ttf']]
    .map(([file, other]) => Object.assign(loadFont(path.join(FONT_DIR, file)), { fallback: loadFont(path.join(FONT_DIR, other)) }));
  fonts = { light, bold };
}
function sheet(w, h) {
  const p = sharedPainter(WIDTH, HEIGHT, S), face = bold => (bold ? fonts.bold : fonts.light);
  p.clear(PAGE);
  const rect = ([x0, y0, x1, y1], fill, r = 0, alpha = 1) => p.roundRect(x0, y0, x1 - x0, y1 - y0, r, fill, alpha);
  const width = (s, size, bold) => p.textWidth(face(bold), String(s), size, true);
  function fit(s, size, bold, max) {
    s = String(s);
    if (width(s, size, bold) <= max) return s;
    while (s && width(`${s}…`, size, bold) > max) s = s.slice(0, -1);
    return `${s.trimEnd()}…`;
  }
  // 한 줄. at: x 가 글자의 왼쪽(l) · 가운데(m) · 오른쪽(r). max 를 넘으면 조금 줄이고 그래도 넘치면 … 으로 자른다. 쓴 폭을 돌려준다
  function text(x, y, s, size, { bold = false, color = INK, at = 'l', max } = {}) {
    s = String(s);
    if (max !== undefined) {
      const floor = Math.max(MIN_TEXT, size * 0.78);
      while (size > floor && width(s, size, bold) > max) size--;
      s = fit(s, size, bold, max);
    }
    const used = width(s, size, bold), px = size * S;
    const middle = (Math.ceil(0.85 * px) + Math.floor(-0.265 * px)) / 2; // 서체의 위아래 끝 가운데에서 기준선까지(원본과 같은 자리)
    p.text(face(bold), s, x - (at === 'm' ? used / 2 : at === 'r' ? used : 0), y + middle / S - size * 0.36, { size, color, align: 'left', symbols: true });
    return used;
  }
  // 두 배로 그린 것을 반으로 줄여 PNG 로
  function png() {
    const out = sharedPainter(WIDTH, HEIGHT, 1), small = resample(p.buf, p.w * 3, w * S, h * S, 3, w, h);
    for (let y = 0; y < h; y++) out.buf.set(small.subarray(y * w * 3, (y + 1) * w * 3), y * out.w * 3);
    return out.png({ width: w, height: h, smooth: true });
  }
  return { p, rect, circle: (x, y, r, fill) => p.circle(x, y, r, fill), width, fit, text, png };
}

// ── 조각 ──
// 하늘과 풀 위 어디서나 읽히게 테두리를 두른 글자
function outlined(c, x, y, s, size, fill = '#ffffff', edge = '#26364d') {
  for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) c.text(x + dx, y + dy, s, size, { bold: true, color: edge });
  c.text(x, y, s, size, { bold: true, color: fill });
}
// 게임의 창: 제목 띠와 몸통. 내용이 시작하는 높이를 돌려준다
function frame(c, box, title) {
  const [x0, y0, x1, y1] = box;
  c.rect(box, FRAME, 12);
  c.rect([x0 + 1.5, y0 + 1.5, x1 - 1.5, y1 - 1.5], WINDOW, 11);
  c.rect([x0 + 1.5, y0 + 1.5, x1 - 1.5, y0 + 38], TITLE, 11);
  c.rect([x0 + 1.5, y0 + 24, x1 - 1.5, y0 + 38], TITLE);
  c.text((x0 + x1) / 2, y0 + 20, title, 23, { bold: true, color: YELLOW, at: 'm' });
  return y0 + 46;
}
// 왼쪽에 이름, 오른쪽에 숫자를 한 줄씩
function lines(c, x, y, w, step, rows) {
  rows.forEach(([label, value], i) => {
    const cy = y + (i + 0.5) * step, used = c.text(x, cy, label, 21, { color: SOFT });
    c.text(x + w, cy, value, 23, { bold: true, at: 'r', max: w - used - 12 });
  });
}
function oval(p, x0, y0, x1, y1, fill) { // 끝 칸까지 칠한다
  const rx = (x1 - x0 + 1) / 2, ry = (y1 - y0 + 1) / 2, n = Math.max(24, Math.min(240, Math.ceil(rx + ry))), pts = [];
  for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; pts.push(x0 + rx + Math.cos(a) * rx, y0 + ry + Math.sin(a) * ry); }
  p.fill([pts], fill);
}
// 파란 하늘 아래 들판(실제 칸 단위). across: 구름과 언덕 한 벌의 폭. 들판이 더 넓으면 되풀이한다
function meadow(w, h, ground, across = w) {
  const p = new Painter(w, h), top = [0x5f, 0xb0, 0xef], low = [0xd9, 0xf2, 0xff];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let n = 0; n < 3; n++) p.buf[(y * w + x) * 3 + n] = Math.round(top[n] + (low[n] - top[n]) * Math.min(1, y / ground));
  for (let at = 0; at < w; at += across) for (const [cx, cy, k] of [[0.80, 0.36, 1], [0.13, 0.50, 0.8]]) // 구름
    for (const [dx, dy, r] of [[-0.10, 0.012, 0.055], [0, -0.012, 0.085], [0.10, 0.008, 0.06], [0.04, 0.03, 0.06], [-0.05, 0.03, 0.06]])
      oval(p, at + (cx + (dx - r) * k) * across, cy * h + (dy - r) * k * across, at + (cx + (dx + r) * k) * across, cy * h + (dy + r) * k * across, '#ffffff');
  for (const [cx, topY, rx, fill] of [[0.18, 0.60, 0.55, '#a5dba0'], [0.86, 0.64, 0.60, '#86cb86']]) // 언덕
    for (let at = 0; at < w; at += across) oval(p, at + (cx - rx) * across, topY * h, at + (cx + rx) * across, (topY + 0.9) * h, fill);
  p.rect(0, ground, w, h, '#7a5233'); // 흙과 그 위의 풀
  p.rect(0, ground + Math.round(0.13 * h), w, h, '#6a4529');
  const blade = Math.round(across / 22);
  for (let i = -1; i < Math.floor(w / blade) + 2; i++) oval(p, i * blade, ground - Math.round(0.02 * h), (i + 1.25) * blade, ground + Math.round(0.055 * h) + (i + 3) % 3 * 3, '#5aa630');
  p.rect(0, ground - Math.round(0.012 * h), w, Math.round(0.018 * h) + Math.round(0.012 * h) + 1, '#7fce45');
  return p;
}
// 들판을 모서리가 둥근 칸으로 종이에 붙인다. x, y 는 실제 칸
function lay(c, view, x, y, r) {
  const color = [0, 0, 0, 1];
  c.p.shade([Painter.roundRectPts(x / S, y / S, view.w / S, view.h / S, r)], (px, py) => {
    const i = ((py - y) * view.w + px - x) * 3;
    color[0] = view.buf[i]; color[1] = view.buf[i + 1]; color[2] = view.buf[i + 2];
    return color;
  });
}
// 들판에 선 캐릭터: 레벨과 직업은 하늘에, 이름표는 게임처럼 발밑에
function scene(c, [x0, y0, x1, y1], sprite, level, line, name, guild = '') {
  const w = (x1 - x0) * S, h = (y1 - y0) * S, ground = Math.round(h * 0.76), view = meadow(w, h, ground), img = open(sprite);
  if (img) {
    const [left, head, right, feet] = body(img), room = ground - 84 * S; // 글자 두 줄 아래
    const k = Math.max(1, Math.min(6, Math.floor(room / (feet - head)), Math.floor(0.94 * w / (right - left))));
    oval(view, w / 2 - 0.2 * w, ground - 0.016 * h, w / 2 + 0.2 * w, ground + 0.022 * h, '#5b9f2f');
    stamp(view, enlarge(img, k), w / 2 - (left + right) / 2 * k, ground + 0.004 * h - feet * k);
  }
  lay(c, view, x0 * S, y0 * S, 12);
  outlined(c, x0 + 14, y0 + 27, level, 34);
  outlined(c, x0 + 15, y0 + 60, c.fit(line, 21, true, x1 - x0 - 30), 21);
  const tags = [name, guild].filter(Boolean), mid = (x0 + x1) / 2;
  let y = y0 + h / S * 0.76 + 16 + (tags.length > 1 ? 0 : 8);
  tags.forEach((tag, i) => {
    const size = i ? 21 : 23, bold = !i, shown = c.fit(tag, size, bold, x1 - x0 - 40), half = c.width(shown, size, bold) / 2 + 10;
    c.rect([mid - half, y, mid + half, y + 29], '#000000', 5, 0.66);
    c.text(mid, y + 14, shown, size, { bold, at: 'm' });
    y += 32;
  });
}
// 장비 한 칸: 테두리가 잠재능력 등급, 오른쪽 위 점이 에디셔널 등급, 아래가 스타포스
function gearSlot(c, x, y, [, empty], item) {
  const box = [x, y, x + CELL, y + CELL], mid = x + CELL / 2;
  if (!item) {
    c.rect(box, mix(WINDOW, SLOT, 0.55), 9);
    c.text(mid, y + CELL / 2, empty, 21, { color: mix(WINDOW, SOFT, 0.55), at: 'm', max: CELL - 8 });
    return;
  }
  const grade = GRADES[item.grade], more = GRADES[item.more], edge = grade ? 3 : 1.5, foot = item.stars ? 25 : 0;
  c.rect(box, grade ?? FRAME, 9);
  c.rect([x + edge, y + edge, x + CELL - edge, y + CELL - edge], grade ? mix(SLOT, grade, 0.16) : SLOT, 7);
  const img = pixels(item.file, CELL - 14 - foot * 0.55, 3);
  if (img) stamp(c.p, img, mid * S - img.w / 2, (y + (CELL - foot) / 2 + 1) * S - img.h / 2);
  else c.text(mid, y + (CELL - foot) / 2, empty, 21, { color: SOFT, at: 'm', max: CELL - 10 });
  if (item.stars) {
    c.rect([x + edge, y + CELL - foot - edge, x + CELL - edge, y + CELL - edge], '#0b0e13', 6, 0.78);
    c.text(mid, y + CELL - foot / 2 - edge, `★${item.stars}`, 21, { bold: true, color: YELLOW, at: 'm' });
  }
  if (more) { c.circle(x + CELL - 13, y + 13, 7, '#0b0e13'); c.circle(x + CELL - 13, y + 13, 5, more); }
}
// HEXA 코어 그림: 투명한 둘레를 잘라 칸에 꽉 차게
function icon(c, file, cx, cy, size) {
  const img = open(file);
  if (!img) return;
  const cut = trim(img), k = size * S / Math.max(cut.w, cut.h), out = resize(cut, grown(cut.w * k), grown(cut.h * k));
  stamp(c.p, out, cx * S - out.w / 2, cy * S - out.h / 2);
}

// ── 그림 ──
// ch: 메이플.js view() 가 만든 것 + 그림 파일(sprite, gear[칸].file, cores[].file)
function drawCard(ch) {
  const c = sheet(WIDTH, HEIGHT), x0 = X, x1 = X + LEFT, cx = (x0 + x1) / 2; // 캐릭터
  scene(c, [x0, X, x1, 336], ch.sprite, `Lv.${ch.level}`, [ch.job, ch.world].filter(Boolean).join(' · '), ch.name, ch.guild);
  c.rect([x0, 344, x1, 372], EXP_BACK, 7);
  if (ch.exp > 0) c.rect([x0, 344, x0 + Math.max(14, LEFT * Math.min(1, ch.exp / 100)), 372], '#7c9414', 7);
  c.text(cx, 358, `EXP ${ch.exp.toFixed(2)}%`, 21, { bold: true, color: '#f4ffd0', at: 'm' });
  c.rect([x0, 380, x1, 470], '#1f5f8f', 12);
  c.rect([x0 + 1.5, 381.5, x1 - 1.5, 468.5], '#174a72', 11);
  c.text(cx, 403, '전투력', 21, { color: '#bfe3ff', at: 'm' });
  c.text(cx, 440, ch.power || '-', 34, { bold: true, color: '#fff3c4', at: 'm', max: LEFT - 24 });
  c.rect([x0, 478, x1, BOTTOM], FRAME, 12);
  c.rect([x0 + 1.5, 479.5, x1 - 1.5, BOTTOM - 1.5], WINDOW, 11);
  lines(c, x0 + 16, 484, LEFT - 32, (BOTTOM - 490) / Math.max(4, ch.records.length), ch.records);

  const gx0 = x1 + GAP, gx1 = WIDTH - X - RIGHT - GAP, left = (gx0 + gx1) / 2 - (5 * CELL + 4 * 7) / 2; // 장비
  let y = frame(c, [gx0, X, gx1, BOTTOM], '장비');
  WINDOW_SLOTS.forEach((line, r) => line.forEach((slot, k) => { if (slot) gearSlot(c, left + k * (CELL + 7), y + r * (CELL + 6), slot, ch.gear[slot[0]]); }));
  y += 6 * (CELL + 6) + 2;
  c.rect([gx0 + 12, y, gx1 - 12, BOTTOM - 12], INSET, 8);
  const half = (BOTTOM - 12 - y) / 2, foot = y + (ch.sets ? half * 1.44 : half);
  if (ch.sets) {
    c.text(gx0 + 26, y + half * 0.52 + 2, '세트', 21, { color: SOFT });
    c.text(gx0 + 74, y + half * 0.52 + 2, ch.sets, 21, { bold: true, max: gx1 - gx0 - 100 });
  }
  let x = gx0 + 26 + c.text(gx0 + 26, foot, '테두리 잠재 · 점 에디', 21, { color: SOFT }) + 14;
  for (const [grade, color] of Object.entries(GRADES)) {
    c.circle(x + 6, foot, 6, color);
    x += 16 + c.text(x + 16, foot, grade.slice(0, 2), 21, { color: SOFT }) + 8;
  }

  const rx = WIDTH - X - RIGHT, end = WIDTH - X, mid = rx + RIGHT / 2; // 숫자
  y = frame(c, [rx, X, end, 306], '스탯');
  lines(c, rx + 16, y, RIGHT - 32, (306 - 6 - y) / Math.max(7, ch.stats.length), ch.stats);
  y = frame(c, [rx, 314, end, 468], '어빌리티');
  ch.ability.slice(0, 3).forEach(([line, grade], i) => {
    const color = GRADES[grade] ?? SOFT, cy = y + 17 + i * 35;
    c.rect([rx + 12, cy - 15, end - 12, cy + 15], mix(WINDOW, color, 0.3), 6);
    c.text(rx + 24, cy, line, 21, { bold: true, color: mix(color, '#ffffff', 0.55), max: RIGHT - 48 });
  });
  if (!ch.ability.length) c.text(mid, y + 52, '어빌리티가 없어요', 21, { color: SOFT, at: 'm' });
  y = frame(c, [rx, 476, end, BOTTOM], 'HEXA 매트릭스');
  const order = k => CORE_ORDER[k.type] ?? 9, cores = [...ch.cores].sort((a, b) => order(a) - order(b) || b.level - a.level), step = (RIGHT - 24) / 5;
  if (!cores.length) c.text(mid, (y + BOTTOM) / 2, 'HEXA 코어가 없어요', 21, { color: SOFT, at: 'm' });
  else if (cores.some(k => k.file)) cores.slice(0, 10).forEach((k, i) => {
    const kx = rx + 12 + (i % 5 + 0.5) * step, ky = y + 24 + Math.floor(i / 5) * 74;
    c.rect([kx - 24, ky - 24, kx + 24, ky + 24], SLOT, 7);
    icon(c, k.file, kx, ky, 42);
    c.text(kx, ky + 36, k.level, 21, { bold: true, color: YELLOW, at: 'm' });
  });
  else lines(c, rx + 16, y, RIGHT - 32, (BOTTOM - 6 - y) / 4, cores.slice(0, 4).map(k => [c.fit(k.name, 21, false, 214), `Lv.${k.level}`]));
  c.text(WIDTH / 2, BOTTOM + 18, FOOTER, 21, { color: SOFT, at: 'm', max: WIDTH - 40 });
  return c.png();
}

// 공식 랭킹에 나오는 것만으로: 같은 들판에 선 캐릭터와 정보 네 줄
function drawRanking(d) {
  const w = 700, foot = 316, c = sheet(w, foot + 36), x = X + LEFT + GAP;
  scene(c, [X, X, X + LEFT, foot], d.sprite, `Lv.${d.level}`, d.job, d.name);
  const y = frame(c, [x, X, w - X, foot], '캐릭터 정보'), rows = [['이름', d.name], ['직업', d.job], ['레벨', `Lv.${d.level}`], ['월드 랭킹', d.rank]], step = (foot - 10 - y) / rows.length;
  rows.forEach(([label, value], i) => {
    const cy = y + (i + 0.5) * step;
    c.rect([x + 12, cy - step / 2 + 3, w - X - 12, cy + step / 2 - 3], INSET, 8);
    const used = c.text(x + 28, cy, label, 22, { color: SOFT });
    c.text(w - X - 28, cy, value, 27, { bold: true, color: i === 3 ? YELLOW : INK, at: 'r', max: w - 2 * X - LEFT - GAP - used - 76 });
  });
  c.text(w / 2, foot + 18, RANK_FOOTER, 21, { color: SOFT, at: 'm', max: w - 24 });
  return c.png();
}

// 누구의 어떤 캐릭터인지 고르기: 게임의 캐릭터 선택 화면처럼 줄지어 서 있고 나무 팻말에 번호가 있다
// people: [{ name, level, job, world, sprite }] LIST_PAGE 명까지
function drawList({ people, owner }) {
  const cols = people.length <= 5 ? people.length : Math.ceil(people.length / 2), rows = [];
  for (let i = 0; i < people.length; i += cols) rows.push(people.slice(i, i + cols));
  const inner = Math.max(cols, 3) * LIST_CELL, w = inner + 18 + 2 * X, foot = X + 46 + rows.length * (LIST_ROW + GAP) + 1, c = sheet(w, foot + 62);
  const y = frame(c, [X, X, w - X, foot], c.fit(`${owner} 캐릭터 선택`, 23, true, inner - 40));
  const worlds = new Set(people.map(p => p.world).filter(Boolean)).size > 1; // 월드는 서로 다를 때만 적는다
  rows.forEach((line, r) => stand(c, X + 9, y + r * (LIST_ROW + GAP), inner, line, 1 + r * cols, worlds));
  c.text(w / 2, foot + 19, LIST_HINT, 22, { bold: true, color: YELLOW, at: 'm', max: w - 24 });
  c.text(w / 2, foot + 46, LIST_FOOTER, 21, { color: SOFT, at: 'm', max: w - 24 });
  return c.png();
}
function stand(c, x0, top, inner, line, first, worlds) {
  const ground = Math.round(LIST_ROW * 0.80 * S), view = meadow(inner * S, LIST_ROW * S, ground, Math.round(1.5 * LIST_CELL * S)), left = (inner - line.length * LIST_CELL) / 2;
  line.forEach((who, i) => {
    const mid = Math.round((left + (i + 0.5) * LIST_CELL) * S), img = open(who.sprite);
    oval(view, mid - 56 * S, ground - 5 * S, mid + 56 * S, ground + 7 * S, '#5b9f2f');
    if (!img) return;
    const [x, head, right, feet] = body(img), k = Math.min(3, (ground - 10 * S) / (feet - head), 1.1 * LIST_CELL * S / (right - x)); // 게임처럼 모두 같은 크기로
    stamp(view, k === 3 ? enlarge(img, 3) : resize(img, grown(img.w * k), grown(img.h * k)), mid - (x + right) / 2 * k, ground + 2 * S - feet * k);
  });
  lay(c, view, x0 * S, top * S, 9);
  line.forEach((who, i) => {
    const x = x0 + left + i * LIST_CELL, number = String(first + i), mid = x + LIST_CELL / 2;
    c.rect([x + 10, top + 10, x + 54, top + 50], '#5a3a1e', 8); // 팻말
    c.rect([x + 12, top + 12, x + 52, top + 48], '#a8713a', 7);
    c.rect([x + 12, top + 12, x + 52, top + 30], '#b98046', 7);
    outlined(c, x + 32 - c.width(number, 25, true) / 2, top + 30, number, 25, '#fff3c4', '#4a2d14');
    [who.level && [`Lv.${who.level}`, 25], who.job && [who.job, 21], worlds && who.world && [who.world, 21]].filter(Boolean)
      .forEach(([s, size], j) => outlined(c, x + 62, top + 23 + 25 * j, c.fit(s, size, true, LIST_CELL - 68), size));
    const name = c.fit(who.name, 22, true, LIST_CELL - 26), half = c.width(name, 22, true) / 2 + 9;
    c.rect([mid - half, top + LIST_ROW - 42, mid + half, top + LIST_ROW - 12], '#000000', 5, 0.66);
    c.text(mid, top + LIST_ROW - 27, name, 22, { bold: true, at: 'm' });
  });
}

const DRAW = { card: drawCard, ranking: drawRanking, list: drawList };
// view: { kind: 'card' | 'ranking' | 'list', … }. 서체를 못 읽거나 그리다 실패하면 null(호출부가 글자로 대신 보여 준다)
function renderMaple(view) {
  try {
    loadFonts();
    return DRAW[view.kind](view);
  } catch (err) {
    console.error('메이플 그림 그리기 실패(글자 화면으로 대신):', err);
    return null;
  }
}
// 서체와 글자 모양을 미리 읽어 둔다(첫 그림이 느리지 않게)
const warmMapleRender = () => renderMaple({ kind: 'ranking', name: '메이플', job: '모험가', level: 200, rank: '1위' }) !== null;

module.exports = { renderMaple, warmMapleRender, LIST_PAGE };
