// 연출도구.js — 레이드의 움직이는 그림(턴연출.js)이 쓰는 그리기 도구. 장면을 오려 겹치고, 때리고 맞는 효과를 그린다.
// 좌표는 그림.js 와 같은 설계 크기(900×640)이고 실제 그림은 S 배다. 장면은 그림.js 의 battleFrame 이 준 RGB 버퍼다.
const { Painter } = require('./그림판');
const { kit } = require('./그림');
const { WHITE, clamp01, smooth, easeOut, dice, frameLight } = require('../공통/연출');

const { W, H, SCALE: S, CARD } = kit;
const PW = Math.round(W * S), PH = Math.round(H * S);
const STEP = 40;                             // 장면 사이 간격(ms)
const MX = W / 2, MY = 200;                  // 몬스터가 서 있는 자리
const BOX = { x0: 20, y0: 120, x1: W - 20, y1: 344 }; // 몬스터 칸
const cardX = i => 20 + i * (CARD.w + CARD.gap);
const cardMid = i => cardX(i) + CARD.w / 2;
// 역할마다의 빛깔: [밝은 색, 진한 색]
const TINT = {
  sword: ['#e8f4ff', '#7fb4ff'], archer: ['#fff0b8', '#ffab38'], tank: ['#d6e8ff', '#4f8fff'], healer: ['#ffe0e8', '#ff6f8f'],
  fire: ['#ffe08a', '#ff6a1e'], water: ['#d2f6ff', '#2fb0ff'], thunder: ['#fff9b0', '#ffd21e'], ice: ['#f0fbff', '#86d8ff'],
};
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));

let sheet = null; // 한 번 만들어 계속 쓴다
const painter = () => (sheet ??= new Painter(W, H, S));

// ── 장면을 오려 겹치기 ─────────────────────────────────────────
// a 에는 있고 b 에는 없는 부분만 오려 낸다 → { rgb, mask, 범위 }
function cut(a, b, y0 = 0, y1 = PH) {
  const mask = new Uint8Array(PW * PH), box = { x0: PW, y0: PH, x1: -1, y1: -1 };
  for (let y = y0; y < y1; y++) for (let x = 0, n = y * PW, i = n * 3; x < PW; x++, n++, i += 3) {
    if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2]) continue;
    mask[n] = 1;
    if (x < box.x0) box.x0 = x; if (x > box.x1) box.x1 = x; if (y < box.y0) box.y0 = y; box.y1 = y;
  }
  return { rgb: a, mask, ...box };
}
// 오려 낸 몸을 발밑을 기준으로 늘이고 옮겨 찍는다(실제 픽셀). flash 만큼 tint 색으로 물든다
function stand(p, layer, { dx = 0, dy = 0, sx = 1, sy = 1, flash = 0, tint = WHITE, alpha = 1, torn = 0, seed = 1 } = {}) {
  if (layer.x1 < 0) return;
  const { rgb: from, mask } = layer, ax = (layer.x0 + layer.x1) / 2, ay = layer.y1;
  dx = Math.round(dx * S); dy = Math.round(dy * S);
  const X0 = Math.floor(ax + (layer.x0 - ax) * sx + dx), X1 = Math.ceil(ax + (layer.x1 - ax) * sx + dx);
  const Y0 = Math.max(0, Math.floor(ay + (layer.y0 - ay) * sy + dy)), Y1 = Math.min(PH - 1, ay + dy);
  for (let y = Y0; y <= Y1; y++) {
    const v = Math.round(ay + (y - dy - ay) / sy);
    if (v < layer.y0 || v > layer.y1) continue;
    const slip = torn ? Math.round((dice(seed * 53 + Math.floor(y / 6))() - 0.5) * 2 * torn * S) : 0; // 6픽셀 띠마다 좌우로 어긋난다
    for (let x = Math.max(0, X0 + slip); x <= Math.min(PW - 1, X1 + slip); x++) {
      const u = Math.round(ax + (x - slip - dx - ax) / sx), n = v * PW + u;
      if (u < layer.x0 || u > layer.x1 || !mask[n]) continue;
      const i = n * 3, o = (y * PW + x) * 3;
      if (!flash && alpha === 1) { p.buf[o] = from[i]; p.buf[o + 1] = from[i + 1]; p.buf[o + 2] = from[i + 2]; continue; }
      p.blend(o, [from[i] + (tint[0] - from[i]) * flash, from[i + 1] + (tint[1] - from[i + 1]) * flash, from[i + 2] + (tint[2] - from[i + 2]) * flash], alpha);
    }
  }
}
// 오려 낸 효과를 (cx, cy)에서 s 배로 퍼뜨려 찍는다. dy 만큼 내려 찍고, y 범위 밖은 자른다
function spreadOut(p, layer, cx, cy, s, { dx = 0, dy = 0, y0 = 0, y1 = PH, alpha = 1 } = {}) {
  if (layer.x1 < 0 || alpha <= 0) return;
  const { rgb: from, mask } = layer;
  dx = Math.round(dx); dy = Math.round(dy);
  const X0 = Math.max(0, Math.floor(cx + (layer.x0 - cx) * s + dx)), X1 = Math.min(PW - 1, Math.ceil(cx + (layer.x1 - cx) * s + dx));
  const Y0 = Math.max(y0, Math.floor(cy + (layer.y0 - cy) * s + dy)), Y1 = Math.min(y1 - 1, Math.ceil(cy + (layer.y1 - cy) * s + dy));
  for (let y = Y0; y <= Y1; y++) {
    const v = Math.round(cy + (y - dy - cy) / s);
    if (v < layer.y0 || v > layer.y1) continue;
    for (let x = X0; x <= X1; x++) {
      const u = Math.round(cx + (x - dx - cx) / s), n = v * PW + u;
      if (u >= layer.x0 && u <= layer.x1 && mask[n]) p.blend((y * PW + x) * 3, [from[n * 3], from[n * 3 + 1], from[n * 3 + 2]], alpha);
    }
  }
}
// 다른 장면의 한 조각을 (dx, dy)만큼 밀어 옮겨 온다. 좌표는 설계 크기
function patch(p, from, x, y, w, h, dx = 0, dy = 0) {
  const x0 = Math.round(x * S), y0 = Math.round(y * S), x1 = Math.round((x + w) * S), y1 = Math.round((y + h) * S);
  dx = Math.round(dx * S); dy = Math.round(dy * S);
  const a = Math.max(x0, -dx, 0), z = Math.min(x1, PW - dx, PW);
  for (let v = y0; v < y1; v++) if (v + dy >= 0 && v + dy < PH && v >= 0 && v < PH && z > a) from.copy(p.buf, ((v + dy) * PW + a + dx) * 3, (v * PW + a) * 3, (v * PW + z) * 3);
}

