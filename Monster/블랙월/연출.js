// 연출.js — 블랙월(오염 테마) 전용 그림 연출 — 글자 깨짐·화면 오염 후처리·기술 글리치.
// 예전에는 handlers/레이드/그림.js 안에 섞여 있었다. 그림.js 가 처음 쓸 때 이 함수에 자기 그리기 도구(ART)를 넘겨 한 번 만든다.
// 그리는 중 바뀌는 상태(p)는 그림.js 에 있어서 ART.이름 으로 읽고 쓴다.
// 그림.js 는 findMonsterExport('연출', 'corrupt') 로 찾는다.

function createArt(ART) {
  const {
    RENDER_SCALE, C, B, R, text, seeded, REPLACEMENT, frame,
    CARD_Y, CARD_H, ICON_KEEP, BAND_SAFE,
  } = ART;

function corruptChars(s, seed, rate) {
  const rnd = seeded(seed * 7919 + s.length);
  const chars = [...s];
  const idx = chars.map((ch, i) => (/[\s!?.,()]/.test(ch) ? -1 : i)).filter(i => i >= 0);
  const n = idx.length && rate > 0 ? Math.max(1, Math.round(idx.length * rate)) : 0;
  for (let k = 0; k < n; k++) {
    const i = idx.splice(Math.floor(rnd() * idx.length), 1)[0];
    chars[i] = rnd() < 0.6 ? REPLACEMENT : '▒';
  }
  return { chars, code: 'ERR_0x' + Math.floor(rnd() * 256).toString(16).toUpperCase().padStart(2, '0') };
}
function glitchText(s, x, y, size, color, { seed = 1, rate = 0, errCode = false, off = 2, strips = 2, shift = 3, holes = 2, tint = false, maxWidth } = {}) {
  const k = RENDER_SCALE;
  const { chars, code } = corruptChars(s, seed, rate);
  const repW = size * 0.86;
  const charW = (ch) => (ch === ' ' ? size * 0.3 : ART.p.textWidth(B(), ch, size)); // 공백 하나는 글꼴 폭이 0으로 나와 따로
  const widthOf = (ch) => (ch === REPLACEMENT ? repW : charW(ch));
  const codeSize = Math.round(size * 0.72);
  const codeW = errCode ? ART.p.textWidth(B(), code, codeSize) + size * 0.4 : 0;
  let total = chars.reduce((sum, ch) => sum + widthOf(ch), 0) + codeW;
  const sc = maxWidth && total > maxWidth ? maxWidth / total : 1; // 넘치면 글자 크기를 줄인다
  const fs_ = size * sc;
  total *= sc;
  const left = x - total / 2;
  // 색 어긋남: 청록(왼쪽) → 붉은(오른쪽) → 본래 색 순서로 세 번 그린다(off는 실제 픽셀)
  for (const [dx, col] of [[-off / k, '#2fb8c0'], [off / k, '#bf1e2d'], [0, color]]) {
    let cx = left + dx;
    for (const ch of chars) {
      const w = widthOf(ch) * sc;
      if (ch === REPLACEMENT) {
        const r = fs_ * 0.42, mx = cx + w / 2;
        ART.p.poly([mx, y - r, mx + r, y, mx, y + r, mx - r, y], col);
        if (dx === 0) text('?', mx, y + fs_ * 0.02, Math.round(fs_ * 0.62), C.bg);
      } else if (ch !== ' ') {
        text(ch, cx, y, fs_, col, { align: 'left' });
      }
      cx += w;
    }
    if (errCode && dx === 0) text(code, cx + size * 0.4 * sc, y + fs_ * 0.06, Math.round(codeSize * sc), C.dim, { align: 'left' });
  }
  // 띠 밀림 · 빠진 칸(실제 픽셀)
  const rnd = seeded(seed * 9973 + s.length);
  const bx0 = Math.max(0, Math.round(left * k) - 6), bx1 = Math.min(ART.p.w, Math.round((left + total) * k) + 6);
  const by0 = Math.max(0, Math.round((y - fs_ * 0.6) * k)), by1 = Math.min(ART.p.h, Math.round((y + fs_ * 0.6) * k));
  const rowBytes = (bx1 - bx0) * 3, hh = by1 - by0;
  if (rowBytes <= 0 || hh <= 4) return;
  for (let i = 0; i < strips; i++) {
    const sy = Math.floor(rnd() * (hh - 3)), sh = 2 + Math.floor(rnd() * Math.max(1, Math.floor(hh / 7) - 1));
    const dx = (rnd() < 0.5 ? -1 : 1) * (1 + Math.floor(rnd() * shift));
    for (let yy = by0 + sy; yy < by0 + sy + sh && yy < by1; yy++) {
      const start = (yy * ART.p.w + bx0) * 3;
      const row = Buffer.from(ART.p.buf.subarray(start, start + rowBytes));
      ART.p.buf.fill(0, start, start + rowBytes);
      row.copy(ART.p.buf, start + Math.max(0, dx) * 3, Math.max(0, -dx) * 3, rowBytes - Math.max(0, dx) * 3);
      if (tint) { // 밀린 줄은 붉은/청록으로 물든다(밝은 글자 픽셀만)
        const tc = i % 2 ? [40, 220, 230] : [255, 50, 70];
        for (let j = start; j < start + rowBytes; j += 3) if (ART.p.buf[j] + ART.p.buf[j + 1] + ART.p.buf[j + 2] > 300) { ART.p.buf[j] = tc[0]; ART.p.buf[j + 1] = tc[1]; ART.p.buf[j + 2] = tc[2]; }
      }
    }
  }
  const cols = [[8, 2, 4], [180, 20, 36], [40, 200, 210]];
  for (let i = 0; i < holes; i++) {
    const hx = bx0 + Math.floor(rnd() * Math.max(1, bx1 - bx0 - 6)), hy = by0 + Math.floor(rnd() * Math.max(1, hh - 4));
    const w = 3 + Math.floor(rnd() * 3), c = cols[Math.floor(rnd() * 3)];
    for (let yy = hy; yy < hy + 2; yy++) for (let xx = hx; xx < hx + w && xx < ART.p.w; xx++) { const j = (yy * ART.p.w + xx) * 3; ART.p.buf[j] = c[0]; ART.p.buf[j + 1] = c[1]; ART.p.buf[j + 2] = c[2]; }
  }
}
// render 공통: 엔진 준비 → 그리기 → PNG. 실패하면 null(레이드.js가 글자 화면으로 대신).
// 전부 동기라 중간에 다른 처리가 끼지 않고, 호출부(레이드.js의 화면 대기열)가 한 번에 하나씩만 부른다.
// (async인 건 호출부와의 약속일 뿐 — 그리기 시간 측정에 다른 작업이 섞이지 않게 await 없이 끝낸다)
// 오염 테마 색: 화면 틀(배경·테두리·상자·제목·리본)만 붉게. 직업 아이콘(ROLE_SPRITES)·HP 바(hpColor)는 자기 색이라 그대로.
const CORRUPT_C = {
  bg: '#120507', frame: '#8a1c24', gold: '#ff3a4a', box: '#080203', card: '#1e0a0d', cardEmpty: '#3a1418',
  orange: '#ff6a5a', sub: '#f2dada', dim: '#7a5a5e', muted: '#b08a8a', hpBack: '#2e1418',
};
function corruptPost(scene, seed, heavy = false) { // heavy: 분노 — 모서리 오염이 더 크게 번지고, 가로 띠가 많이·크게 밀리고, 색 분리·블록 어긋남·주사선이 더해진다
  const rnd = seeded(seed);
  const w = ART.p.w, h = ART.p.h, buf = ART.p.buf;
  const inIcon = (x, y, bw, bh) => scene !== '모집' && scene !== '전투' ? false : ICON_KEEP.some(([kx, ky, kw, kh]) => x < kx + kw && x + bw > kx && y < ky + kh && y + bh > ky);
  const setPx = (x, y, c) => { if (x < 0 || y < 0 || x >= w || y >= h || inIcon(x, y, 1, 1)) return; const j = (y * w + x) * 3; buf[j] = c[0]; buf[j + 1] = c[1]; buf[j + 2] = c[2]; };
  // ① 가장자리 붉은 빛
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const e = Math.min(Math.min(x, w - 1 - x) / w, Math.min(y, h - 1 - y) / h);
      if (e >= 0.06) { if (x > w * 0.06 && x < w * 0.94) x = Math.floor(w * 0.94); continue; }
      const k = ((0.06 - e) / 0.06) ** 2, j = (y * w + x) * 3;
      buf[j] = Math.min(255, buf[j] + Math.round(62 * k));
    }
  }
  // ② 모서리 오염
  const src = Buffer.from(buf);
  const B6 = 6;
  for (const [cx, cy, sx, sy] of [[0, 0, 1, 1], [w, 0, -1, 1], [0, h, 1, -1], [w, h, -1, -1]]) {
    const R = (90 + Math.floor(rnd() * 31)) * (heavy ? 1.7 : 1);
    for (let by = 0; by < R; by += B6) for (let bx = 0; bx < R; bx += B6) {
      const d = Math.hypot(bx, by) / R;
      if (d > 1 || rnd() > (1 - d) ** 1.3) continue;
      const x = cx + sx * bx - (sx < 0 ? B6 : 0), y = cy + sy * by - (sy < 0 ? B6 : 0);
      if (x < 0 || y < 0 || x >= w - B6 || y >= h - B6 || inIcon(x, y, B6, B6)) continue;
      const r = rnd();
      if (r < 0.35) { // 옆 칸 내용을 끌어와 붉게
        const ox = Math.max(0, Math.min(w - B6, x + [-2, -1, 1, 2][Math.floor(rnd() * 4)] * B6));
        for (let yy = 0; yy < B6; yy++) for (let xx = 0; xx < B6; xx++) {
          const s = ((y + yy) * w + ox + xx) * 3, dIdx = ((y + yy) * w + x + xx) * 3;
          buf[dIdx] = Math.min(255, src[s] + 60); buf[dIdx + 1] = Math.round(src[s + 1] * 0.35); buf[dIdx + 2] = Math.min(255, Math.round(src[s + 2] * 0.4) + 8);
        }
      } else if (r < 0.6) { const c = [[150, 16, 30], [90, 8, 18], [220, 34, 52]][Math.floor(rnd() * 3)]; for (let yy = 0; yy < B6; yy++) for (let xx = 0; xx < B6; xx++) setPx(x + xx, y + yy, c); }
      else if (r < 0.75) { for (let yy = 0; yy < B6; yy++) for (let xx = 0; xx < B6; xx++) setPx(x + xx, y + yy, [6, 2, 4]); }
      else if (r < 0.9) { const len = B6 * (1 + Math.floor(rnd() * 3)); for (let yy = B6 / 2 - 1; yy <= B6 / 2; yy++) for (let xx = 0; xx < len; xx++) setPx(x + xx, y + yy, [255, 60, 76]); }
    }
    for (let i = 0; i < (heavy ? 9 : 4); i++) { // 테두리를 따라 흐르는 세로 줄기
      const x = cx + sx * (4 + Math.floor(rnd() * (R / 2 - 4))), L = Math.floor(R / 2 + rnd() * (R / 2 + 40));
      for (let tt = 0; tt < L; tt += 2) if (rnd() < 0.85) setPx(x, cy + sy * tt - (sy < 0 ? 1 : 0), rnd() < 0.85 ? [255, 46, 64] : [255, 200, 205]);
    }
  }
  // ③ 붉은 잡음 점
  for (let i = 0, nn = heavy ? 170 : 35; i < nn; i++) {
    const x = Math.floor(rnd() * (w - 2)), y = Math.floor(rnd() * (h - 2)), c = rnd() < 0.5 ? [200, 30, 45] : [120, 14, 24];
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) setPx(x + dx, y + dy, c);
  }
  // ④ 약한 가로 띠 밀림 5줄(글자 줄은 피함)
  const safe = BAND_SAFE[scene] ?? [];
  let n = 0;
  for (let tries = 0, want = heavy ? 15 : 5; n < want && tries < 900; tries++) {
    const y0 = Math.floor(rnd() * (h - 12)), hh = heavy ? 2 + Math.floor(rnd() * 7) : 2 + Math.floor(rnd() * 3);
    if (safe.some(([a, b]) => (a <= y0 && y0 <= b) || (a <= y0 + hh && y0 + hh <= b))) continue;
    const dx = (rnd() < 0.5 ? -1 : 1) * (heavy ? 10 + Math.floor(rnd() * 31) : 4 + Math.floor(rnd() * 7)), rowBytes = w * 3;
    for (let yy = y0; yy < y0 + hh; yy++) {
      const start = yy * rowBytes, row = Buffer.from(buf.subarray(start, start + rowBytes));
      row.copy(buf, start + Math.max(0, dx) * 3, Math.max(0, -dx) * 3, rowBytes - Math.max(0, dx) * 3);
    }
    n++;
  }
  if (!heavy) return;
  // ⑤ 분노 전용: 띠마다 붉은 채널만 따로 밀어 색이 갈라지게 · 블록이 통째로 어긋나 겹치게 · 주사선
  const rowBytes = w * 3;
  for (let i = 0, k = 0, tries = 0; k < 8 && tries < 400; tries++) {
    const y0 = Math.floor(rnd() * (h - 16)), hh = 3 + Math.floor(rnd() * 9);
    if (safe.some(([a, b]) => (a <= y0 && y0 <= b) || (a <= y0 + hh && y0 + hh <= b))) continue;
    k++;
    const d = (rnd() < 0.5 ? -1 : 1) * (6 + Math.floor(rnd() * 14));
    for (let yy = y0; yy < y0 + hh; yy++) {
      const start = yy * rowBytes, row = Buffer.from(buf.subarray(start, start + rowBytes));
      for (let x = 0; x < w; x++) { const sx = Math.max(0, Math.min(w - 1, x - d)); buf[start + x * 3] = row[sx * 3]; }
    }
  }
  for (let i = 0, k = 0, tries = 0; k < 6 && tries < 300; tries++) { // 직사각 블록을 옆으로 옮겨 붙이고 붉게 물들인다
    const bw = 40 + Math.floor(rnd() * 90), bh = 10 + Math.floor(rnd() * 30);
    const x0 = Math.floor(rnd() * (w - bw - 60)) + 30, y0 = Math.floor(rnd() * (h - bh - 10)) + 5;
    if (inIcon(x0, y0, bw + 60, bh) || safe.some(([a, b]) => (a <= y0 && y0 <= b) || (a <= y0 + bh && y0 + bh <= b))) continue;
    k++;
    const mv = (rnd() < 0.5 ? -1 : 1) * (14 + Math.floor(rnd() * 40)), blk = [];
    for (let yy = 0; yy < bh; yy++) blk.push(Buffer.from(buf.subarray(((y0 + yy) * w + x0) * 3, ((y0 + yy) * w + x0 + bw) * 3)));
    blk.forEach((row, yy) => { for (let xx = 0; xx < bw; xx++) { const x = x0 + mv + xx; if (x < 0 || x >= w) continue; const j = ((y0 + yy) * w + x) * 3; buf[j] = Math.min(255, row[xx * 3] + 70); buf[j + 1] = Math.round(row[xx * 3 + 1] * 0.5); buf[j + 2] = Math.round(row[xx * 3 + 2] * 0.5); } });
  }
  for (let y = 0; y < h; y += 4) { // 주사선: 4줄마다 한 줄을 어둡게(아이콘 칸 제외)
    if (safe.some(([a, b]) => a <= y && y <= b)) continue;
    for (let x = 0; x < w; x++) { if (inIcon(x, y, 1, 1)) continue; const j = (y * w + x) * 3; buf[j] = Math.round(buf[j] * 0.78); buf[j + 1] = Math.round(buf[j + 1] * 0.78); buf[j + 2] = Math.round(buf[j + 2] * 0.78); }
  }
}
// ── ??? 기술 연출: 그려 넣는 대신 '화면 자체가 깨지는' 글리치 후처리 ──
function skillGlitch(ctx, seed) {
  const rnd = seeded(seed), w = ART.p.w, h = ART.p.h, buf = ART.p.buf, S = RENDER_SCALE;
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const px = (v) => Math.round(v * S);
  const clampX = (x) => Math.max(0, Math.min(w, x)), clampY = (y) => Math.max(0, Math.min(h, y));
  const saved = ICON_KEEP.map(([x, y, kw, kh]) => { const rows = []; for (let yy = y; yy < Math.min(h, y + kh); yy++) rows.push(Buffer.from(buf.subarray((yy * w + x) * 3, (yy * w + Math.min(w, x + kw)) * 3))); return rows; });
  const grab = (x0, y0, x1, y1) => { x0 = clampX(x0); x1 = clampX(x1); y0 = clampY(y0); y1 = clampY(y1); const rows = []; for (let y = y0; y < y1; y++) rows.push(Buffer.from(buf.subarray((y * w + x0) * 3, (y * w + x1) * 3))); return { x0, y0, x1, y1, rows }; };
  // 가로 띠를 dx 만큼 밀기(밀려 나간 만큼은 반대편에서 돌아 들어옴)
  const shiftRows = (x0, y0, x1, y1, dx) => {
    const g = grab(x0, y0, x1, y1), n = g.x1 - g.x0; if (n <= 0) return;
    g.rows.forEach((row, k) => { const y = g.y0 + k; for (let i = 0; i < n; i++) { const s = (((i - dx) % n) + n) % n; const d = (y * w + g.x0 + i) * 3; buf[d] = row[s * 3]; buf[d + 1] = row[s * 3 + 1]; buf[d + 2] = row[s * 3 + 2]; } });
  };
  // 색 채널 어긋남: 붉은 채널은 왼쪽, 푸른 채널은 오른쪽으로
  const splitRgb = (x0, y0, x1, y1, off) => {
    const g = grab(x0, y0, x1, y1), n = g.x1 - g.x0;
    g.rows.forEach((row, k) => { const y = g.y0 + k; for (let i = 0; i < n; i++) { const d = (y * w + g.x0 + i) * 3; buf[d] = row[Math.min(n - 1, i + off) * 3]; buf[d + 2] = row[Math.max(0, i - off) * 3 + 2]; } });
  };
  // 잔상: 영역을 (dx,dy) 만큼 옮겨 tint 색으로 밝은 부분만 겹친다
  const ghost = (x0, y0, x1, y1, dx, dy, a, tint) => {
    const g = grab(x0, y0, x1, y1), n = g.x1 - g.x0;
    for (let k = 0; k < g.rows.length; k++) for (let i = 0; i < n; i++) {
      const sx = i - dx, sy = k - dy; if (sx < 0 || sx >= n || sy < 0 || sy >= g.rows.length) continue;
      const s = g.rows[sy], lum = Math.max(s[sx * 3], s[sx * 3 + 1], s[sx * 3 + 2]); if (lum < 70) continue;
      const d = ((g.y0 + k) * w + g.x0 + i) * 3;
      for (let c = 0; c < 3; c++) buf[d + c] = Math.max(buf[d + c], Math.round(lum * a * tint[c] / 255));
    }
  };
  // 픽셀화(블록 평균)
  const pixelate = (x0, y0, x1, y1, sz) => {
    x0 = clampX(x0); x1 = clampX(x1); y0 = clampY(y0); y1 = clampY(y1);
    for (let by = y0; by < y1; by += sz) for (let bx = x0; bx < x1; bx += sz) {
      const ex = Math.min(x1, bx + sz), ey = Math.min(y1, by + sz); let r = 0, g2 = 0, b = 0, c = 0;
      for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) { const i = (y * w + x) * 3; r += buf[i]; g2 += buf[i + 1]; b += buf[i + 2]; c++; }
      r = Math.round(r / c); g2 = Math.round(g2 / c); b = Math.round(b / c);
      for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) { const i = (y * w + x) * 3; buf[i] = r; buf[i + 1] = g2; buf[i + 2] = b; }
    }
  };
  // 블록 뒤섞임: 같은 영역 안 다른 곳의 조각을 복사해 붙인다(붉게 물들여)
  const swapBlocks = (x0, y0, x1, y1, n, bw, bh) => {
    const g = grab(x0, y0, x1, y1), gw = g.x1 - g.x0, gh = g.rows.length; if (gw <= bw || gh <= bh) return;
    for (let t = 0; t < n; t++) {
      const sx = ri(0, gw - bw), sy = ri(0, gh - bh), dx = ri(0, gw - bw), dy = ri(0, gh - bh), red = rnd() < 0.6;
      for (let yy = 0; yy < bh; yy++) for (let xx = 0; xx < bw; xx++) {
        const s = g.rows[sy + yy], d = ((g.y0 + dy + yy) * w + g.x0 + dx + xx) * 3, si = (sx + xx) * 3;
        buf[d] = red ? Math.min(255, s[si] + 70) : s[si]; buf[d + 1] = red ? Math.round(s[si + 1] * 0.3) : s[si + 1]; buf[d + 2] = red ? Math.round(s[si + 2] * 0.35) : s[si + 2];
      }
    }
  };
  // 한 점을 옆으로 끌어 늘린 자국(멈춘 픽셀)
  const smearH = (y, x0, len, dir) => {
    const i0 = (y * w + x0) * 3, c = [buf[i0], buf[i0 + 1], buf[i0 + 2]];
    for (let k = 1; k <= len; k++) { const x = x0 + dir * k; if (x < 0 || x >= w) break; const a = 0.85 * (1 - k / len), d = (y * w + x) * 3; for (let q = 0; q < 3; q++) buf[d + q] = Math.round(buf[d + q] * (1 - a) + c[q] * a); }
  };
  const staticNoise = (x0, y0, x1, y1, dens) => {
    for (let y = clampY(y0); y < clampY(y1); y++) for (let x = clampX(x0); x < clampX(x1); x++) { if (rnd() > dens) continue; const v = rnd(), d = (y * w + x) * 3; buf[d] = v < 0.5 ? 255 : 30; buf[d + 1] = v < 0.5 ? 58 : 6; buf[d + 2] = v < 0.5 ? 74 : 14; }
  };
  const fill = (x0, y0, x1, y1, c) => { for (let y = clampY(y0); y < clampY(y1); y++) for (let x = clampX(x0); x < clampX(x1); x++) { const d = (y * w + x) * 3; buf[d] = c[0]; buf[d + 1] = c[1]; buf[d + 2] = c[2]; } };
  const gtxt = (s2, x, y, size, color) => { text(s2, x + 2, y + 1, size, '#2ad0d8'); text(s2, x - 1, y, size, '#ff3a4a'); text(s2, x, y, size, color); }; // 어긋난 색 그림자 글자
  const mon = { x0: px(ctx.mx - 150), x1: px(ctx.mx + 150), y0: px(ctx.my - 84), y1: px(ctx.my + 104) };
  const bandRows = (x0, y0, x1, y1, n, maxH, maxDx) => { for (let i = 0; i < n; i++) { const hh = ri(2, maxH), yy = ri(y0, Math.max(y0, y1 - hh)); shiftRows(x0, yy, x1, yy + hh, (rnd() < 0.5 ? -1 : 1) * ri(6, maxDx)); } };
  const tgts = ctx.targets;

  if (ctx.fx === 'crash') {
    // 데이터 크래시: 몬스터·파티 줄이 찢겨 어긋나고, 조각이 엉뚱한 곳에 붙고, 맞은 카드는 테두리가 두 겹으로 갈라진다
    bandRows(mon.x0, mon.y0, mon.x1, mon.y1, 5, 9, 34);
    splitRgb(mon.x0, mon.y0, mon.x1, mon.y1, 4);
    bandRows(0, px(CARD_Y), w, px(CARD_Y + CARD_H), 9, 12, 46);
    swapBlocks(0, px(CARD_Y), w, px(CARD_Y + CARD_H), 8, px(44), px(20));
    swapBlocks(mon.x0, mon.y0, mon.x1, mon.y1, 4, px(30), px(16));
    splitRgb(0, px(CARD_Y), w, px(CARD_Y + CARD_H), 3);
    for (const t of tgts) {
      ART.p.strokeRoundRect(t.x + 7, t.y + 3, t.w - 8, t.h, 10, 2, '#2ad0d8');
      ART.p.strokeRoundRect(t.x - 5, t.y - 3, t.w, t.h, 10, 2, '#ff3a4a');
      gtxt(['0x7F3A', '0xC0DE', '0xBAD1', '0xDEAD'][ri(0, 3)], t.x + t.w - 46, t.y + t.h - 18, 14, '#ffb0b8');
    }
  } else if (ctx.fx === 'overclock') {
    // 오버클록: 처리가 빨라져 몬스터가 잔상을 끌고 다니고(프레임 겹침), 옆으로 번지며, 줄마다 박자가 어긋난다
    for (const [dx, a] of [[-px(34), 0.28], [-px(18), 0.45], [px(18), 0.45], [px(34), 0.28]]) ghost(mon.x0, mon.y0, mon.x1, mon.y1, dx, 0, a, [255, 40, 56]);
    for (let y = mon.y0; y < mon.y1; y += 3) if ((y >> 1) % 3 === 0) shiftRows(mon.x0, y, mon.x1, y + 1, ri(-6, 6));
    for (let i = 0; i < 14; i++) { const y = ri(mon.y0 + px(10), mon.y1 - px(10)); smearH(y, mon.x1 - px(52), ri(px(30), px(110)), 1); smearH(y, mon.x0 + px(52), ri(px(30), px(110)), -1); }
    splitRgb(mon.x0 - px(20), mon.y0, mon.x1 + px(20), mon.y1, 3);
    gtxt('CLK ▲ 150%', ctx.mx - 215, ctx.my - 40, 17, '#ff6a78');
  } else if (ctx.fx === 'deadeye') {
    // 데드아이: 표적 카드에 끊긴 조준 고리(색 어긋난 복사본) + LOCK
    for (const t of tgts) {
      const x1 = t.x + t.w / 2, y1 = t.y + 86;
      // 끊긴 조준 고리: 조각난 호 네 개 + 어긋난 복사본(아이콘 바깥쪽)
      for (let a = 0; a < 4; a++) {
        const a0 = a * Math.PI / 2 + 0.25 + rnd() * 0.2;
        for (const [off, c] of [[0, '#ff3a4a'], [5, '#2ad0d8']]) { const pts = []; for (let q = 0; q <= 8; q++) { const an = a0 + q * 0.1; pts.push([x1 + off + Math.cos(an) * 62, y1 + Math.sin(an) * 62]); } for (let q = 0; q < 8; q++) ART.p.line(pts[q][0], pts[q][1], pts[q + 1][0], pts[q + 1][1], 4, c); }
      }
      gtxt('LOCK', x1, t.y + 36, 16, '#ff6a78');
    }
  } else if (ctx.fx === 'vuln') {
    // 취약점 분석: 화면 위로 16진 덤프가 흘러가고, 스캔선이 훑은 자리가 어긋나며, 카드엔 '발견된 구멍'이 픽셀 조각으로 생긴다
    for (let row = 0; row < 7; row++) { let line = ''; for (let k = 0; k < 14; k++) line += ('0' + ri(0, 255).toString(16)).slice(-2).toUpperCase() + ' '; text(line, ctx.mx, ctx.my - 100 + row * 22 + (row % 2) * 4, 13, row % 3 === 0 ? '#c81e2d' : '#5a0812'); }
    const sy = px(CARD_Y - 12 + ri(0, 40));
    shiftRows(0, sy, w, sy + px(14), ri(px(14), px(26))); splitRgb(0, sy, w, sy + px(14), 4);
    fill(0, sy + px(14), w, sy + px(16), [255, 58, 74]);
    bandRows(0, sy + px(16), w, px(CARD_Y + CARD_H), 5, 6, 18);
    for (const t of tgts) { pixelate(px(t.x + 4), px(t.y + 4), px(t.x + t.w - 4), px(t.y + 44), px(10)); for (let k = 0; k < 7; k++) { const bx = t.x + 10 + ri(0, t.w - 40), by = t.y + 46 + ri(0, t.h - 70); ART.p.rect(bx, by, 10, 10, k % 2 ? '#ff3a4a' : '#0d0406'); ART.p.rect(bx + 3, by + 3, 4, 4, '#ff3a4a'); } gtxt('0xBUG', t.x + t.w - 40, t.y + 26, 13, '#ffb0b8'); }
  } else if (ctx.fx === 'killnine') {
    // kill -9: 표적 카드가 꺼지는 화면처럼 위아래가 새까맣게 접히고(정적 노이즈) 한 줄만 남아 번쩍, 터미널 문구
    for (const t of tgts) {
      for (const [a0, a1] of [[t.y + 4, t.y + 44], [t.y + 128, t.y + t.h - 4]]) { fill(px(t.x + 4), px(a0), px(t.x + t.w - 4), px(a1), [6, 2, 5]); staticNoise(px(t.x + 4), px(a0), px(t.x + t.w - 4), px(a1), 0.16); }
      const ly = t.y + 86;
      ART.p.rect(t.x + 6, ly - 3, t.w - 12, 6, '#ff3a4a'); ART.p.rect(t.x + 6, ly - 1, t.w - 12, 2, '#ffffff');
      smearH(px(ly), px(t.x + 6), px(70), -1); smearH(px(ly), px(t.x + t.w - 6), px(70), 1);
      text('> kill -9 ' + (1000 + ri(0, 8999)), t.x + t.w / 2, t.y + 28, 15, '#ff6a78');
      text('Killed', t.x + t.w / 2, t.y + t.h - 28, 22, '#ff3a4a'); ART.p.rect(t.x + t.w / 2 + 40, t.y + t.h - 46, 10, 20, '#ff3a4a');
      splitRgb(px(t.x), px(t.y), px(t.x + t.w), px(t.y + t.h), 3);
    }
  } else if (ctx.fx === 'gateway') {
    // 블랙월 게이트웨이: 화면 전체가 세로 조각으로 갈라져 위아래로 어긋나고, 새까만 공허 사각형이 뚫리며 붉은 선이 간다
    const full = grab(0, 0, w, h);
    let x = 0; while (x < w) {
      const cw = ri(px(20), px(70)), dy = ri(-px(26), px(26));
      if (rnd() < 0.75) for (let i = x; i < Math.min(w, x + cw); i++) for (let y = 0; y < h; y++) { const sy = y - dy; const d = (y * w + i) * 3; if (sy < 0 || sy >= h) { buf[d] = 6; buf[d + 1] = 2; buf[d + 2] = 5; continue; } const s = full.rows[sy]; buf[d] = s[i * 3]; buf[d + 1] = s[i * 3 + 1]; buf[d + 2] = s[i * 3 + 2]; }
      x += cw;
    }
    splitRgb(0, 0, w, h, 6);
    bandRows(0, 0, w, h, 8, 8, 60);
    for (let i = 0; i < 5; i++) { const vw = ri(px(70), px(220)), vh = ri(px(24), px(80)), vx = ri(0, w - vw), vy = ri(px(110), h - vh - px(10)); fill(vx, vy, vx + vw, vy + vh, [3, 1, 3]); fill(vx, vy, vx + vw, vy + 2, [255, 58, 74]); fill(vx, vy + vh - 2, vx + vw, vy + vh, [150, 16, 30]); staticNoise(vx, vy, vx + vw, vy + vh, 0.05); }
    gtxt('▓ BLACKWALL GATEWAY ▓', ctx.mx, ctx.my + 138, 26, '#ff6a78');
  }
  // 아이콘 칸 되돌리기
  ICON_KEEP.forEach(([x, y, kw, kh], i) => saved[i].forEach((row, k) => row.copy(buf, ((y + k) * w + x) * 3)));
}

  return {
    glitchText, CORRUPT_C, corruptPost, skillGlitch,
  };
}

module.exports = { corrupt: createArt };
