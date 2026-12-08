// 연출.js — 흉성 전용 그림 연출 — 습격(하늘·연기·착지·섬광)·기술 연출·용기 침식 표시.
// 예전에는 handlers/레이드/그림.js 안에 섞여 있었다. 그림.js 가 처음 쓸 때 이 함수에 자기 그리기 도구(ART)를 넘겨 한 번 만든다.
// 그리는 중 바뀌는 상태(p, energyTick, heungTargets)는 그림.js 에 있어서 ART.이름 으로 읽고 쓴다.
// 그림.js 는 findMonsterExport('연출', 'energy') 로 찾는다.

function createArt(ART) {
  const {
    path, W, H, R, FX_BOX, seedRng, SKY_BOX, cellPaint,
    hash2, skyBolt, calmStyle, heatGlow, btext, dot, haze, ALL_BOX,
    ringDots, pxBolt, pxGlow, pxSmoke, pxStar, pxRing, SMOKE_RED,
  } = ART;

// 습격 예고(선택 화면): 알 수 없는 큰 불덩이가 하늘(오른쪽 위)에서 몬스터 쪽으로 곧장 내려온다.
// 머리는 어두운 핵 + 붉은 테두리 + 둘레의 용뢰, 꼬리는 줄무늬 진 붉은 에너지에서 잿빛 연기로 흐려지며 칸 밖 위쪽으로 길게 이어진다.
function ambushSky(cx, cy) {
  const seed = ++ART.energyTick, rnd = seedRng(seed), G = 5, K = 0.84; // K: 혜성 전체 크기 배율(사용자 요청: 구도는 그대로, 크기만 줄임)
  const hx = cx + 188, hy = cy - 92;           // 머리: 몬스터 칸 오른쪽 위(칸 안), 꼬리는 칸 밖 하늘에서 시작한다
  const sx = hx + 330, sy = -90;               // 꼬리 시작(화면 밖 오른쪽 위)
  const dx = hx - sx, dy = hy - sy, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
  haze(hx, hy, 76 * K, '#ff3a2a', 0.24); // 바깥 음영 테두리(번짐)

  cellPaint(G, (x, y) => {
    const rx = x - sx, ry = y - sy, t = (rx * ux + ry * uy) / L; // 0 = 꼬리 끝, 1 = 머리
    if (t < 0 || t > 1.02) return null;
    const d = Math.abs(rx * -uy + ry * ux);
    const w = (12 + 50 * (1 - t)) * K * 1.35; // 머리에서 멀수록 꼬리가 넓어진다(꼬리만 1.35배 — 사용자 요청)
    const streak = 0.78 + 0.22 * Math.sin(d * 0.42 + t * 22 + hash2(Math.floor(x / G), Math.floor(y / G)) * 2);
    const k = d / (w * streak), n = hash2(Math.floor(x / G), Math.floor(y / G), seed % 7);
    if (k < 0.2) return '#fff0ea';
    if (k < 0.4) return '#ffa090';
    if (k < 0.65) return t > 0.55 ? '#e8203a' : (n < 0.75 ? '#e8203a' : '#a3141a');
    if (k < 0.9) return n < 0.8 ? '#8a1228' : '#5a0f18';
    if (k < 1.35 && n < 0.5 * (1.35 - k) / 0.45 + 0.1) return n < 0.25 ? '#6a6068' : '#3a3036'; // 잿빛 연기
    return null;
  }, SKY_BOX);
  // 머리: 둥근 불덩이(어두운 핵 + 붉은 테두리 + 밝은 안쪽 반사) — 둘레의 용뢰 스파크는 사용자 요청으로 뺐다
  haze(hx, hy, 58 * K, '#ff5a3a', 0.55); // 안쪽 음영 테두리
  const R = Math.round(40 * K), ST = 3;
  for (let y = -R; y <= R; y += ST) for (let x = -R; x <= R; x += ST) {
    const r = Math.hypot(x, y); if (r > R) continue;
    const lit = (-x * 0.55 - y * 0.8) / R;
    ART.p.rect(hx + x - 1, hy + y - 1, ST, ST, r > R - 5 ? '#ffb090' : r > R - 10 ? '#e8203a' : lit > 0.45 ? '#6a2a30' : lit > 0 ? '#3a161c' : '#1a0a0e');
  }
  for (const [a, b] of [[-7, -6], [6, 2], [-1, 9], [11, -8]]) ART.p.rect(hx + a, hy + b, 4, 4, '#ff5a4a'); // 핵 표면의 갈라진 붉은 빛
  // 머리 앞쪽으로 날리는 불똥과 부서진 파편
  for (let i = 0; i < 16; i++) { const px = hx - 24 - rnd() * 170, py = hy + (rnd() - 0.3) * 80; if (px > 0 && px < W && py > 0 && py < SKY_BOX.y1) dot(px, py, 3 + rnd() * 3, i % 3 ? '#ff7a5a' : '#ffd0c8'); }
  // 몬스터 칸 가장자리가 붉게 달아오른다
  for (const x of [FX_BOX.x0 - 6, FX_BOX.x1 + 2]) ART.p.roundRect(x, FX_BOX.y0 - 4, 4, FX_BOX.y1 - FX_BOX.y0 + 8, 2, '#ff3a2a', 0.45); // 칸 양쪽 가장자리가 붉게
}

// 습격 착지 연기: 위로 솟은 먼지가 몬스터 칸 위쪽의 이름·HP 바까지 살짝 덮는다. thick=true 면 덮인 순간, false 면 걷히며 남은 옅은 연기.
function ambushSmoke(stage) {
  const rnd = seedRng(777); // 모든 단계가 같은 덩어리 배치를 쓰게 고정
  const G = 5, ex = W / 2, ey = 200; // 폭발 위치(연기를 아래에서 비춘다)
  const puffs = [];
  const layer = (n, rMin, rMax, yMin, yMax, layerId) => { for (let i = 0; i < n; i++) puffs.push({ x: -20 + rnd() * (W + 40), y: yMin + rnd() * (yMax - yMin), r: rMin + rnd() * (rMax - rMin), L: layerId, k: rnd() }); };
  layer(14, 70, 110, 10, 100, 0);   // 뒤: 큰 어두운 덩이(헤더 전체를 빈틈없이 덮는 바탕)
  layer(16, 46, 78, 20, 126, 1);    // 중간
  layer(18, 26, 54, 34, 150, 2);    // 앞: 작은 덩이(아래쪽 가장자리가 울퉁불퉁하게 말림)
  for (let x = 0; x <= W; x += 60) puffs.push({ x, y: 56, r: 64, L: 0, k: 0.5 }); // 빈틈 방지용 바탕
  if (stage >= 3) { // 잔잔: 몇 군데에만 옅게
    // 잔잔 단계: 헤더 쪽엔 연기를 남기지 않는다(이름·HP가 깨끗이 보이게)
    return;
  }
  const lift = stage === 2 ? 24 : 0;     // 2단계: 연기가 위로 말려 올라가며
  const rs = stage === 2 ? 0.58 : 1;     // 덩이가 작아져 사이가 벌어지며 흩어진다(헤더가 비쳐 보이기 시작) — 점 노이즈 대신 덩이 모양 그대로 줄어든다
  const keep = 1;
  const owner = (x, y) => { let best = null; for (const q of puffs) { if ((x - q.x) ** 2 + (y + lift - q.y) ** 2 <= (q.r * rs) ** 2 && (!best || q.L > best.L || (q.L === best.L && q.k > best.k))) best = q; } return best; };
  cellPaint(G, (x, y) => {
    const q = owner(x, y); if (!q) return null;
    const n = hash2(Math.floor(x / G), Math.floor(y / G), 41);
    if (n > keep) return null; // 흩어지는 단계의 빈틈
    const edge = !owner(x - G * 1.5, y) || !owner(x + G * 1.5, y) || !owner(x, y - G * 1.5) || !owner(x, y + G * 1.5);
    const heat = Math.max(0, 1 - Math.hypot(x - ex, y - ey) / 520) * (stage === 2 ? 0.5 : 1); // 폭발에 가까울수록 붉게 달궈짐(흩어질수록 식는다)
    const ny = (y + lift - q.y) / (q.r * rs), nx = (x - q.x) / (q.r * rs);
    const lit = ny * 0.75 - nx * 0.15 + (q.L - 1) * 0.12 + (n - 0.5) * 0.25;
    if (edge && q.L < 2) return n < 0.5 ? '#241a16' : '#30241e';
    if (lit > 0.55) return heat > 0.35 ? (n < 0.5 ? '#d88050' : '#c26a3e') : '#9a8068';
    if (lit > 0.2) return heat > 0.3 ? '#a45a38' : (n < 0.3 ? '#7a6252' : '#6a5446');
    if (lit > -0.2) return n < 0.35 ? '#56443a' : '#4a3a32';
    return n < 0.4 ? '#382c26' : '#2e241f';
  }, { x0: 0, y0: 0, x1: W, y1: 214 });
}

// 습격 착지(턴 결과 화면) — 참고 영상(발파루크 습격)처럼: 화면 전체가 붉게 번쩍이고 충돌 지점에 하얀 핵의 뾰족한 폭발이 터진다.
// 몬스터 뒤(back)에는 옅은 열기만, 번쩍임은 그림을 다 그린 뒤 맨 위에 덮는다(ambushFlash).
function ambushImpact(cx, cy, layer) {
  if (layer === 'back' && (process.env.CALM_STYLE ?? 'BC') === '0') heatGlow(cx, cy + 30, 124);
}
// stage 0: 충돌 순간(화면 전체가 붉고 폭발이 가장 크다) → 1: 폭발이 작아지고 식음 → 2: 폭발은 사라지고 불씨만 → 3: 붉은 기운이 옅게 남음
function ambushFlash(stage, cx, cy) {
  const rnd = seedRng(ART.energyTick + 3), ex = cx, ey = cy + 22;
  const tint = [0.22, 0.15, 0.1, 0.07][stage] ?? 0.07, vig = [0.07, 0.045, 0.025, 0.012][stage] ?? 0.012;
  ART.p.roundRect(0, 0, W, H, 0, '#ff1a14', tint); // 붉은 번쩍임: 전체에 깔고, 가장자리일수록 더 진하게(비네팅)
  for (let k = 0; k < 6; k++) {
    const t = 110 - k * 17, sd = 150 - k * 24;
    ART.p.roundRect(0, 0, W, t, 0, '#8a0000', vig); ART.p.roundRect(0, H - t, W, t, 0, '#8a0000', vig);
    ART.p.roundRect(0, 0, sd, H, 0, '#8a0000', vig); ART.p.roundRect(W - sd, 0, sd, H, 0, '#8a0000', vig);
  }
  const S = stage === 0 ? 1 : stage === 1 ? 0.5 : 0; // 폭발 크기 배율
  if (S > 0) {
    haze(ex, ey, 190 * S, '#ffb060', 0.18); haze(ex, ey, 120 * S, stage === 0 ? '#fff0b0' : '#ffa060', 0.22); // 폭발 둘레 열기 번짐
    // 폭발 본체: 뾰족한 별 모양을 4px 도트로 칠해 질감(디더링)·겹겹의 색을 낸다. 1단계는 작고 식은(붉은 쪽) 색
    const N = 14, lens = Array.from({ length: N }, () => 0.62 + rnd() * 0.5), cool = stage === 1 ? 0.28 : 0; // cool: 안쪽 색을 한 단계씩 식힌다
    cellPaint(4, (x, y) => {
      const dx = x - ex, dy = (y - ey) / 0.62, r = Math.hypot(dx, dy); if (r > 290 * S) return null;
      let th = Math.atan2(dy, dx); if (th < 0) th += Math.PI * 2;
      const seg = th / (Math.PI * 2) * N, i0 = Math.floor(seg) % N, i1 = (i0 + 1) % N, f = seg - Math.floor(seg);
      const spike = (lens[i0] * (1 - f) + lens[i1] * f) * (0.46 + 0.54 * Math.abs(Math.cos(f * Math.PI)));
      const L = 250 * S * spike * (0.94 + 0.12 * hash2(Math.floor(x / 4), Math.floor(y / 4), 31));
      if (r > L) return null;
      const k = Math.min(0.999, r / L + cool), n = hash2(Math.floor(x / 4), Math.floor(y / 4), 32);
      if (k < 0.1) return '#ffffff';
      if (k < 0.26) return n < 0.8 ? '#fffbe8' : '#ffe9a8';
      if (k < 0.46) return n < 0.7 ? '#ffd35a' : '#ffa83a';
      if (k < 0.7) return n < 0.65 ? '#ff7a2a' : n < 0.9 ? '#ff5a24' : '#e8381c';
      return n < 0.5 ? '#e8201a' : n < 0.85 ? '#b8140f' : '#7a0c0c';
    }, { x0: Math.max(0, ex - 300 * S), y0: Math.max(0, ey - 190 * S), x1: Math.min(W, ex + 300 * S), y1: Math.min(H, ey + 190 * S) });
    // 광선(0단계에서 가장 길고 1단계에선 짧게)
    for (const [x1, y1, w] of [[-470, -70, 7], [470, -70, 7], [-430, 46, 6], [430, 46, 6], [-250, -150, 6], [250, -150, 6], [0, -180, 6], [-180, 110, 4], [180, 110, 4]]) {
      ART.p.line(ex, ey, ex + x1 * 0.5 * S, ey + y1 * 0.5 * S, Math.max(2, w * S), '#fff0c8'); ART.p.line(ex + x1 * 0.5 * S, ey + y1 * 0.5 * S, ex + x1 * S, ey + y1 * S, Math.max(1, (w - 4) * S), '#ffd890');
    }
    if (stage === 0) for (const [x1, y1] of [[-330, -20], [330, -20], [-140, -120], [140, -120], [-300, 90], [300, 90]]) ART.p.line(ex, ey, ex + x1, ey + y1, 4, '#a80f0a');
    // 충격파 고리: 충돌 지점에서 퍼지는 밝은 타원(0단계 세 겹 → 1단계 더 넓고 흐린 한 겹)
    const rings = stage === 0 ? [[330, 70, '#ffe2a0', 5], [230, 50, '#ffffff', 4], [430, 92, '#ff9a5a', 4]] : [[440, 96, '#a85a3a', 3]];
    for (const [rx, ry, c, w] of rings) for (let a = 0; a < 180; a++) { const t = (a / 180) * Math.PI * 2; dot(ex + Math.cos(t) * rx, ey + 50 + Math.sin(t) * ry, w, c); }
    // 불꽃 입자·파편(1단계에선 적게, 아래로 가라앉으며 어두워짐)
    const sparks = stage === 0 ? 70 : 34;
    for (let i = 0; i < sparks; i++) {
      const t = rnd() * Math.PI * 2, d = (90 + rnd() * 380) * (stage === 0 ? 1 : 0.8), sz = 3 + Math.floor(rnd() * 4), px = ex + Math.cos(t) * d, py = ey + Math.sin(t) * d * 0.6 + (stage === 0 ? 0 : 24);
      const c = stage === 0 ? (d < 200 ? (i % 2 ? '#fffbe8' : '#ffe080') : d < 320 ? (i % 2 ? '#ff9a3a' : '#ffb85a') : (i % 2 ? '#e8301a' : '#ff6a2a')) : (i % 2 ? '#e8602a' : '#b8301a');
      if (stage === 0) ART.p.line(ex + Math.cos(t) * (d - 22 - sz * 2), ey + Math.sin(t) * (d - 22 - sz * 2) * 0.6, px, py, Math.max(1, sz - 2), c);
      ART.p.rect(px - sz / 2, py - sz / 2, sz, sz, c);
    }
    for (let i = 0; i < 14; i++) {
      const t = rnd() * Math.PI * 2, d = 130 + rnd() * 300, sz = 8 + Math.floor(rnd() * 3) * 5, px = ex + Math.cos(t) * d, py = ey + Math.sin(t) * d * 0.55 - 14 + (stage === 0 ? 0 : 40);
      ART.p.rect(px - sz / 2, py - sz / 2, sz, sz, '#2a1210'); ART.p.rect(px - sz / 2, py - sz / 2, sz / 2, sz / 2, '#7a3a2a');
    }
  } else {
    // 2·3단계: 폭발은 사라지고 열기와 가라앉는 불씨만 남는다
    calmStyle(process.env.CALM_STYLE ?? 'BC', cx, cy, stage); // 땅 위로 잔잔히 깔리는 연기
    if (stage === 2) heatGlow(ex, ey, 130);
    const embers = stage === 2 ? 34 : 18;
    for (let i = 0; i < embers; i++) { const px = ex + (rnd() - 0.5) * 560, py = ey + 20 - rnd() * (stage === 2 ? 170 : 120); dot(px, py, 3 + rnd() * 3, i % 2 ? '#ff7a3a' : '#ffd080'); }
  }
}

// 기존 몬스터처럼 기술마다 몬스터 쪽 연출(monsterFx), 맞은 카드 이펙트(hitFx), 상태 배지를 따로 둔다. 색은 용뢰(검붉은 심 · 붉은 줄기 · 하얀 속).
const HEUNG_FX = ['thump', 'chain', 'erode', 'lightning', 'release', 'comet'];
function redBolt(x0, y0, x1, y1, rnd, w = 5) { skyBolt(x0, y0, x1, y1, rnd, w, ALL_BOX); }
function heungMonsterFx(move, cx, cy, layer) {
  const rnd = seedRng(++ART.energyTick * 3 + 7), front = layer === 'front', back = layer === 'back';
  if (move === 'thump' && front) { // 용뢰 치기: 용뢰를 온몸에 두르고 파티 쪽으로 몸통 박치기, 앞에 충격 별
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + 0.3; pxBolt(cx + Math.cos(a) * 66, cy + Math.sin(a) * 58, cx + Math.cos(a) * 112, cy + Math.sin(a) * 100, rnd, 1, 18); }
    for (const dx of [-60, -30, 30, 60]) pxBolt(cx + dx, cy - 70, cx + dx * 0.8, cy - 130, rnd, 1, 8); // 뒤로 흐르는 속도선
    pxStar(cx, cy + 128, 70, rnd); pxRing(cx, cy + 134, 110, 26, '#ffb090');
  } else if (move === 'chain' && front) { // 용뢰 연쇄: 바닥을 타고 좌우로 퍼지는 전류(가는 칸 · 곁가지 · 번짐 · 그을음 · 불똥) + 퍼져 나가는 고리
    for (let x = cx - 360; x < cx + 360; x += 14) if (hash2(x, 7, 2) < 0.7) ART.p.rect(x, 322 + Math.floor(hash2(x, 3, 4) * 14), 8 + Math.floor(hash2(x, 5, 6) * 10), 3, '#1a0a0e'); // 바닥 그을음
    for (const sd of [-1, 1]) {
      const main = [
        [cx + sd * 40, 302, cx + sd * 150, 312 + (rnd() - 0.5) * 8],
        [cx + sd * 150, 312, cx + sd * 262, 304 + (rnd() - 0.5) * 8],
        [cx + sd * 262, 304, cx + sd * 392, 320 + (rnd() - 0.5) * 8],
      ];
      const path = [];
      for (const [ax, ay, bx, by] of main) path.push(...pxBolt(ax, ay, bx, by, rnd, 1, 14, true, 4));
      pxGlow(path, 14, rnd);
      for (const [ax, ay, bx, by] of main) pxBolt(ax, ay, bx, by, rnd, 1, 14, true, 4); // 번짐 위에 다시 또렷하게
      for (const [fx, fy, ex, ey] of [[cx + sd * 100, 308, cx + sd * 150, 268], [cx + sd * 190, 310, cx + sd * 250, 262], [cx + sd * 262, 304, cx + sd * 292, 280], [cx + sd * 330, 312, cx + sd * 372, 284], [cx + sd * 130, 310, cx + sd * 176, 334]]) {
        const sub = pxBolt(fx, fy, ex, ey + (rnd() - 0.5) * 6, rnd, 1, 10, false, 4);
        if (rnd() < 0.7) pxBolt(sub[1][0], sub[1][1], sub[1][0] + sd * (16 + rnd() * 14), sub[1][1] - 14 - rnd() * 12, rnd, 1, 6, false, 3);
      }
      pxStar(cx + sd * 392, 320, 14, rnd, 0.9);
    }
    pxRing(cx, 306, 130, 22, '#fff0e8', 52, 4); pxRing(cx, 306, 230, 34, '#e8203a', 72, 4); pxRing(cx, 306, 340, 46, '#7a0c1c', 84, 4);
    for (let i2 = 0; i2 < 34; i2++) { const x = cx + (rnd() - 0.5) * 760, y = 252 + rnd() * 80; ART.p.rect(Math.round(x / 4) * 4, Math.round(y / 4) * 4, 4, 4, rnd() < 0.5 ? '#ff6a4a' : '#fff0e8'); } // 튀는 불똥
  } else if (move === 'erode' && front) { // 용기 침식: 땅 위로 어두운 붉은 구름이 번져 파티를 덮음(번개 없이 구름만)
    pxSmoke(cx - 170, cy + 96, 70, SMOKE_RED, rnd, 6); pxSmoke(cx + 170, cy + 96, 70, SMOKE_RED, rnd, 6);
    pxSmoke(cx - 330, cy + 104, 56, SMOKE_RED, rnd, 5); pxSmoke(cx + 330, cy + 104, 56, SMOKE_RED, rnd, 5);
    pxSmoke(cx, cy + 128, 92, SMOKE_RED, rnd, 8);
    for (let i = 0; i < 22; i++) { const x = cx + (rnd() - 0.5) * 640, y = cy + 40 + rnd() * 100; ART.p.rect(x, y - rnd() * 30, 6, 6, rnd() < 0.5 ? '#ff6a4a' : '#e8203a'); }
  } else if (move === 'lightning' && front) { // 낙뢰: 먼저 가는 붉은 줄이 내려와 표시하고, 곧이어 굵은 번개가 맞은 사람 위로 내려침(분노엔 두 명)
    const xs = ART.heungTargets.length ? ART.heungTargets : [cx], endY = 470; // 충격파는 맞은 사람 아이콘 아래까지 내려온다
    for (const tx of xs) {
      // 내려오는 표시 줄(번개 줄기는 없음): 은은한 붉은 번짐 기둥 + 하얀 속의 붉은 일직선 빔 + 하늘 끝의 충전 불꽃 + 땅의 조준 고리
      for (let y = 140; y < endY; y += 4) for (let dx = -10; dx <= 10; dx += 4) if (hash2(Math.floor((tx + dx) / 4), Math.floor(y / 4), 8) < 0.5 * (1 - Math.abs(dx) / 12)) ART.p.rect(Math.round((tx + dx) / 4) * 4 - 2, y, 4, 4, '#3a121c');
      ART.p.rect(tx - 5, 150, 10, endY - 150 - 8, '#3a0a10'); ART.p.rect(tx - 3, 150, 6, endY - 150 - 8, '#e8203a'); ART.p.rect(tx - 1, 150, 2, endY - 150 - 8, '#fff0e8'); // 끊김 없는 일직선 빔
      pxStar(tx, 146, 16, rnd, 1); for (const [dx, dy] of [[-22, 6], [24, 12], [-12, 22], [14, 26]]) ART.p.rect(tx + dx - 2, 140 + dy, 4, 4, rnd() < 0.5 ? '#fff0e8' : '#ff6a4a');
      pxRing(tx, endY - 2, 40, 10, '#fff0e8', 28, 4); ART.p.rect(tx - 56, endY - 4, 14, 4, '#e8203a'); ART.p.rect(tx + 42, endY - 4, 14, 4, '#e8203a'); ART.p.rect(tx - 2, endY - 22, 4, 12, '#e8203a');
      // 땅: 충격 별 + 갈라진 틈 + 그을음 + 튀는 파편
      pxStar(tx, endY - 6, 40, rnd, 0.8);
      for (const [dx, dy] of [[-70, 8], [-46, 18], [52, 14], [78, 4], [-20, 24], [26, 22]]) pxBolt(tx + dx * 0.3, endY + 2, tx + dx, endY + dy, rnd, 1, 6, false, 3);
      pxRing(tx, endY + 2, 64, 14, '#fff0e8', 40, 4); pxRing(tx, endY + 2, 96, 22, '#e8203a', 56, 4);
      for (let i2 = 0; i2 < 14; i2++) { const a = rnd() * Math.PI * 2, d = 24 + rnd() * 60; ART.p.rect(Math.round((tx + Math.cos(a) * d) / 4) * 4, Math.round((endY - 6 + Math.sin(a) * d * 0.5) / 4) * 4, 4, 4, i2 % 3 ? '#ff8a4a' : '#fff0e8'); }
    }
  } else if (move === 'release' && front) { // 용기 해방: 몸을 가둔 껍질이 깨지듯 사방으로 에너지 파편과 별 모양 폭발
    pxStar(cx, cy, 150, rnd, 0.62);
    for (let i = 0; i < 16; i++) { const a = rnd() * Math.PI * 2, d = 100 + rnd() * 120; ART.p.rect(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.7, 8, 8, i % 2 ? '#e8203a' : '#2a0a14'); }
    pxRing(cx, cy, 200, 100, '#fff0e8', 60);
  }
}
// 맞은 카드 아이콘 위 이펙트
function heungHitFx(move, cx, cy) {
  const rnd = seedRng(Math.floor(cx * 3 + cy) + ++ART.energyTick);
  if (move === 'thump') { // 맞은 카드: 하얀 핵의 도트 별 + 둘레로 튀는 짧은 용뢰 + 납작한 충격 고리
    pxStar(cx, cy, 24, rnd, 0.9);
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + 0.5; pxBolt(cx + Math.cos(a) * 22, cy + Math.sin(a) * 20, cx + Math.cos(a) * 46, cy + Math.sin(a) * 40, rnd, 1, 8); }
    pxRing(cx, cy + 16, 38, 11, '#ffb090', 20, 4);
  } else if (move === 'chain') {
    redBolt(cx - 30, cy - 26, cx + 28, cy + 24, rnd, 4); redBolt(cx + 30, cy - 24, cx - 28, cy + 26, rnd, 4);
    for (const [dx, dy] of [[-24, 20], [26, -22], [0, -32], [2, 32]]) dot(cx + dx, cy + dy, 4, '#fff0e8');
  } else if (move === 'erode') {
    haze(cx, cy, 30, '#5a1a3a', 0.4); haze(cx - 6, cy + 4, 20, '#8a1a3a', 0.35);
    for (let i = 0; i < 12; i++) { const a = i * 0.55, r = 34 - i * 1.5; dot(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, 4, i % 2 ? '#e8203a' : '#8a2a4a'); }
  } else if (move === 'lightning') {
    // 낙뢰는 맞은 카드 위에 따로 이펙트를 그리지 않는다(몬스터 쪽 연출만)
  } else if (move === 'comet') { // 맞은 카드: 도트 충격파 — 칸으로 굳힌 두 겹 고리와 하얀 핵의 작은 별
    // 불덩이가 떨어져 터짐: 주황·붉은 도트 폭발 + 사방으로 날아가는 돌 파편
    pxStar(cx, cy + 4, 34, rnd, 0.85);
    for (let i = 0; i < 9; i++) { const a2 = i / 9 * Math.PI * 2 + 0.3, d = 34 + rnd() * 16; ART.p.rect(cx + Math.cos(a2) * d - 4, cy + Math.sin(a2) * d * 0.8 - 4, 8, 8, i % 3 ? '#3a1a14' : '#ff8a4a'); }
  } else if (false) {
    // 간단한 충격파: 아이콘 둘레로 퍼지는 붉은·밝은 고리 두 겹과 옅은 번쩍임
    haze(cx, cy, 24, '#ffe0d8', 0.2);
    ringDots(cx, cy, 24, 21, 24, 4, '#fff0e8'); ringDots(cx, cy, 36, 31, 32, 4, '#ff6a4a');
  }
}
// 용기 침식(받는 피해 증가) 배지: 붉은 고리 + 갈라진 틈 + 아래 화살표 + 남은 턴
function dragonBadge(cx, cy, turns) {
  ART.p.circle(cx, cy, 13, '#8a1a3a'); ART.p.circle(cx, cy, 10, '#1a0608');
  ART.p.line(cx - 6, cy - 8, cx + 1, cy - 1, 3, '#e8203a'); ART.p.line(cx + 1, cy - 1, cx - 2, cy + 3, 3, '#e8203a');
  ART.p.poly([cx + 3, cy, cx + 9, cy, cx + 6, cy + 7], '#ff6a4a');
  btext(`${turns}턴`, cx, cy + 26, 15, '#ffb4bc');
}

  return {
    ambushSky, ambushSmoke, ambushImpact, ambushFlash, HEUNG_FX, heungMonsterFx, heungHitFx, dragonBadge,
  };
}

module.exports = { energy: createArt };