// 두 조각이 똑같은지
function same(a, b) {
  if (a.x0 !== b.x0 || a.x1 !== b.x1 || a.y0 !== b.y0 || a.y1 !== b.y1) return false;
  for (let y = a.y0; y <= a.y1; y++) for (let x = a.x0, n = y * PW + x; x <= a.x1; x++, n++) {
    if (a.mask[n] !== b.mask[n]) return false;
    if (a.mask[n]) for (let c = 0; c < 3; c++) if (a.rgb[n * 3 + c] !== b.rgb[n * 3 + c]) return false;
  }
  return true;
}
// 다른 장면이 (cx, cy)에서 둥글게 퍼지며 덮는다. 퍼지는 끝에는 color 빛의 테가 있다. R, rim 은 설계 크기
function reveal(p, to, cx, cy, R, color, rim = 26) {
  cx *= S; cy *= S; R *= S; rim *= S;
  const out = R * R, edge = Math.max(0, R - rim) ** 2;
  for (let y = 0; y < PH; y++) for (let x = 0, i = y * PW * 3; x < PW; x++, i += 3) {
    const d = (x - cx) ** 2 + (y - cy) ** 2;
    if (d > out) continue;
    p.buf[i] = to[i]; p.buf[i + 1] = to[i + 1]; p.buf[i + 2] = to[i + 2];
    if (d > edge) p.blend(i, color, 0.85 * (1 - (R - Math.sqrt(d)) / rim));
  }
}
// 화면이 가로 띠로 찢기며 다른 장면으로 바뀐다. k: 0~1 바뀐 정도, amp: 띠가 밀리는 폭
function tear(p, to, k, seed, amp) {
  const rand = dice(seed), from = Buffer.from(p.buf);
  for (let y = 0; y < PH;) {
    const h = 3 + Math.floor(rand() * 15), src = rand() < k ? to : from, slip = rand() < 0.4 ? Math.round((rand() - 0.5) * 2 * amp * S) : 0;
    for (let v = y; v < Math.min(PH, y + h); v++) for (let x = 0; x < PW; x++) {
      const i = (v * PW + x) * 3, o = (v * PW + Math.max(0, Math.min(PW - 1, x - slip))) * 3;
      p.buf[i] = src[Math.max(v * PW * 3, o - (slip ? 6 : 0))]; p.buf[i + 1] = src[o + 1]; p.buf[i + 2] = src[o + 2]; // 밀린 띠는 붉은빛이 조금 더 어긋난다
    }
    y += h;
  }
}
// 두 장면 섞기
function fade(p, a, b, k) { for (let i = 0; i < p.buf.length; i++) p.buf[i] = a[i] + (b[i] - a[i]) * k; }

