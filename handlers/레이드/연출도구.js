// 연출도구.js — 레이드의 움직이는 그림(턴연출.js)이 쓰는 그리기 도구. 장면을 오려 겹치고, 숫자와 HP 막대를 그린다(효과는 도트효과.js).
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

// ── 글자와 막대 ────────────────────────────────────────────────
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

module.exports = {
  W, H, S, PW, PH, CARD, STEP, MX, MY, BOX, cardX, cardMid, rgb, painter,
  cut, stand, patch, same, tear, fade, label, pop, trail, HP_BAR, ALAT_BAR, memberBar, cardLight,
};