// ── 효과 ──────────────────────────────────────────────────────
const square = (p, x, y, size, color, alpha = 1) => { if (size >= 1 && alpha > 0.02) p.rect(Math.round((x - size / 2) / 2) * 2, Math.round((y - size / 2) / 2) * 2, size, size, alpha < 1 ? `${color}${Math.round(alpha * 255).toString(16).padStart(2, '0')}` : color); };
function star(p, x, y, R, spikes, color, turn = 0, inner = 0.34, alpha = 1) {
  p.poly(Array.from({ length: spikes * 4 }, (_, i) => { const k = i >> 1, a = turn + k / spikes * Math.PI, rr = k % 2 ? R * inner : R * (k % 4 ? 0.72 : 1); return i % 2 ? y + Math.sin(a) * rr : x + Math.cos(a) * rr; }), color, alpha);
}
// 맞은 자리에서 터지는 별과 조각. age 는 터진 뒤 지난 시간(ms), drop 은 조각이 떨어지는(음수면 떠오르는) 정도
function burst(p, x, y, age, [light, deep], { size = 46, count = 10, seed = 1, drop = 40, life = 420 } = {}) {
  if (age < 0 || age >= life) return;
  if (age < 120) { const k = age < STEP ? 0.8 : age < STEP * 2 ? 1.12 : 0.7; star(p, x, y, size * k, 8, deep, seed); star(p, x, y, size * k * 0.66, 8, light, seed); star(p, x, y, size * k * 0.34, 8, '#ffffff', seed); }
  const rand = dice(seed * 97 + 5), q = age / life, go = easeOut(q, 2.6);
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2, far = size * (0.8 + rand() * 1.7) * go, big = 5 + rand() * 6;
    square(p, x + Math.cos(a) * far, y + Math.sin(a) * far * 0.8 + drop * q * q, big * (1 - q * 0.75), [light, deep, '#ffffff'][i % 3]);
  }
}
// 초승달 모양으로 베고 지나간 자국. from~to 는 타원 위의 각도(라디안)
function slash(p, x, y, age, [light, deep], { rx = 118, ry = 50, tilt = -0.5, from = -2.7, to = 0.5, thick = 20, life = 200 } = {}) {
  if (age < 0 || age >= life) return;
  const head = easeOut((age + STEP) / 110, 1.6), tail = smooth((age - 50) / (life - 50)), a0 = from + (to - from) * tail, a1 = from + (to - from) * Math.max(tail + 0.02, head), c = Math.cos(tilt), s = Math.sin(tilt);
  const arc = (k, n = 18) => { const out = [], back = []; for (let i = 0; i <= n; i++) { const u = i / n, a = a0 + (a1 - a0) * u, th = thick * k * Math.sin(Math.PI * Math.min(1, u * 0.94 + 0.06)) ** 0.8; for (const [list, rr] of [[out, 1], [back, 1 - th / rx]]) { const ex = Math.cos(a) * rx * rr, ey = Math.sin(a) * ry * rr; list.push([x + ex * c - ey * s, y + ex * s + ey * c]); } } return [...out, ...back.reverse()].flat(); };
  p.poly(arc(1.5), deep, 0.75); p.poly(arc(1), light); p.poly(arc(0.5), '#ffffff');
}
// 날아가는 화살(끝이 뾰족한 빛줄기). k: 0~1 날아간 정도
function arrow(p, x0, y0, x1, y1, k, [light, deep], { len = 120, thick = 5 } = {}) {
  const L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L, head = L * k, tail = Math.max(0, head - len), at = (d, o) => [x0 + ux * d - uy * o, y0 + uy * d + ux * o];
  p.poly([...at(tail, 0), ...at(head, thick * 1.6), ...at(head, -thick * 1.6)], deep, 0.7);
  p.poly([...at(tail + (head - tail) * 0.35, 0), ...at(head, thick * 0.7), ...at(head, -thick * 0.7)], '#ffffff');
  p.poly([...at(head + thick * 4, 0), ...at(head - thick, thick * 2.2), ...at(head, 0), ...at(head - thick, -thick * 2.2)], light);
}
// 위에서 내리꽂는 번개(지그재그)
function zap(p, x, y0, y1, seed, [light, deep], width = 7) {
  const rand = dice(seed), pts = [[x + (rand() - 0.5) * 60, y0]], n = 6;
  for (let i = 1; i < n; i++) pts.push([x + (rand() - 0.5) * 54 * (1 - i / n), y0 + (y1 - y0) * i / n]);
  pts.push([x, y1]);
  for (const [w, c] of [[width * 2, deep], [width, light], [width * 0.45, '#ffffff']]) for (let i = 1; i < pts.length; i++) p.line(...pts[i - 1], ...pts[i], w, c);
}
// 어두운 테두리를 두른 글자
function label(p, str, x, y, size, color, alpha = 1) {
  const font = kit.fonts().bold, o = Math.max(2, size * 0.085);
  for (const [ox, oy] of [[-o, 0], [o, 0], [0, -o], [0, o], [-o * 0.7, -o * 0.7], [o * 0.7, -o * 0.7], [-o * 0.7, o * 0.7], [o * 0.7, o * 0.7]]) p.text(font, str, x + ox, y + oy, { size, color: '#140c08', alpha });
  p.text(font, str, x, y, { size, color, alpha });
}
// 크게 튀어나왔다가 제 크기로 줄어 떠오르다 사라지는 숫자
function pop(p, str, x, y, age, { size = 34, color = '#ffffff', rise = 26, life = 640 } = {}) {
  if (age < 0 || age >= life) return;
  label(p, str, x, y - rise * easeOut(age / life, 2), size * (age < STEP ? 1.6 : age < STEP * 2 ? 1.25 : 1), color, clamp01((life - age) / 160));
}
// HP 막대에서 방금 바뀐 만큼을 밝게 남기고 오른쪽 끝부터 지운다. 막대는 [x, y, w, h, 빈 칸의 색](설계 크기)
function trail(p, from, to, [bx, by, bw, bh, empty], q, color) {
  if (q >= 1) return;
  const x0 = Math.round(bx * S), x1 = Math.round((bx + bw) * S), y0 = Math.round(by * S), y1 = Math.round((by + bh) * S), list = [];
  const [er, eg, eb] = rgb(empty), hollow = (b, i) => Math.abs(b[i] - er) + Math.abs(b[i + 1] - eg) + Math.abs(b[i + 2] - eb) < 8;
  const high = (b, i) => Math.max(b[i], b[i + 1], b[i + 2]), low = (b, i) => Math.min(b[i], b[i + 1], b[i + 2]), letter = (b, i) => high(b, i) < 45 || low(b, i) > 200;
  const filled = (b, x) => { for (let y = y0 + 4; y < y1 - 4; y++) { const i = (y * PW + x) * 3; if (high(b, i) - low(b, i) > 50) return true; } return false; }; // 막대의 색은 진하고 숫자와 빈 칸은 옅다(금색 테두리는 뺀다)
  let left = PW, right = 0;
  for (let x = x0; x < x1; x++) {
    const was = filled(from, x), now = filled(to, x);
    if (!was && !now) continue; // 숫자만 바뀐 자리
    for (let y = y0; y < y1; y++) {
      const i = (y * PW + x) * 3, bare = hollow(to, i);
      if (was === now ? bare === hollow(from, i) || (!bare && letter(to, i)) : now ? bare || letter(to, i) : !bare || hollow(from, i)) continue;
      list.push(i, x); if (x < left) left = x; if (x > right) right = x;
    }
  }
  const edge = left + (right - left) * (1 - smooth((q - 0.3) / 0.7));
  for (let k = 0; k < list.length; k += 2) if (list[k + 1] <= edge + 1) p.blend(list[k], color, 0.9);
}
const HP_BAR = [50, 74, W - 100, 32, '#3a2f25'], ALAT_BAR = [140, 62, 626, 25, '#1c130f'];
const memberBar = i => [cardX(i) + 16, CARD.y + 160, CARD.w - 32, 22, '#3a2f25'];
const cardLight = (p, i, color, opt) => frameLight(p, { cx: (cardX(i) + CARD.w / 2) * S, cy: (CARD.y + CARD.h / 2) * S, w: CARD.w * S, h: CARD.h * S, r: 10 }, color, opt);

// 도트 그림을 한 장의 조각으로(칸마다 투명도까지). key 는 기억해 둘 이름, px 는 한 칸의 크기(설계 크기)
const stamps = new Map();
function stampOf(key, sp = kit.roleSprite(key), size = kit.iconPx(sp)) {
  if (!stamps.has(key)) {
    const px = size * S, w = Math.round(sp.rows[0].length * px), h = Math.round(sp.rows.length * px), data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = sp.palette[sp.rows[Math.min(sp.rows.length - 1, Math.floor(y / px))][Math.min(sp.rows[0].length - 1, Math.floor(x / px))]];
      if (c) data.set([...rgb(c), c.length > 7 ? parseInt(c.slice(7, 9), 16) : 255], (y * w + x) * 4);
    }
    stamps.set(key, { w, h, data });
  }
  return stamps.get(key);
}
// 조각을 돌리고 키워 찍는다(가운데 cx, cy — 설계 크기)
function stamp(p, { w, h, data }, cx, cy, { turn = 0, scale = 1, alpha = 1, flash = 0 } = {}) {
  cx *= S; cy *= S;
  const c = Math.cos(turn) / scale, s = Math.sin(turn) / scale, R = Math.hypot(w, h) / 2 * scale + 1;
  for (let y = Math.max(0, Math.floor(cy - R)); y < Math.min(PH, cy + R); y++) for (let x = Math.max(0, Math.floor(cx - R)); x < Math.min(PW, cx + R); x++) {
    const u = Math.floor((x - cx) * c + (y - cy) * s + w / 2), v = Math.floor((y - cy) * c - (x - cx) * s + h / 2);
    if (u < 0 || v < 0 || u >= w || v >= h) continue;
    const o = (v * w + u) * 4;
    if (data[o + 3]) p.blend((y * PW + x) * 3, [data[o] + (255 - data[o]) * flash, data[o + 1] + (255 - data[o + 1]) * flash, data[o + 2] + (255 - data[o + 2]) * flash], data[o + 3] / 255 * alpha);
  }
}

// ── 파티원 한 명의 차례 ───────────────────────────────────────
// 몬스터 쪽으로 날아가는 무기와 맞은 자리의 효과
function strikeArt(p, beat, t, spot) {
  const { role, col, land, at, big, step } = beat, [x, y] = spot, tint = TINT[role] ?? TINT.sword, x0 = cardMid(col), y0 = CARD.y + 60, age = t - land, k = (t - at + STEP) / (land - at);
  if (age < 0) {
    if (role === 'archer') { arrow(p, x0, y0, x, y, k, tint, big ? { len: 220, thick: 9 } : {}); return; }
    const fly = clamp01(k) ** 1.5, img = stampOf(role), turn = role === 'sword' ? fly * Math.PI * 2 : 0;
    for (const [lag, alpha] of [[0.26, 0.25], [0.13, 0.5], [0, 1]]) { const f = Math.max(0, fly - lag); stamp(p, img, x0 + (x - x0) * f, y0 + (y - y0) * f - Math.sin(f * Math.PI) * 26, { turn: turn - lag * 5, alpha, scale: 1 + 0.25 * f, flash: lag ? 0.6 : 0 }); }
    return;
  }
  const size = big ? 74 : 50, count = big ? 20 : 11;
  if (role === 'sword') {
    if (big) { for (const [wait, tilt, flip] of [[0, -0.35, 1], [80, 0.45, -1], [170, 0, 1]]) slash(p, x, y, age - wait, tint, { rx: 150, ry: 62, tilt, from: flip > 0 ? -3.4 : 0.6, to: flip > 0 ? 0.6 : -3.4, thick: 26, life: 220 }); } else slash(p, x, y, age, tint, { tilt: -0.7 });
  }
  if (role === 'thunder') { if (age < 160) zap(p, x, BOX.y0 - 10, y, step * 31 + Math.floor(age / 80), tint, big ? 10 : 6); if (big && age < 200) for (const side of [-1, 1]) zap(p, x + side * 74, BOX.y0 - 10, y + 50, step * 17 + side + Math.floor(age / 80), tint, 6); }
  burst(p, x, y, age, tint, { size, count, seed: step, drop: role === 'fire' ? -50 : 46 });
}
// 회복: 카드 위로 떠오르는 십자
function healArt(p, col, age, seed) {
  if (age < 0 || age >= 520) return;
  const rand = dice(seed * 41 + col);
  cardLight(p, col, [110, 240, 150], { line: 3, reach: 14, power: 0.55, alpha: Math.sin(Math.PI * clamp01(age / 480)) });
  for (let i = 0; i < 7; i++) {
    const x = cardX(col) + 24 + rand() * (CARD.w - 48), y = CARD.y + 190 - rand() * 60, wait = rand() * 160, q = (age - wait) / 360, u = 5 + Math.round(rand() * 3);
    if (q < 0 || q >= 1) continue;
    const c = i % 3 ? '#7cff9a' : '#e2ffe8', yy = y - 96 * easeOut(q, 1.6), a = 1 - smooth((q - 0.6) / 0.4);
    p.rect(x - u * 1.5, yy - u / 2, u * 3, u, `${c}${Math.round(a * 255).toString(16).padStart(2, '0')}`); p.rect(x - u / 2, yy - u * 1.5, u, u * 3, `${c}${Math.round(a * 255).toString(16).padStart(2, '0')}`);
  }
}

const oval = (p, x, y, rx, ry, color, alpha) => p.poly(Array.from({ length: 56 }, (_, i) => (i % 2 ? y + Math.sin((i >> 1) / 28 * Math.PI * 2) * ry : x + Math.cos((i >> 1) / 28 * Math.PI * 2) * rx)), color, alpha);
// 기운을 모은다: 둘레의 조각이 몸으로 빨려 든다. q: 0~1
function gather(p, q, [light, deep]) {
  const rand = dice(77);
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2, wait = rand() * 0.55, u = (q - wait) / 0.45, far = 90 + rand() * 170;
    if (u <= 0 || u >= 1) continue;
    const d = far * (1 - u ** 1.7);
    square(p, MX + Math.cos(a) * d * 1.3, MY + Math.sin(a) * d * 0.55, 4 + 4 * u, i % 3 ? deep : light, Math.min(1, u * 3));
  }
}
// 쓰러진 몬스터가 조각나 흩어진다. q: 0~1
function crumble(p, layer, q) {
  const CELL = 5, rand = dice(9), ax = (layer.x0 + layer.x1) / 2, ay = (layer.y0 + layer.y1) / 2;
  for (let y = layer.y0; y <= layer.y1; y += CELL) for (let x = layer.x0; x <= layer.x1; x += CELL) {
    const wait = rand() * 0.45, up = rand(), side = rand() - 0.5, n = Math.min(PH - 1, y + 2) * PW + Math.min(PW - 1, x + 2), u = clamp01((q - wait) / 0.55);
    if (!layer.mask[n] || u >= 1) continue;
    const go = easeOut(u, 1.8), X = x + ((x - ax) * 0.9 + side * 40) * go, Y = y + (y - ay) * 0.5 * go - (26 + up * 60) * go + 30 * u * u, size = Math.max(1, Math.round(CELL * (1 - u * 0.8))), glow = Math.min(0.85, u * 1.6);
    const c = [0, 1, 2].map(k => layer.rgb[n * 3 + k] + ([255, 232, 160][k] - layer.rgb[n * 3 + k]) * glow);
    for (let v = Math.max(0, Math.round(Y)); v < Math.min(PH, Math.round(Y) + size); v++) for (let w = Math.max(0, Math.round(X)); w < Math.min(PW, Math.round(X) + size); w++) p.blend((v * PW + w) * 3, c, 1);
  }
}

module.exports = {
  W, H, S, PW, PH, CARD, STEP, MX, MY, BOX, TINT, cardX, cardMid, rgb, painter,
  cut, stand, spreadOut, patch, same, reveal, tear, fade,
  square, star, burst, arrow, label, pop, trail, HP_BAR, ALAT_BAR, memberBar, cardLight, stampOf, stamp, strikeArt, healArt, oval, gather, crumble,
};
