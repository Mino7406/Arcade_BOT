// 연출.js — 알바트리온 전용 그림 연출(속성 기운·속성 전환·에스카톤 저지먼트·협곡 배경·분노 오라·결과 화면 장식 등).
// 예전에는 handlers/레이드/그림.js 안에 섞여 있었다. 그림.js 가 처음 알바트리온을 그릴 때 이 함수에 자기 그리기 도구(ART)를 넘겨 한 번 만든다.
// 그리는 중 바뀌는 상태(p, alatEmblem, energyTick, pixCacheCtx)는 그림.js 에 있어서 ART.이름 으로 읽고 쓴다.
// 이 몬스터의 theme("alat")를 열쇠로 내보내 그림.js 가 findMonsterExport('연출', 'alat') 로 찾는다.

function createAlatArt(ART) {
  const {
    monsterModule, ROLE_ORDER, createBattle, choose, resolveTurn, W, H, C,
    B, R, text, seeded, ELEMENT_GLOW, mixHex, ELEMENT_COLOR, sideCard,
    seedRng, hash2, dot, puff, haze, AG, bay, ramp,
    fbm, pixBuf, snap, pxBurst, zigzag, pxStrike, pxCrystal, pxFlake,
    FIRE6, DRAGON6, pxFire, speedLines, dotGlow, BREATH, breathField, breathMotes,
    scatterMotes, RED_BOLT, cardBorderFx, frame, CARD_Y, ICON_KEEP, alphaHex, engraved,
    renderBattle,
  } = ART;

// ── 알바트리온 속성별 몸 변화: 칸 도트만으로 날개 윤곽(스프라이트에서 뽑은 가장자리)에 속성 효과를 붙인다 ──
// 불=날개 아래 끝에서 위로 갈라지는 용암 균열 + 뿔끝 불꽃 + 불씨 / 물=아래 끝에서 흘러내리는 물줄기·물방울 + 윗가장자리 거품 + 어깨 파도 마루 /
// 번개=바깥 윤곽에서 뻗어 나가는 지그재그 전기 + 뿔끝 스파크 / 얼음=윗가장자리에 돋은 얼음 결정 + 아래 끝에 매달린 고드름 + 뿔 옆 성에 / 용=윗가장자리에서 바깥으로 휘감겨 오르는 어둠 불꽃 + 흩어지는 알갱이.
// 기존의 날개막 선 효과(물결·전기 줄기·성에 금)도 그대로 두고, 그 위에 윤곽 기반 효과를 더했다.
// (c, r)은 스프라이트 칸 좌표(60×46). 왼쪽 기준으로 적고 오른쪽은 59 - c 로 거울. 날개막 색은 몬스터 데이터의 elementColors(s·m)로 속성마다 물들인다.
function alatBodyFx(el, cx, cy, cell, rows, rage = false) {
  const ox = cx - 30 * cell, oy = cy - 23 * cell;
  const cd = (c, r, col) => ART.p.rect(Math.round(ox + c * cell), Math.round(oy + r * cell), Math.ceil(cell), Math.ceil(cell), col);
  const both = (fn) => { fn(1); fn(-1); };
  const cc = (sd, c) => (sd === 1 ? c : 59 - c);
  // 날개 윤곽: 왼쪽 날개(열 0~15)의 가장자리 칸을 스프라이트에서 뽑는다 — 위쪽(top)·아래쪽(bottom)·바깥쪽(outer)
  const R = rows || [];
  const solid = (r, c) => !!R[r] && !!R[r][c] && R[r][c] !== '.';
  const edge = [], top = [], bottom = [], outer = [];
  for (let r = 0; r < R.length; r++) for (let c = 0; c <= 15; c++) {
    if (!solid(r, c)) continue;
    const up = !solid(r - 1, c), down = !solid(r + 1, c), left = !solid(r, c - 1);
    if (up || down || left || !solid(r, c + 1)) edge.push([c, r]);
    if (up && r <= 14 && c >= 3) top.push([c, r]);
    if (down && r >= 19) bottom.push([c, r]);
    if (left) outer.push([c, r]);
  }
  const pts = (a) => { const out = []; for (let i = 0; i < a.length - 1; i++) { const [c0, r0] = a[i], [c1, r1] = a[i + 1], n = Math.max(Math.abs(c1 - c0), Math.abs(r1 - r0), 1); for (let k = 0; k < n; k++) out.push([Math.round(c0 + (c1 - c0) * k / n), Math.round(r0 + (r1 - r0) * k / n)]); } out.push(a[a.length - 1]); return out; };
  // 줄기: 먼저 둘레(halo, 좌우 한 칸) → 본색 → 밝은 심(몇 칸 건너 하나)
  const bolt = (sd, a, halo, mid, core) => { const q = pts(a); for (const [c, r] of q) { cd(cc(sd, c) - 1, r, halo); cd(cc(sd, c) + 1, r, halo); } q.forEach(([c, r], i) => cd(cc(sd, c), r, i % 3 === 1 ? core : mid)); };
  const horn = (cols) => { for (const [dx, dy, col] of cols) cd(0 + dx, 0 + dy, col); };
  if (el === 'fire') {
    both(sd => {
      for (const [dx, dy, col] of [[0, 1, '#a02a08'], [0, 0, '#ff5a14'], [-1, 0, '#c8380c'], [1, 0, '#c8380c'], [0, -1, '#ff7a1c'], [-1, -1, '#ff5a14'], [0, -2, '#ffb347'], [1, -2, '#ff7a1c'], [0, -3, '#ffd060'], [0, -4, '#fff1b0']]) cd(cc(sd, 18) + dx, 1 + dy, col); // 뿔끝 불꽃(3톤 + 곁불)
      for (const seg of [[[14, 13], [13, 14], [13, 16]], [[10, 18], [9, 19], [8, 21]]]) pts(seg).forEach(([c, r], i) => cd(cc(sd, c), r, i % 2 ? '#ffb347' : '#ff7a1c')); // 날개막 위 짧은 균열 조각(기존)
      edge.filter(([c, r]) => r >= 20 && c % 3 === 0).forEach(([c, r]) => { // 용암 균열: 날개 아래 끝에서 위로 갈라져 오른다
        for (let k = 0; k < 4; k++) cd(cc(sd, c + (k % 2 ? 1 : 0)), r - 1 - k, k < 2 ? '#ff9a2a' : '#c8380c');
        cd(cc(sd, c), r, '#ffe08a');
      });
      for (const [c, r] of [[5, 13], [3, 17], [7, 24], [2, 21]]) cd(cc(sd, c), r, '#ffb347'); // 날개 끝에서 피어오르는 불씨
    });
  } else if (el === 'water') {
    both(sd => {
      for (const [c, r, col] of [[17, 10, '#1c5a96'], [16, 9, '#2a8ad0'], [15, 8, '#46cdff'], [15, 7, '#46cdff'], [14, 6, '#7ad8ff'], [14, 5, '#7ad8ff'], [15, 4, '#bfeaff'], [16, 4, '#ffffff'], [17, 5, '#bfeaff'], [13, 7, '#2a8ad0'], [13, 8, '#1c5a96'], [12, 9, '#1c5a96'], [16, 6, '#2a8ad0'], [16, 8, '#2a8ad0']]) cd(cc(sd, c), r, col); // 어깨에서 말려 올라가는 파도 마루
      for (let c = 4; c <= 13; c++) { const rr = 18 + Math.round(Math.sin(c * 0.8) * 1.2); cd(cc(sd, c), rr, Math.sin(c * 0.8) > 0.8 ? '#ffffff' : (c % 2 ? '#7ad8ff' : '#46cdff')); } // 날개막 위 물결(기존)
      for (let c = 3; c <= 10; c++) { const rr = 22 + Math.round(Math.sin(c * 0.8 + 1) * 1.2); cd(cc(sd, c), rr + 1, '#1c5a96'); cd(cc(sd, c), rr, Math.sin(c * 0.8 + 1) > 0.8 ? '#ffffff' : (c % 2 ? '#46cdff' : '#7ad8ff')); }
      bottom.filter(([c]) => c % 3 === 1).forEach(([c, r], i) => { // 날개 아래 끝에서 흘러내리는 물줄기(끝에 맺힌 물방울)
        const len = 3 + (i % 2);
        for (let k = 1; k <= len; k++) { cd(cc(sd, c), r + k, k === len ? '#ffffff' : k === len - 1 ? '#bfeaff' : '#46cdff'); if (k < len) cd(cc(sd, c) + (sd === 1 ? 1 : -1), r + k, '#1c5a96'); }
      });
      top.filter(([c]) => c % 2 === 0).forEach(([c, r]) => { cd(cc(sd, c), r - 1, '#bfeaff'); if (c % 4 === 0) cd(cc(sd, c), r - 2, '#ffffff'); }); // 윗가장자리에 이는 흰 거품
      for (const [c, r] of [[2, 14], [1, 19], [9, 6], [14, 27]]) { cd(cc(sd, c), r, '#ffffff'); cd(cc(sd, c) - 1, r, '#7ad8ff'); cd(cc(sd, c) + 1, r, '#7ad8ff'); cd(cc(sd, c), r + 1, '#7ad8ff'); } // 떠 있는 물방울
      cd(cc(sd, 18), 3, '#bfeaff'); cd(cc(sd, 19), 4, '#7ad8ff'); // 뿔에 맺힌 물기
    });
  } else if (el === 'thunder') {
    both(sd => {
      bolt(sd, [[13, 9], [9, 11], [10, 13], [6, 15]], '#5a5008', '#f0f546', '#ffffff'); // 날개로 흐르는 전기 줄기(기존)
      bolt(sd, [[13, 9], [16, 11], [15, 13]], '#5a5008', '#f0f546', '#ffffff'); bolt(sd, [[10, 13], [7, 14], [8, 17]], '#5a5008', '#f0f546', '#ffffff'); // 곁가지
      outer.filter(([c, r], i) => r >= 6 && r % 4 === 2).forEach(([c, r]) => { // 바깥 윤곽에서 뻗어 나가는 지그재그 전기
        for (let k = 1; k <= 4; k++) { const rr = r + (k % 2 ? -1 : 1) * (k > 1 ? 1 : 0); cd(cc(sd, c - k), rr, k === 4 ? '#ffffff' : k % 2 ? '#f0f546' : '#c8b010'); }
        cd(cc(sd, c), r, '#fff8b0');
      });
      for (const [dx, dy] of [[0, -1], [1, 0], [-1, 0], [0, 1]]) cd(cc(sd, 18) + dx, 0 + dy, '#fff8b0'); cd(cc(sd, 18), 0, '#ffffff'); // 뿔끝 스파크(십자)
      for (const [c, r] of [[3, 17], [2, 20], [4, 24]]) { cd(cc(sd, c), r, '#fff8b0'); cd(cc(sd, c) + 1, r, '#f0f546'); } // 튀는 불꽃
    });
  } else if (el === 'ice') {
    both(sd => {
      for (const [c, r, col] of [[3, 11, '#e8fbff'], [4, 10, '#e8fbff'], [5, 9, '#a8e4ff'], [6, 8, '#ffffff'], [7, 8, '#a8e4ff'], [8, 9, '#e8fbff']]) cd(cc(sd, c), r, col); // 날개 윗가장자리 서리(기존)
      for (const [c, r] of [[6, 12], [7, 13], [8, 14], [9, 13], [10, 12], [6, 16], [7, 17], [5, 18], [9, 16]]) cd(cc(sd, c), r, '#7ab8dc'); // 날개막 성에 금(기존)
      for (const [c, r] of [[5, 15], [8, 15], [11, 17]]) cd(cc(sd, c), r, '#e8fbff'); // 성에 알갱이
      top.filter(([c]) => c % 3 === 0).forEach(([c, r], i) => { // 윗가장자리에 돋은 얼음 결정(아래 어두운 청색 → 끝은 흰색)
        const h = 2 + (i % 2);
        for (let k = 1; k <= h; k++) cd(cc(sd, c), r - k, k === h ? '#ffffff' : k === 1 ? '#7ab8dc' : '#a8e4ff');
        cd(cc(sd, c) + (sd === 1 ? 1 : -1), r - 1, '#4a88b0');
      });
      bottom.filter(([c]) => c % 3 === 1).forEach(([c, r], i) => { // 아래 끝에 매달린 고드름(옆 그늘 한 줄)
        const h = 3 + (i % 2);
        for (let k = 1; k <= h; k++) { cd(cc(sd, c), r + k, k === h ? '#ffffff' : k === 1 ? '#e8fbff' : '#a8e4ff'); if (k < h) cd(cc(sd, c) + (sd === 1 ? 1 : -1), r + k, '#4a88b0'); }
      });
      cd(cc(sd, 17), 4, '#a8e4ff'); cd(cc(sd, 17), 5, '#e8fbff'); cd(cc(sd, 16), 6, '#a8e4ff'); // 뿔 옆 성에
    });
  } else if (el === 'dragon') {
    both(sd => {
      top.filter(([c]) => c % 3 === 1).forEach(([c, r], i) => { // 윗가장자리에서 바깥으로 휘감겨 오르는 어둠 불꽃(자홍 → 분홍)
        const dir = i % 2 ? 1 : 2;
        cd(cc(sd, c), r - 1, '#701e4c'); cd(cc(sd, c - 1), r - 2, '#e8407a'); cd(cc(sd, c - 1 - dir), r - 2 - (dir === 2 ? 0 : 1), '#ff7ab0'); cd(cc(sd, c - 2 - dir), r - 3 - (dir === 2 ? 0 : 1), '#ffa0d0');
      });
      for (const [c, r] of [[1, 9], [0, 15], [2, 21], [4, 25]]) { cd(cc(sd, c), r, '#ff7ab0'); cd(cc(sd, c), r + 1, '#701e4c'); } // 날개 끝에서 흩어지는 어둠 알갱이
      for (const [dx, dy, col] of [[0, 1, '#701e4c'], [0, 0, '#e8407a'], [-1, 0, '#a0185a'], [1, 0, '#a0185a'], [0, -1, '#ff7ab0'], [0, -2, '#ffa0d0'], [0, -3, '#ffd0e8']]) cd(cc(sd, 18) + dx, 1 + dy, col); // 뿔끝 어둠 불꽃
    });
  }
  if (rage) both(sd => { // 분노: 날개 아래 끝에서 갈라져 오르는 붉은 균열 + 윗가장자리 붉은 불씨 + 뿔끝 붉은 불꽃(속성 효과 위에 겹친다)
    bottom.filter(([c]) => c % 3 === 2).forEach(([c, r]) => { for (let k = 0; k < 4; k++) cd(cc(sd, c - (k % 2 ? 1 : 0)), r - 1 - k, k < 2 ? '#ff5a3a' : '#a0121c'); cd(cc(sd, c), r, '#ffd0c0'); });
    top.filter(([c]) => c % 2 === 0).forEach(([c, r]) => { cd(cc(sd, c), r - 1, '#a0121c'); if (c % 4 === 0) cd(cc(sd, c), r - 2, '#ff3a2a'); });
    for (const [dx, dy, col] of [[0, 1, '#5a0a10'], [0, 0, '#c8141c'], [0, -1, '#ff3a2a'], [0, -2, '#ff8a6a']]) cd(cc(sd, 18) + dx, 1 + dy, col);
  });
}

function alatShiftBack(cx, cy, from, to) { // 몸 뒤(뒤 층): 퍼지는 옛 속성 고리 + 새 속성 후광
  const a = ELEMENT_COLOR[from] || '#c08aff', b = ELEMENT_COLOR[to] || '#c08aff';
  haze(cx, cy, 96, b, 0.16); haze(cx, cy, 64, b, 0.2);
  for (const [r, w] of [[150, 5], [118, 4]]) for (let i = 0; i < 40; i++) { const ang = (i / 40) * Math.PI * 2; if (i % 3 === 0) continue; ART.p.rect(Math.round(cx + Math.cos(ang) * r * 1.35), Math.round(cy + Math.sin(ang) * r * 0.62), w, w, a); } // 옛 속성: 바깥으로 흩어지는 점선 고리
  for (let i = 0; i < 28; i++) { const ang = (i / 28) * Math.PI * 2; ART.p.line(cx + Math.cos(ang) * 72, cy + Math.sin(ang) * 40, cx + Math.cos(ang) * 112, cy + Math.sin(ang) * 62, 3, i % 2 ? b : a + 'aa'); } // 몸에서 터지는 방사선
}
function alatShiftFront(cx, cy, from, to) { // 몸 앞(앞 층): 몸을 조여드는 새 속성 고리 + 문구
  const b = ELEMENT_COLOR[to] || '#c08aff', a = ELEMENT_COLOR[from] || '#c08aff';
  for (const [r, w] of [[84, 6], [56, 4]]) for (let i = 0; i < 36; i++) { const ang = (i / 36) * Math.PI * 2; if (i % 4 === 3) continue; ART.p.rect(Math.round(cx + Math.cos(ang) * r * 1.3), Math.round(cy + Math.sin(ang) * r * 0.62), w, w, b); } // 새 속성: 몸을 감싸는 도트 고리
  // 전환 표시: 스킬 이름 띠 바로 아래 왼쪽 옆면에 [이전 속성 아이콘 → 새 속성 아이콘](위 속성 표시와 같은 아이콘을 작게)
  const c = sideCard("L", 182, 132, 36, 10, b), x1 = c.x0 + 13, ax = x1 + 29, x2 = ax + 29;
  if (ART.alatEmblem) { ART.alatEmblem(x1, c.cy, 12, from, false); ART.alatEmblem(x2, c.cy, 12, to, false); }
  ART.p.line(ax - 8, c.cy, ax + 8, c.cy, 3, '#ffffff'); ART.p.line(ax + 2, c.cy - 6, ax + 8, c.cy, 3, '#ffffff'); ART.p.line(ax + 2, c.cy + 6, ax + 8, c.cy, 3, '#ffffff'); // 화살표
}


// ── 에스카톤 저지먼트 연출: 지금 속성이 전장 전체를 뒤덮는다 ──
// 바탕은 이미 쓰고 있는 속성 브레스의 '전장 뒤덮기'(alatOverlay field: 불=용암 바다 · 물=소용돌이 · 번개=먹구름과 빛기둥 · 얼음=서리 · 용=어둠) 렌더를 그대로 쓰고,
// 단계마다 밝기·광선·섬광만 다르게 얹는다. 선택 화면(충전)과 결과 화면 4단계(임계 → 방출 → 식음 → 여운).
const ESC_COLS = ['#ff8c23', '#46cdff', '#f0f546', '#a8e4ff', '#e8407a']; // 불 · 물 · 번개 · 얼음 · 용(마지막 다섯 속성 충격파)
const ESC_THEME = {
  fire:    { main: '#ff7a1c', hi: '#ffd060', dark: '#8a1a0c', deep: '#240a06', core: '#ff3a2a' },
  water:   { main: '#2a8ad0', hi: '#bfeaff', dark: '#123c90', deep: '#06122a', core: '#46cdff' },
  thunder: { main: '#f0c820', hi: '#fff8b0', dark: '#7a5a00', deep: '#14120a', core: '#f0f546' },
  ice:     { main: '#6cb4dc', hi: '#f0fbff', dark: '#245a88', deep: '#08182a', core: '#a8e4ff' },
  dragon:  { main: '#e8407a', hi: '#ffa0d0', dark: '#701e4c', deep: '#16061a', core: '#ff5a9a' },
};
// 속성 골짜기: 같은 골짜기의 암벽·하늘 틈·바닥을 속성 색으로 다시 칠한다(스킬 연출이 아니라 전장 자체가 변한다)
const ESC_PAL = {
  fire:    { ROCK: ['#0e0504', '#2a0c08', '#4a1a0c', '#7a2a10', '#b8441a', '#e8701e', '#ffb04a'], SKY: ['#a83a14', '#ff8a2a', '#ffd070', '#fff0c0'], FLOOR: ['#2a0c06', '#5a1a0a', '#9a3010', '#e0601a', '#ffa040'] },
  water:   { ROCK: ['#040e1c', '#08203a', '#0e3a64', '#1a5a94', '#2a82c0', '#5cb4e8', '#a8e0ff'], SKY: ['#3a86c0', '#7cc8f0', '#c4ecff', '#ffffff'], FLOOR: ['#06223e', '#0e4a80', '#2a82c8', '#7cc8f0', '#e8f8ff'] },
  thunder: { ROCK: ['#08080c', '#14141c', '#262432', '#403c4a', '#6a6258', '#a09468', '#e0d080'], SKY: ['#58502a', '#c8b030', '#fff070', '#ffffff'], FLOOR: ['#14120a', '#2a260c', '#5a4c10', '#c8a818', '#fff070'] },
  ice:     { ROCK: ['#06101c', '#0e2238', '#1c3e60', '#3a6a94', '#6aa0c8', '#a8d0e8', '#e0f4ff'], SKY: ['#8ac0e0', '#c8ecff', '#eefaff', '#ffffff'], FLOOR: ['#10243c', '#2a5078', '#5a90b8', '#a8d8f0', '#f0fbff'] },
  dragon:  { ROCK: ['#0a0410', '#1c0a24', '#34123e', '#5a1c5c', '#8a2a78', '#c0489c', '#ff90c8'], SKY: ['#6a1860', '#c83a8c', '#ff8ac4', '#ffe0f0'], FLOOR: ['#16061c', '#34103c', '#701e64', '#c0407c', '#ff9ad0'] },
};
const escTheme = (el) => ESC_THEME[el] || ESC_THEME.fire;
function escField(el, cx, cy, dim, stage = -1, sup = false) { // 속성 골짜기(몬스터 뒤) + 어둡게(dim 0~1). stage 1(방출)이면 하늘 틈의 빛기둥도 뒤에 그린다
  const t = escTheme(el), BX = { x: 20, y: 120, w: W - 40, h: 224 }, rnd = seedRng(61);
  ART.p.roundRect(BX.x, BX.y, BX.w, BX.h, 14, C.box);
  alatCanyon(BX.y, BX.h, true, { ...(ESC_PAL[el] || ESC_PAL.fire), clean: true }); // 바닥 균열·점·먼지 없이 속성 색 골짜기만
  for (const sd of [-1, 1]) { const ox = sd < 0 ? BX.x + 4 : BX.x + BX.w - 4, by = BX.y + BX.h - 4, f = (x, y) => [ox + sd * x, by - y]; ART.p.fill([[...f(0, 0), ...f(0, 74), ...f(34, 50), ...f(64, 84), ...f(108, 34), ...f(150, 0)]], '#0a0608', 0.88); } // 앞쪽 바위 실루엣
  if (stage === 1) { // 방출: 하늘 틈의 빛이 기둥이 되어 골짜기를 환하게 밝힌다(몬스터 뒤라 몬스터는 또렷하다)
    ART.p.roundRect(BX.x, BX.y, BX.w, BX.h, 14, sup ? '#fff4d0' : mixHex(t.hi, '#ffffff', 0.4), sup ? 0.18 : 0.26);
    ART.p.fill([[cx - 34, BX.y + 4, cx + 34, BX.y + 4, cx + 100, BX.y + BX.h - 6, cx - 100, BX.y + BX.h - 6]], sup ? '#ffe9a8' : t.hi, 0.42);
    ART.p.fill([[cx - 14, BX.y + 4, cx + 14, BX.y + 4, cx + 44, BX.y + BX.h - 6, cx - 44, BX.y + BX.h - 6]], '#ffffff', 0.55);
  }
  ART.p.strokeRoundRect(BX.x, BX.y, BX.w, BX.h, 14, 1.5, C.frame);
  if (dim > 0) ART.p.roundRect(BX.x, BX.y, BX.w, BX.h, 14, t.deep, dim);
}
const ESC_T = { next: { tag: '필살기', title: '에스카톤 저지먼트', hint: '', gauge: (n) => `억제 ${n}/100`, ok: '억제 성공 가능', short: () => '억제 부족 — 전멸 위험' }, banner: { tag: '필살기', title: '에스카톤 저지먼트', win: '억제 성공 — 모두 버텨냈다', lose: '억제 실패 — 하늘이 모든 것을 삼켰다' } };
const ESC_BOX = { x: 20, y: 120, w: W - 40, h: 224 };
const escShape = (x, y, w, h, t) => [x + t, y, x + w - t, y, x + w, y + h / 2, x + w - t, y + h, x + t, y + h, x, y + h / 2]; // 양끝이 뾰족한 판
function escBrackets(col, inset = 6, len = 46, wd = 4) { // 상자 네 모서리의 꺾쇠(필살기 경고 틀)
  const B = ESC_BOX, x0 = B.x + inset, y0 = B.y + inset, x1 = B.x + B.w - inset, y1 = B.y + B.h - inset;
  for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) { ART.p.line(x, y, x + dx * len, y, wd, col); ART.p.line(x, y, x, y + dy * len, wd, col); }
}
function escCharge(cx, cy, el) { // 충전(선택 화면): 어두워진 속성 골짜기 + 필살기 경고 틀 — 몸의 핵은 몬스터 위에 따로 그린다
  escField(el, cx, cy, 0.3);
}
function escCore(cx, cy, el, power = 1) { // 몸 한가운데에서 차오르는 핵(몬스터 위에 그린다). power 1 = 충전, 1.7 = 터지기 직전, 2.4 = 방출
  const t = escTheme(el), y = cy + 6, k = power;
  for (const [r, c, al] of [[78, t.core, 0.1], [60, t.core, 0.13], [44, t.core, 0.17], [30, t.hi, 0.22], [18, t.hi, 0.3], [9, '#ffffff', 0.5]]) haze(cx, y, r * k * 0.8, c, al); // 단단한 원 없이 겹겹의 부드러운 빛번짐만
  ART.p.circle(cx, y, 3 * k, '#ffffff');
}
function escBanner(sup, el) { // 결과 화면 필살기 띠: 왼쪽 옆면에서 밀고 나오는 판 — 이름 + 억제 성공/실패 칩
  const rim = sup ? '#8ec8ff' : '#ff4a3a', tw = Math.min(ART.p.textWidth(B(), ESC_T.banner.title, 18), 160), cw = 72;
  const bw = Math.min(tw + cw + 70, 300), c = sideCard('L', 132, bw, 38, 18, rim, sup ? '#0a1626' : '#1c0608');
  engraved(ESC_T.banner.title, c.x0 + tw / 2, c.cy + 1, 18, mixHex(sup ? '#ffd870' : '#ff9a6a', '#ffffff', 0.45), { maxWidth: 160 });
  ART.p.roundRect(c.x1 - cw, c.cy - 12, cw, 24, 5, sup ? '#7ee0a6' : '#ff6a5a'); ART.p.strokeRoundRect(c.x1 - cw, c.cy - 12, cw, 24, 5, 1, mixHex(sup ? '#7ee0a6' : '#ff6a5a', '#ffffff', 0.5)); text(sup ? '억제 성공' : '억제 실패', c.x1 - cw / 2, c.cy, 15, '#10050c', { maxWidth: cw - 6 });
}
function alatNextBox(b, tele, warn, smash) { // 선택 화면 '다음 행동' 상자(알바트리온 전용): 오른쪽 옆면에서 밀고 나오는 판
  const A = monsterModule(b.monster.id, '기믹'), el = b.alat.element;
  const col = warn ? '#ff4a3a' : (ELEMENT_COLOR[el] || '#c8c4d8');
  if (!smash) {
    // 결과 화면의 스킬 이름 띠(왼쪽)와 같은 모양의 얇은 한 줄 띠를 오른쪽에: 앞쪽 화살표 + 새긴 예고 문구. 박스·이름표 없이 글자만 크게
    const SZ = 22, avail0 = 262, tw = Math.min(ART.p.textWidth(B(), tele, SZ), avail0), c = sideCard('R', 132, Math.min(tw + 66, 330), 38, 18, col);
    for (let k = 0; k < 3; k++) { const lx = c.x0 + k * 8, al = 1 - k * 0.3; ART.p.line(lx, c.cy - 7, lx + 5, c.cy, 2, mixHex('#120a06', col, al)); ART.p.line(lx + 5, c.cy, lx, c.cy + 7, 2, mixHex('#120a06', col, al)); }
    engraved(tele, c.x0 + 32 + tw / 2, c.cy + 1, SZ, mixHex(col, '#ffffff', 0.55), { maxWidth: avail0 });
    return;
  }
  // 필살기 예고: 같은 옆면에 두 줄짜리 붉은 판(이름 + 억제 게이지)
  const ratio = Math.max(0, Math.min(1, b.alat.gauge / A.K.GAUGE_MAX)), full = ratio >= 1;
  const c = sideCard('R', 130, 318, 66, 20, '#ff4a3a', '#140304'), top = c.cy - 16;
  ART.p.roundRect(c.x0, top - 12, 60, 24, 5, '#ff9a6a'); text(ESC_T.next.tag, c.x0 + 30, top, 17, '#10050c');
  engraved(ESC_T.next.title, c.x0 + 68 + (c.x1 - c.x0 - 68) / 2, top + 1, 20, '#ffd9c8', { maxWidth: c.x1 - c.x0 - 74 });
  const gx = c.x0, gw = 70, gy = c.cy + 8; // 억제 게이지(가득 차야 버틴다)
  ART.p.roundRect(gx - 2, gy - 2, gw + 4, 14, 5, '#050102'); ART.p.roundRect(gx, gy, Math.max(0, gw * ratio), 10, 4, full ? '#7ee0a6' : '#ff6a5a'); ART.p.rect(gx + gw - 2, gy - 4, 3, 18, '#ffffff');
  text(ESC_T.next.gauge(Math.round(b.alat.gauge)), gx + gw + 8, gy + 5, 16, '#ffd9c8', { align: 'left' });
  text(full ? '성공 가능' : '전멸 위험', c.x1, gy + 5, 16, full ? '#7ee0a6' : '#ff7a6a', { align: 'right' });
}
// 결과 화면(몬스터 위에 얹는 부분): 핵의 빛과 가는 가장자리 빛만. 화면·카드를 덮는 막이나 몸을 가로지르는 선은 쓰지 않는다(억제 성공은 띠 색과 따뜻한 빛으로 구분). stage 0 임계 · 1 방출 · 2 식음 · 3 여운
function escFlash(stage, cx, cy, sup, el, targets = []) { // 방출·식음·여운은 매번 같은 그림이라 칸 목록을 저장해 재사용한다(첫 번째만 계산)
  ART.pixCacheCtx = stage >= 1 ? { key: `esc:${stage}:${el}:${sup ? 1 : 0}`, n: 0 } : null;
  try { escFlashBody(stage, cx, cy, sup, el, targets); } finally { ART.pixCacheCtx = null; }
}
function escFlashBody(stage, cx, cy, sup, el, targets = []) {
  // 에스카톤 저지먼트 결과 연출 — 몬헌 월드 영상(모으기 18~27초 → 방출 27.5초~)을 도트로 옮김.
  // 모으기 끝(stage 0): 어두운 붉은 하늘 · 바닥이 용암처럼 달아오름 · 곳곳에서 불기둥 · 가슴의 핵이 붉게 빛남
  // 방출(stage 1): 사방에서 불똥 구슬이 튀고 → 노랗고 하얀 불덩이가 화면을 뒤덮고 → 세로로 치솟는 불길 장막이 전장 전체를 채움
  // 식음(stage 2): 불기둥과 불길이 둘레에 남고 바닥이 계속 타오름 · 여운(stage 3): 바닥의 불과 불씨
  // 속성이 달라지면 같은 구조를 그 속성 램프(물·번개·얼음·용)로 칠한다. 모두 2px 도트(램프·디더링·외곽선).
  const key = ALAT_RAMP[el] ? el : 'fire', pal = ALAT_RAMP[key], line = ALAT_LINE[key], br = BREATH[key], ice = ALAT_RAMP.ice;
  const pal6 = key === 'fire' ? FIRE6 : key === 'dragon' ? DRAGON6 : [pal[1], pal[2], pal[3], pal[4], pal[5], pal[6]];
  const ex = cx, ey = cy + 6, rnd = seedRng(900 + stage * 13), K = stage * 7, WALL_Y = 352, G = 2;
  const clampY = sup ? WALL_Y - 2 : H; // 억제 성공이면 방벽 아래(카드 줄)는 불길이 닿지 않는다
  // 속성 구슬(도트 구체): 왼쪽 위 광원의 구형 음영(램프+디더링) · 가장자리의 어두운 테두리 · 흰 하이라이트 · 바깥으로 디더링되며 번지는 빛무리.
  const orb = (buf, x, y, R, k, pl = pal, dim = 1, swirl = 0) => { // swirl: 구 안에서 소용돌이치는 결(디더링 띠)의 세기
    const HALO = R < 8 ? 2.2 : 1.9;
    buf.paint(x - R * HALO, y - R * HALO, x + R * HALO, y + R * HALO, (px, py, i, j) => {
      if (py > clampY) return null;
      const dx = (px - x) / R, dy = (py - y) / R, d = Math.hypot(dx, dy), n = fbm(px / 13 + k, py / 13 - k * 0.7, k) - 0.5, rr = d + n * 0.22;
      if (rr > 1) { // 빛무리: 구 바깥으로 갈수록 성기게(바이어 디더링) — 은은히 번진다
        const t = (rr - 1) / (HALO - 1); if (t >= 1) return null;
        return bay(i, j) < Math.pow(1 - t, 2.2) * 0.62 * dim ? ramp(pl, 0.22 + (1 - t) * 0.4, i, j) : null;
      }
      if (Math.hypot(dx + 0.34, dy + 0.4) < 0.17) return '#ffffff'; // 하이라이트(광원 쪽 작은 반사점)
      const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, d * d))), lam = Math.max(0, -dx * 0.42 - dy * 0.5 + nz * 0.76); // 구의 밝은 쪽
      let t = 0.2 + lam * 0.62 + (1 - d) * (1 - d) * 0.32 + n * 0.16 + (swirl ? swirl * Math.sin(Math.atan2(dy, dx) * 3 + d * 15 + k * 0.7 + n * 3) * (0.4 + d) : 0); // 가운데가 뜨거운 핵 + 광원 쪽이 밝은 면
      if (rr > 0.8) t = Math.min(t, 0.06 + (1 - rr) / 0.2 * 0.24); // 가장자리는 어두운 테두리로 눌러 윤곽을 잡는다
      return ramp(pl, t * dim, i, j);
    });
  };
  // 전장을 채우는 불길 장막: 세로로 길게 늘인 노이즈(불 혀) + 아래가 뜨겁고 위가 성긴 높이 분포. cover 0~1 = 화면을 덮는 정도
  const inferno = (buf, cover, hot, k, yMax = H) => buf.paint(0, 0, W, Math.min(yMax, clampY), (px, py, i, j) => {
    const yy = py / H, tongue = fbm(px / 20, py / 110 - k * 0.6, k + 2) - 0.5, puff = fbm(px / 70, py / 60, k + 5) - 0.5, r = Math.hypot(px - ex, (py - ey) * 1.3);
    let I = cover * (0.28 + 0.9 * Math.pow(yy, 0.9)) + tongue * 1.15 + puff * 0.55 + hot * Math.exp(-(r * r) / (2 * 190 * 190));
    I += (bay(i, j) - 0.5) * 0.1;
    if (I < 0.34) return null;
    const s0 = Math.min(1, 0.18 + (I - 0.34) * 1.15);
    return ramp(pal, s0, i, j);
  });
  const lava = (buf, y0) => buf.paint(20, y0, W - 20, 344, (px, py, i, j) => { // 달아오른 바닥: 어두운 암반 + 밝은 용암 줄기
    const n = fbm(px / 34, py / 16, 11), vein = 1 - Math.min(1, Math.abs(n - 0.5) * 7.5), f = (py - y0) / (344 - y0);
    const fade = Math.min(1, f * 2.6); if (fade < 0.08 + bay(i, j) * 0.92) return null; // 위쪽 경계는 디더링으로 스며들게(띠가 붙은 것처럼 보이지 않게)
    return ramp(pal, 0.18 + vein * 0.62 + f * 0.18 + (fbm(px / 9, py / 9, 12) - 0.5) * 0.2, i, j);
  });
  const embers = (n, y0, y1, big) => { for (let k = 0; k < n; k++) { const x = rnd() * W, y = y0 + rnd() * (y1 - y0), c = br.mote[k % 4]; if (y > clampY) continue; if (big && k % 6 === 0) { ART.p.rect(Math.round(x / 2) * 2 - 2, Math.round(y / 2) * 2, 6, 2, c); ART.p.rect(Math.round(x / 2) * 2, Math.round(y / 2) * 2 - 2, 2, 6, c); } else ART.p.rect(Math.round(x / 2) * 2, Math.round(y / 2) * 2, 2 + (k % 3 === 0 ? 2 : 0), 2 + (k % 3 === 0 ? 2 : 0), c); } };
  const glowBalls = (n) => { const buf = pixBuf(G); for (let k = 0; k < n; k++) { const x = 30 + rnd() * (W - 60), y = 50 + rnd() * 330; orb(buf, x, y, 5 + rnd() * 9, K + k, pal); } buf.flush(null); }; // 사방으로 튀는 불똥 구슬
  const pillars = (n, hMin, hMax, w) => { const buf = pixBuf(G); for (let k = 0; k < n; k++) pxFire(buf, 50 + (k + 0.3 + rnd() * 0.4) * ((W - 100) / n), 340 + rnd() * 4, w, hMin + rnd() * (hMax - hMin), pal6, K + k * 5, (rnd() - 0.5) * 0.7); buf.flush(line); };
  // 용뢰(참고영상): 모으기 — 몸의 핵이 붉은 에너지 구가 되고 그 안에서만 흰 번개가 지직거린다(영상 23~26초) /
  // 방출 첫 순간 — 하늘에서 몸을 지나 바닥까지 내리꽂는 흰 낙뢰와 붉은 빛무리(영상 27.5초). 검은 외곽선 없이 흰 심 → 분홍 → 붉은 디더링 빛무리로 불과 섞는다
  const RYU = ['#3a0610', '#7a0c1c', '#c0142c', '#e8283c', '#ff5a6a', '#ffb4bc', '#fff4f4'];
  const glowLine = (paths, coreW, haloR, inside = null, deep = false) => {
    const cells = new Map();
    for (const pts of paths) for (let s = 0; s < pts.length - 1; s++) { const [ax, ay] = pts[s], [bx, by] = pts[s + 1], n = Math.ceil(Math.hypot(bx - ax, by - ay)); for (let q = 0; q <= n; q++) { const i = Math.floor((ax + (bx - ax) * q / n) / G), j = Math.floor((ay + (by - ay) * q / n) / G); cells.set(i * 4096 + j, [i, j]); } }
    const dist = new Map();
    for (const [i, j] of cells.values()) for (let dj = -haloR; dj <= haloR; dj++) for (let di = -haloR; di <= haloR; di++) { const d = Math.hypot(di, dj); if (d > haloR) continue; const k = (i + di) * 4096 + j + dj, o = dist.get(k); if (!o || d < o[2]) dist.set(k, [i + di, j + dj, d]); }
    const buf = pixBuf(G);
    for (const [i, j, d] of dist.values()) {
      const x = i * G + 1, y = j * G + 1; if (y > clampY || (inside && !inside(x, y))) continue;
      if (d <= coreW) buf.set(i, j, '#ffffff');
      else if (d <= coreW + 1.2) buf.set(i, j, RYU[5]);
      else { const t = (d - coreW - 1.2) / (haloR - coreW - 1.2); if (bay(i, j) < Math.pow(1 - t, deep ? 1.1 : 1.6) * (deep ? 0.95 : 0.85)) buf.set(i, j, deep ? (t < 0.25 ? RYU[4] : t < 0.6 ? RYU[3] : RYU[2]) : (t < 0.4 ? RYU[4] : RYU[3])); }
    }
    buf.flush(null);
  };
  // 속성 구슬: 불 구슬과 같은 모양·도트로, 일부만 용(붉은 구 속 흰 번개)·빙(푸른 구 속 결정 반짝임)·뢰(노란 구 속 흰 번개)가 된다. 모으기의 붉은 구와 같은 모양말이라 따로 놀지 않는다
  const ICE_ORB = ['#0e2c4c', '#1f5a8e', '#3a8ac8', '#6cc0ec', '#b4e6fa', '#e6f8ff', '#ffffff'];
  const ORB6 = { fire: FIRE6, dragon: ['#3a0610', '#7a0c1c', '#c0142c', '#ff5a6a', '#ffb4bc', '#fff4f4'], ice: ['#0e2c4c', '#1f5a8e', '#3a8ac8', '#6cc0ec', '#b4e6fa', '#ffffff'], thunder: ['#3a2a00', '#7a5a00', '#c89a10', '#ffe040', '#fff59a', '#ffffff'] };
  const elemOrbs = (n, rMin, rMax, dim = 1, big = 0) => {
    const kinds = ['fire', 'fire', 'dragon', 'fire', 'ice', 'fire', 'thunder'], list = [];
    for (let q = 0; q < n; q++) { const kd = kinds[q % kinds.length], R = q < big ? rMax + 4 + rnd() * 6 : rMin + rnd() * (rMax - rMin), x = 30 + rnd() * (W - 60), y = 50 + rnd() * 290; if (y + R > clampY) continue; list.push([kd, x, y, R, q]); }
    // 불꽃: 구슬마다 그 속성 색의 불꽃이 위로 타오른다(구슬이 불덩이처럼 보이게). 빙은 끝에 서리 결정, 뢰는 둘레에 튀는 불꽃 알갱이
    const fb = pixBuf(G);
    for (const [kd, x, y, R, q] of list) if (R >= 5) pxFire(fb, x, y + R * 0.55, R * 2.1, R * (2.4 + (q % 3) * 0.4) * dim, ORB6[kd], K + q * 3 + 90, (q % 2 ? -1 : 1) * 0.35);
    fb.flush(null);
    const buf = pixBuf(G);
    for (const [kd, x, y, R, q] of list) orb(buf, x, y, R, K + q + 70, kd === 'dragon' ? RYU : kd === 'ice' ? ICE_ORB : kd === 'thunder' ? ALAT_RAMP.thunder : pal, dim);
    buf.flush(null);
    for (const [kd, x, y, R] of list) { if (kd === 'fire' || R < 7) continue; const inR = (xx, yy) => Math.hypot(xx - x, yy - y) < R * 0.9;
      if (kd === 'ice') { const sb = pixBuf(G); for (const a of [0, Math.PI / 3, -Math.PI / 3]) for (let t = -R * 0.6; t <= R * 0.6; t += 1) { const xx = x + Math.cos(a) * t, yy = y + Math.sin(a) * t; sb.set(Math.floor(xx / G), Math.floor(yy / G), Math.abs(t) < R * 0.25 ? '#ffffff' : ICE_ORB[5]); } sb.flush(null);
        for (let c = 0; c < 2; c++) pxFlake(x + (rnd() - 0.5) * R * 1.6, y - R * (1.8 + rnd() * 1.4), false, '#ffffff', ICE_ORB[4]); } // 결정 반짝임 + 불꽃 끝에 맺힌 서리
      else { const crk = []; for (let c = 0; c < 2; c++) { const a = rnd() * 6.28; crk.push(zigzag(x + Math.cos(a) * R * 0.15, y + Math.sin(a) * R * 0.15, x + Math.cos(a + 2.4) * R * 0.75, y + Math.sin(a + 2.4) * R * 0.75, rnd, 4, R * 0.4)); } glowLine(crk, 0, 1, inR);
        if (kd === 'thunder') for (let c = 0; c < 6; c++) { const a = rnd() * 6.28, rr = R * (1.1 + rnd() * 0.6); ART.p.rect(Math.round((x + Math.cos(a) * rr) / 2) * 2, Math.round((y + Math.sin(a) * rr) / 2) * 2, 2, 2, c % 2 ? '#ffffff' : '#fff59a'); } } } // 구 안의 흰 번개(뢰는 둘레에 튀는 불꽃 알갱이)
  };
  if (stage === 0) { // 모으기 끝: 용암 바닥 · 바닥을 따라 일렁이는 불길 · 붉게 달아오른 핵
    alatTint(key, 0.05, 0.12);
    dotGlow(ex, ey, 300, 190, br.glow[0], 0.2); dotGlow(ex, ey, 160, 110, br.glow[1], 0.26);
    dotGlow(ex, ey, 96, 74, RYU[2], 0.24); // 핵 둘레가 붉게 물든다
    { const buf = pixBuf(G); orb(buf, ex, ey, 34, K, ['#3a0808', '#8a1410', '#d03a14', '#ff7a2a', '#ffb347', '#ffe9a8', '#ffffff'], 1, 0.11); buf.flush(null); } // 에너지 구: 임계 직전의 용암빛(붉은 주황 → 금빛 핵) + 안쪽에서 소용돌이치는 디더링 결
    { const crk = []; for (let q = 0; q < 4; q++) { const a = rnd() * 6.28, r0 = 4 + rnd() * 8, r1 = 26 + rnd() * 16; crk.push(zigzag(ex + Math.cos(a) * r0, ey + Math.sin(a) * r0, ex + Math.cos(a + (rnd() - 0.5)) * r1, ey + Math.sin(a + (rnd() - 0.5)) * r1 * 0.8, rnd, 5, 12)); }
      glowLine(crk, 0, 3, (x, y) => Math.hypot(x - ex, y - ey) < 44); } // 구 안에서만 지직거리는 흰 번개
    embers(36, 130, 330, false);
  } else if (stage === 1) { // 방출: 불똥 → 불덩이가 화면을 삼킴 → 불길 장막
    alatTint(key, 0.05, 0.08);
    ART.p.roundRect(0, 0, W, H, 0, '#1a0606', 0.4); // 어둡게 눌러 폭발이 도드라지게
    const BH = Math.min(H, clampY), SMOKE = ['#1a0d0a', '#2e1610', '#4a1a10'];
    // 불덩이 한 개: 가장자리가 울퉁불퉁하게 부풀고(노이즈로 휘어진 윤곽), 안쪽은 난류가 소용돌이치는 램프(흰 핵 → 노랑 → 주황 → 붉음), 바깥은 연기·그을음이 디더링으로 번진다.
    const fireball = (cx, cy, R, seed, pl0, heat = 1, smoke = true, pat = null) => { const buf = pixBuf(G), M = R * 1.55;
      buf.paint(cx - M, Math.max(0, cy - M), cx + M, Math.min(BH, cy + M), (px, py, i, j) => {
        const dx = px - cx, dy = (py - cy) * 1.05, r = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
        const warp = fbm(px / 60 + seed, py / 60, seed) - 0.5, lobe = fbm(Math.cos(th) * 1.7 + seed, Math.sin(th) * 1.7, seed + 4) - 0.5, edge = R * (0.8 + warp * 0.55 + lobe * 0.7);
        if (r < edge) {
          const t = 1 - r / edge, sw = fbm(px / 15 + warp * 4, py / 15 - warp * 4, seed + 2) - 0.5, rays = Math.sin(th * 9 + lobe * 6) * 0.045 * (1 - t); // 소용돌이 난류 + 가장자리에서 바깥으로 흐르는 가는 결
          const pv = pat ? pat(px, py, i, j, t) : 0; if (typeof pv === 'string') return pv; // 속성 무늬가 색을 직접 지정하면(번개의 하늘색) 그대로 쓴다
          const I = (t * 0.88 + 0.1 + sw * 0.5 + rays) * heat + pv, pl = typeof pl0 === 'function' ? pl0(t, i, j, px, py) : pl0;
          return I < 0.1 && smoke ? SMOKE[Math.min(2, Math.floor(bay(i, j) * 3))] : ramp(pl, I, i, j);
        }
        if (!smoke) return null; const h = (r - edge) / (R * 0.55); // 바깥 연기 고리: 그을음 갈색이 성기게
        return h < 1 && bay(i, j) < Math.pow(1 - h, 1.8) * 0.8 ? SMOKE[Math.min(2, Math.floor(bay(i + 1, j + 2) * 3))] : null;
      }); buf.flush(null); };
    // 속성 표현: 색은 불꽃색 그대로 두고, 불덩이 바깥쪽 결(디더링 무늬)로 속성을 나타낸다. 화면 위치에 따라 완만하게 속성이 바뀌고(저주파 노이즈) 경계는 디더링으로 풀린다.
    //   용 = 어두운 균열 + 갈라진 틈의 열기 · 불 = 무늬 없음 · 번개 = 흰 번개 결(가는 능선) · 얼음 = 격자 결정 + 서리 알갱이 · 물 = 겹겹의 물결 파문
    const pat = (px, py, i, j, t) => {
      const amp = Math.max(0, Math.min(1, (0.86 - t) / 0.45)); if (amp <= 0) return 0; // 가운데 핵은 깨끗하게(번개·얼음은 amp와 상관없이 또렷하게 그린다)
      const nn = Math.max(0, Math.min(1, (fbm(px / 300 + 3, py / 260, K + 17) - 0.3) / 0.4)), jt = (bay(i, j) - 0.5) * 0.1, kk = [0.14, 0.41, 0.7, 0.85].filter(T => nn + jt > T).length; // 속성 구간 비율: 용 14% · 불 27% · 번개 29% · 얼음 15% · 물 15%(경계는 디더링으로 풀린다)
      if (kk === 0) { const e = Math.abs(fbm(px / 26, py / 26, K + 30) - 0.5); return e < 0.028 ? -0.42 * amp : e < 0.05 ? 0.22 * amp : 0; }
      if (kk === 2) { // 번개: 몸 중심에서 바깥으로 지그재그로 튀는 방전 줄기 — 반지름 방향으로 길게 늘인 노이즈 능선 + 반지름마다 꺾이는 흔들림 + 중간중간 끊김
        const dx = px - ex, dy = (py - ey) * 1.08, r = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
        const zig = (fbm(r / 15 + 3, th * 2.5, K + 41) - 0.5) * 1.1, e = Math.abs(fbm(th * 7 + zig, r / 150, K + 40) - 0.5), seg = fbm(r / 52 + 9, th * 4, K + 50) > 0.5;
        const v = e * (260 / Math.max(r, 130)) * (seg ? 1 : 3.2); // 먼 곳일수록 가늘게, 끊긴 구간은 거의 사라진다
        if (v < 0.011) return '#ffffff';
        if (v < 0.022) return '#d6f1ff'; // 연한 하늘빛 흰색
        if (v < 0.038) return bay(i, j) < 0.55 ? '#7cc8ff' : '#3c94f0'; // 하늘색 → 파랑 테두리
        if (v < 0.075) return bay(i, j) < (0.075 - v) / 0.037 * 0.75 ? 0.3 : 0; // 줄기 둘레가 번쩍이며 밝아지는 빛무리
        return 0;
      }
      if (kk === 3) return 0; // 얼음은 가운데가 아니라 화면 테두리가 살짝 어는 것으로 표현한다(아래 frostEdge)
      if (kk === 4) { const rp = Math.sin(Math.hypot(px - ex, (py - ey) * 1.1) / 7 + (fbm(px / 50, py / 50, K + 5) - 0.5) * 7); return rp > 0.78 ? 0.22 * amp : rp < -0.86 ? -0.16 * amp : 0; }
      return 0;
    };
    for (let q = 0; q < 10; q++) fireball(40 + rnd() * (W - 80), 150 + rnd() * (H - 190), 90 + rnd() * 70, 20 + q * 7, pal, 0.95, true, pat); // 화면 곳곳에서 번지는 불덩이들
    fireball(ex, ey, 560, 3, pal, 1.05, true, pat); // 화면 전체를 삼키는 주 불덩이
    fireball(ex - 6, ey - 4, 170, 9, [pal[3], pal[4], pal[5], pal[6], '#ffffff'], 1.1, false); // 뜨거운 핵(흰빛)
    { const buf = pixBuf(G); // 충격파 고리 세 겹: 앞쪽(바깥) 가장자리는 흰 심으로 밝고 뒤쪽으로 갈수록 붉게 흐려지는 디더링 띠 — 군데군데 노이즈로 끊어져 찢긴 파동처럼 보인다
      buf.paint(0, 0, W, BH, (px, py, i, j) => {
        const r = Math.hypot(px - ex, (py - ey) * 1.08);
        for (const [R0, w] of [[300, 18], [450, 26], [610, 32]]) {
          const d = r - R0; if (d < -w || d > w * 0.3) continue;
          const gap = fbm(px / 34 + R0, py / 34, K + R0 / 50) > 0.34 ? 1 : 0.3, t = (d + w) / (w * 1.3); // t: 0(뒤쪽 끝) → 1(앞쪽 가장자리)
          if (d > -w * 0.08 && d < w * 0.12 && gap === 1) return '#ffffff'; // 앞쪽 가장자리의 흰 심
          if (bay(i, j) < Math.pow(t, 1.6) * 1.15 * gap) return ramp([pal[1], pal[2], pal[3], pal[4], pal[5]], t, i, j);
          if (d > w * 0.12 && bay(i, j) < 0.35) return pal[1]; // 앞쪽 바깥에 남는 어두운 잔상 알갱이
        }
        return null;
      }); buf.flush(null); }
    { const buf = pixBuf(G), N = 96, sp = Array.from({ length: N }, (_, n) => ({ a: (n + rnd()) / N * 6.2832, r0: 130 + rnd() * 230, L: 140 + rnd() * 420, w: 1.3 + rnd() * 2.4, on: rnd() < 0.62 })); // 충격 줄기: 몸에서 바깥으로 뻗는, 끝이 뾰족하게 줄어드는 도트 줄기(머리는 흰색 → 꼬리로 갈수록 붉고 성김)
      buf.paint(0, 0, W, BH, (px, py, i, j) => {
        const dx = px - ex, dy = (py - ey) * 1.08, r = Math.hypot(dx, dy); if (r < 120) return null;
        const th = (Math.atan2(dy, dx) + 6.2832) % 6.2832, b0 = Math.floor(th / 6.2832 * N);
        for (let o = -1; o <= 1; o++) {
          const m = sp[(b0 + o + N) % N]; if (!m.on) continue;
          const u = (r - m.r0) / m.L; if (u < 0 || u > 1) continue;
          let da = Math.abs(th - m.a); if (da > 3.1416) da = 6.2832 - da;
          const half = m.w * (1 - u * 0.85), perp = r * Math.sin(da); // 폭: 시작이 굵고 끝으로 갈수록 가늘게
          if (perp > half) continue;
          const core = perp < half * 0.4; // 가운데 심은 밝게
          if (bay(i, j) > (1 - u) * 1.1 + 0.08) continue; // 끝으로 갈수록 디더링으로 흩어진다
          return core ? (u < 0.5 ? '#ffffff' : pal[5]) : (u < 0.55 ? pal[4] : pal[2]);
        }
        return null;
      }); buf.flush(null); }
    embers(60, 0, 620, true);
    if (sup) { // 억제 성공: 카드 위에 육각 무늬 방벽이 불길을 막는다
      const buf = pixBuf(G); buf.paint(0, 324, W, 384, (px, py, i, j) => { const yb = WALL_Y + Math.sin(px / 46) * 5, d = Math.abs(py - yb); if (d > 12) return null; return ramp(ice, 0.95 - d / 12 * 0.45 + (((i + (j & 1) * 2) % 5 === 0) ? 0.1 : 0), i, j); }); buf.flush('#0a2440');
      const sb = pixBuf(G); for (const [tx] of targets) pxBurst(sb, tx, WALL_Y, 34, ice, rnd); sb.flush('#0a2440');
      dotGlow(W / 2, WALL_Y, 440, 70, '#9ad0ff', 0.6);
    } else { // 전멸: 카드마다 불길이 덮치고 가장자리가 붉게
      alatTint('fire', 0.05, 0.1);
    }
  } else if (stage === 2) { // 식음: 옅은 불길 줄기와 붉은 핵, 카드에 남은 그을음
    alatTint(key, 0.04, 0.12);
    dotGlow(ex, ey, 300, 190, br.glow[0], 0.4);
    { const buf = pixBuf(G); // 식어 가는 열기: 바닥에서 올라오는 붉은 기운이 위로 갈수록 디더링으로 성기게 사라지고, 위쪽엔 연기
      buf.paint(0, 112, W, Math.min(H, clampY), (px, py, i, j) => {
        const f = (py - 112) / (H - 112), n = fbm(px / 46, py / 30 - K * 0.3, K + 4) - 0.5, heat = Math.pow(f, 1.6) * 0.95 + n * 0.3 - 0.12, smoke = (1 - f) * 0.35 + n * 0.25 - 0.12;
        if (heat > 0.08 && bay(i, j) < heat * 1.1) return ramp(pal, 0.1 + heat * 0.65, i, j);
        if (smoke > 0.05 && bay(i, j) < smoke) return ['#0e0706', '#1c0d0a', '#2e1610'][Math.min(2, Math.floor(bay(i, j) * 3))];
        return null;
      }); buf.flush(null); }
    embers(80, 100, 560, false); // 식음: 이미 방출한 뒤라 입(몸 중심)의 불덩이는 그리지 않는다
    if (sup) { const buf = pixBuf(G); buf.paint(0, 330, W, 372, (px, py, i, j) => { const yb = WALL_Y + Math.sin(px / 46) * 5, d = Math.abs(py - yb); return d > 6 || bay(i, j) > 0.5 ? null : ramp(ice, 0.8 - d / 12, i, j); }); buf.flush(null); }
  } else { // 여운: 바닥에 남은 불과 불씨
    alatTint(key, 0.03, 0.1);
    embers(50, 100, 560, false);
  }
}

// 알바트리온 분노(몬스터 뒤): 검붉은 열기 + 떠오르는 붉은 불씨. 등 뒤 불길과 몸 둘레 윤곽선은 그리지 않는다(분노 외형은 붉은 눈·날개 균열이 맡는다).
function alatRageAura(cx, cy) {
  const rnd = seedRng(ART.energyTick + 21);
  haze(cx, cy + 10, 170, '#8a0a14', 0.12); haze(cx, cy + 14, 112, '#c8141c', 0.12);
  for (let i = 0; i < 24; i++) dot(cx + (rnd() - 0.5) * 350, cy - 76 + rnd() * 160, 3 + Math.floor(rnd() * 3), i % 3 ? '#ff4a3a' : '#ffb090');
}

// ── 알바트리온 속성 기술 연출(몬스터헌터 알바트리온 참고) ──
// 흉성 습격 폭발과 같은 결: 화면 색 번쩍임 + 몬스터 칸을 채우는 큰 연출 + 맞은 카드 아이콘 둘레의 작은 타격.
// 모든 모양은 4px 도트로 칠한다(부드러운 잡음으로 형태, 순서 디더링으로 색 경계, 어두운 외곽선으로 도트 그림 느낌).
const ALAT_FX = ['alflame', 'alwater', 'albolt', 'alice', 'aldragon'];
const ALAT_MOVE_COLOR = { alflame: '#ff8c23', alwater: '#46cdff', albolt: '#f0f546', alice: '#82d7ff', aldragon: '#e8407a' }; // 기술 띠 테두리 색(속성)
const ALAT_RAMP = {
  fire: ['#3a0606', '#7a0c0c', '#c01a10', '#e8401c', '#ff7a2a', '#ffb347', '#ffe28a', '#fffbe8'],
  water: ['#0a1a48', '#123c90', '#1e64d0', '#3c94f0', '#7cc8ff', '#c4ecff', '#ffffff'],
  thunder: ['#3a2a00', '#7a5a00', '#c89a10', '#f0c820', '#ffe040', '#fff59a', '#ffffff'],
  ice: ['#12345a', '#245a88', '#3c86b8', '#6cb4dc', '#a8dcf2', '#dcf4ff', '#ffffff'],
  dragon: ['#12041a', '#36093a', '#6e1250', '#b0185a', '#e8407a', '#ffa0d0', '#ffffff'],
  none: ['#16141e', '#2a2838', '#43405a', '#66627f', '#908ca8', '#c4c0d8', '#f4f2ff'], // 무속성(모집 로비·결과·전투 시작): 은빛 보랏빛
};
const ALAT_LINE = { none: '#0c0a14', fire: '#1e0404', water: '#06102e', thunder: '#241a00', ice: '#0a2440', dragon: '#0a0210' };
const ALAT_TINT = { none: ['#b8b4d0', '#14121e'], fire: ['#ff3a14', '#5a0000'], water: ['#1a6aff', '#001440'], thunder: ['#fff04a', '#3a3000'], ice: ['#9ae4ff', '#08304a'], dragon: ['#c0186a', '#1a0020'] };
// 화면 전체 색 번쩍임 + 가장자리를 어둡게(비네팅)
function alatTint(el, tint = 0.14, vig = 0.06) {
  const [tc, vc] = ALAT_TINT[el];
  ART.p.roundRect(0, 0, W, H, 0, tc, tint);
  for (let k = 0; k < 6; k++) {
    const t = 110 - k * 17, sd = 150 - k * 24;
    ART.p.roundRect(0, 0, W, t, 0, vc, vig); ART.p.roundRect(0, H - t, W, t, 0, vc, vig);
    ART.p.roundRect(0, 0, sd, H, 0, vc, vig); ART.p.roundRect(W - sd, 0, sd, H, 0, vc, vig);
  }
}
// 알바트리온 기술 연출 — 모두 화면 뒤 배경을 가로지르는 큰 연출이지만, 기술마다 모양과 방향이 다르다.
//   화염: 입에서 아래로 원근으로 퍼지는 브레스 / 물: 입에서 좌우 화면 끝까지 가로지르는 물살
//   낙뢰: 먹구름에서 화면을 세로로 가르는 번개 기둥들 / 서리: 몸에서 사방으로 터지는 얼음 창 / 용: 화면 전체를 휘감는 소용돌이
// layer 'field' = 몬스터 칸 층(카드·말풍선·현황 패널보다 아래), 'hit' = 맨 위(맞은 카드 타격·입자·화면 색)
// mx,my: 몬스터 가운데, targets: 맞은 카드 아이콘 가운데 [x, y]
const ALAT_FX_EL = { alflame: 'fire', alwater: 'water', albolt: 'thunder', alice: 'ice', aldragon: 'dragon' };
function alatOverlay(fx, mx, my, targets, layer) {
  const el = ALAT_FX_EL[fx]; if (!el) return;
  const rnd = seedRng(ART.energyTick * 5 + (layer === 'hit' ? 17 : 3) + mx), k0 = Math.floor(seedRng(ART.energyTick)() * 50), oy = my - 8, floorY = 340; // oy: 알바트리온 그림의 입 높이
  const R = ALAT_RAMP[el], B = BREATH[el], buf = pixBuf(), field = layer === 'field';
  const ts = targets.length ? targets : [[mx, CARD_Y + 86]];
  if (el === 'fire') {
    if (field) { breathField('fire', mx, oy, mx, H, 600, k0, rnd); return; }
    for (const [tx, ty] of targets) { cardBorderFx('fire', tx, k0, rnd); pxFire(buf, tx, ty + 32, 72, 52, FIRE6, tx + 7); buf.flush(ALAT_LINE.fire); }
    breathMotes('fire', mx, oy, mx, H, 600, rnd, 46);
  } else if (el === 'water') {
    // 소용돌이 해류: 입에서 터진 물이 나선으로 회전하는 터널이 되어 화면 전체를 감싸며 다가온다.
    // 가운데(몬스터)는 소용돌이의 눈, 바깥으로 갈수록 물결 고리(파도 마루)의 간격이 넓어져 관객 쪽으로 밀려오는 원근이 생긴다
    const cy = oy + 6;
    if (field) {
      ART.p.roundRect(0, 0, W, H, 0, B.dark, 0.5);
      buf.paint(0, 112, W, H, (x, y, i, j) => {
        const dx = x - mx, dy = (y - cy) / 0.72, r = Math.hypot(dx, dy);
        if (r < 80) return null; // 소용돌이 눈: 몬스터가 보이게 비워 둔다
        if (r < 92) return fbm(x / 6, y / 6, k0) > 0.4 ? '#ffffff' : R[5]; // 소용돌이 눈의 거품 테
        const th = Math.atan2(dy, dx), lr = Math.log(r / 80) / Math.log(1.55), tw = th + lr * 0.75;
        const fr = (((lr - 0.12 * (k0 % 7)) % 1) + 1) % 1, cn = fbm(Math.cos(th) * 3 + 7, Math.sin(th) * 3 + lr * 2, k0 + 2);
        if (fr < 0.12 + (cn - 0.5) * 0.14) return fbm(x / 7, y / 7, k0 + 3) > 0.35 ? '#ffffff' : R[5]; // 다가오는 파도 마루
        const st = fbm(Math.cos(tw) * 3 + lr * 0.4, Math.sin(tw) * 3 + lr * 1.8, k0), swirl = Math.sin(tw * 6 - lr * 2) * 0.5 + 0.5;
        return ramp(R, 0.16 + (1 - fr) * 0.34 + swirl * 0.22 + (st - 0.5) * 0.5, i, j);
      });
      buf.flush(null);
      speedLines(mx, cy, 60, 100, 620, B.ray, rnd, 0.72, 110, H);
      return;
    }
    for (const [tx, ty] of targets) { cardBorderFx('water', tx, k0, rnd); }
    scatterMotes(B.mote, B.tail, rnd, 16, (x, y) => { const dx = x - mx, dy = y - cy, d = Math.hypot(dx, dy) || 1; return [dx / d, dy / d]; });
  } else if (el === 'thunder') {
    // 천뢰 낙하: 먹구름이 소용돌이치며 갈라지고, 화면을 세로로 가르는 빛기둥이 맞은 사람 앞 바닥에 꽂힌다.
    // 꽂힌 자리엔 빛의 반구가 솟고, 두꺼운 충격파 고리가 원근으로 커지며 파티 쪽으로 밀려온다
    const gx = ts[0][0], gy = floorY - 2, top = 112;
    if (field) {
      ART.p.roundRect(0, 0, W, H, 0, B.dark, 0.62);
      for (let q = 0; q < 50; q++) { const x = rnd() * W, y = 200 + rnd() * 430, len = 10 + rnd() * 16; for (let s = 0; s < len; s += AG) ART.p.rect(snap(x - s * 0.35), snap(y + s), AG, AG, '#2a3450'); } // 옅은 비
      const storm = ['#04050a', '#0c1022', '#181e36', '#2a3250', '#4a4e60', '#a8984e', '#f0e488', '#ffffff'];
      buf.paint(0, top, W, 250, (x, y, i, j) => { // 먹구름: 기둥 위에서 소용돌이치고 밑면이 달아오른다
        const dx = x - gx, dy = (y - top) * 2.2, r = Math.hypot(dx, dy), sw = Math.atan2(dy, dx) * 2 + r / 60;
        const dens = fbm(Math.cos(sw) * 2 + x / 140, Math.sin(sw) * 2 + y / 40, k0) * 1.35 - (y - top) / 120 + (fbm(x / 20, y / 14, k0 + 3) - 0.5) * 0.3;
        if (dens < 0.2) return null;
        const lit = Math.max(0, 1 - r / 260) * (0.4 + (y - top) / 160);
        return ramp(storm, Math.min(1, dens * 0.7 + lit * 0.9), i, j);
      });
      buf.flush(null);
      dotGlow(gx, 230, 190, 240, B.glow[0], 0.32, top); dotGlow(gx, gy, 320, 90, B.glow[1], 0.4, top);
      buf.paint(gx - 120, top, gx + 120, gy + 4, (x, y, i, j) => { // 빛기둥: 흰 심 + 아래로 흐르는 결 + 가장자리는 지직거리며 흩어짐
        const t = (y - top) / (gy - top), hw = 40 + 22 * t, u = (x - gx + Math.sin(y / 23 + k0) * 6) / hw, au = Math.abs(u);
        if (au > 1.25) return null;
        if (au < 0.3 + 0.06 * Math.sin(y / 9)) return au < 0.18 || fbm(x / 6, y / 10, k0 + 9) > 0.45 ? '#ffffff' : R[5];
        const st = fbm(u * 7 + 3, y / 70, k0 + 5), flick = Math.sin(y / 5 + k0) > 0.8 ? 0.12 : 0;
        const v = (1 - au) * 0.95 + (st - 0.5) * 0.5 + flick;
        if (au > 0.85 && bay(i, j) > (1.25 - au) * 2.2) return null;
        return v > 0.12 ? ramp(R, Math.min(1, v + 0.1), i, j) : null;
      });
      buf.flush(null);
      buf.paint(gx - 170, gy - 110, gx + 170, gy + 6, (x, y, i, j) => { // 꽂힌 자리에서 솟는 빛의 반구
        const d = Math.hypot((x - gx) / 160, (y - gy) / 100); if (d > 1 || y > gy + 4) return null;
        if (d > 0.82 && bay(i, j) > (1 - d) * 5) return null;
        return ramp(R, 1.05 - d * 0.75 + (fbm(x / 12, y / 12, k0 + 6) - 0.5) * 0.3, i, j);
      });
      buf.flush(null);
      for (const [rx, ry, w, v] of [[240, 42, 26, 0.95], [440, 80, 40, 0.7]]) { // 두꺼운 충격파 고리(앞쪽이 밝고 뒤로 흐려짐)
        buf.paint(gx - rx - w, gy - ry - w, gx + rx + w, gy + ry + w, (x, y, i, j) => {
          const d = Math.hypot((x - gx) / rx, (y - gy) / ry), b = (d - 1) * rx; if (Math.abs(b) > w / 2 || y < top + 4) return null;
          const f = 1 - Math.abs(b) / (w / 2), front = y > gy ? 1 : 0.22;
          return bay(i, j) < f * 1.7 * front ? ramp(R, (v * f + (fbm(x / 9, y / 9, k0 + 2) - 0.5) * 0.3) * front + 0.1, i, j) : null;
        });
      }
      buf.flush(null);
      const main = zigzag(gx + (rnd() - 0.5) * 30, top, gx, gy, rnd, 11, 36), paths = [[main, 1]];
      for (let b = 0; b < 4; b++) { const s = main[2 + b * 2], sd = b % 2 ? 1 : -1; paths.push([zigzag(s[0], s[1], s[0] + sd * (40 + rnd() * 50), s[1] + 20 + rnd() * 40, rnd, 5, 16), 0]); } // 기둥에서 뻗는 곁가지
      pxStrike(paths, R, ALAT_LINE.thunder, 6);
      buf.paint(gx - 300, gy - 60, gx + 300, gy + 40, (x, y, i, j) => { // 꽂힌 자리: 흰 심이 달아오른 납작한 타원 + 가로로 길게 뻗는 섬광 + 짧은 세로 섬광(외곽선 없이 빛만)
        const dx = Math.abs(x - gx), dy = Math.abs(y - gy), core = Math.hypot(dx / 84, dy / 24);
        if (core < 1) return core < 0.55 ? '#ffffff' : (bay(i, j) < (1 - core) * 2.4 ? '#ffffff' : R[5]);
        const hf = 1 - dx / 290; if (hf > 0 && dy < 2 + 6 * hf) return bay(i, j) < hf * 1.6 ? (dy < 4 ? '#ffffff' : R[5]) : null;
        const vf = 1 - dy / 56; if (vf > 0 && dx < 2 + 5 * vf && y < gy) return bay(i, j) < vf * 1.6 ? '#ffffff' : null;
        return null;
      });
      buf.flush(null);
      for (let q = 0; q < 16; q++) { const a = -Math.PI * (0.05 + rnd() * 0.9), d = 50 + rnd() * 90, x = gx + Math.cos(a) * d * 1.6, y = gy + Math.sin(a) * d * 0.7; ART.p.rect(snap(x), snap(y), 4, 4, rnd() < 0.5 ? '#ffffff' : R[5]); } // 튀는 불꽃
      for (let q = 0; q < 22; q++) { const a = -Math.PI * (0.08 + rnd() * 0.84), d = 70 + rnd() * 170, x = gx + Math.cos(a) * d * 1.5, y = gy + Math.sin(a) * d, sz = 8 + Math.floor(rnd() * 3) * 4; if (y < top) continue; ART.p.rect(snap(x), snap(y), sz, sz, '#16140c'); ART.p.rect(snap(x), snap(y), sz / 2, sz / 2, '#f0c820'); } // 튀어 오르는 바닥 파편
      speedLines(gx, gy, 46, 140, 640, B.ray, rnd, 0.5, top, H);
      return;
    }
    for (const [tx] of targets) cardBorderFx('thunder', tx, k0, rnd);
    ART.p.roundRect(0, 0, W, H, 0, '#fffbe0', 0.12);
    scatterMotes(B.mote, B.tail, rnd, 30, (x, y) => { const dx = x - gx, dy = y - gy, d = Math.hypot(dx, dy) || 1; return [dx / d, dy / d]; });
  } else if (el === 'ice') {
    // 빙결 해일: 입에서 냉기 줄기가 바닥으로 내리꽂히자, 그 자리부터 얼음 결정 무리가 파도처럼 파티 쪽으로 밀려온다.
    // 먼 줄은 작고 푸르스름하게 어둡고, 가까운 줄일수록 거대하고 밝다. 맨 앞 마루에선 하얀 냉기와 얼음 파편이 터져 흩날린다
    const hz = 292, deep = ['#06142a', '#0c2440', '#163a60', '#245a88', '#3c86b8', '#6cb4dc', '#a8dcf2'];
    if (field) {
      ART.p.roundRect(0, 0, W, H, 0, B.dark, 0.48);
      dotGlow(mx, hz + 20, 460, 110, B.glow[0], 0.5, 112);
      buf.paint(20, hz, W - 20, CARD_Y + 4, (x, y, i, j) => { const a = Math.atan2(x - mx, y - hz + 30), crack = Math.abs(Math.sin(a * 15 + fbm(x / 40, y / 40, k0) * 3)) > 0.965; return crack ? R[1] : ramp(deep, 0.35 + fbm(x / 30, y / 10, k0 + 4) * 0.4, i, j); }); // 얼어붙은 바닥
      buf.flush(null);
      buf.paint(mx - 90, oy + 20, mx + 90, hz + 16, (x, y, i, j) => { // 입에서 바닥으로 내리꽂는 냉기 줄기
        const t = (y - oy - 20) / (hz + 10 - oy - 20); if (t < 0 || t > 1) return null;
        const hw = 14 + 56 * Math.pow(t, 1.2), au = Math.abs(x - mx + (fbm(y / 18, 2, k0) - 0.5) * 16 * t) / hw; if (au > 1.15) return null;
        if (au > 0.8 && bay(i, j) > (1.15 - au) * 2.6) return null;
        return au < 0.2 ? '#ffffff' : ramp(R, 1 - au * 0.6 + (fbm(x / 8, y / 14, k0 + 8) - 0.5) * 0.35, i, j);
      });
      buf.flush(null);
      const N = 6;
      for (let k = 0; k < N; k++) { // 뒤 줄부터: 무리 지어(한 무리 2~4개를 부채꼴로), 사이사이 빈자리
        const z = k / (N - 1), by = hz + 8 + Math.pow(z, 1.3) * 58, s = 0.35 + Math.pow(z, 1.5) * 2.3, gap = 80 + z * 120, n = Math.ceil(W / gap) + 2;
        const pal = z < 0.5 ? deep : R; // 먼 줄은 어둡고 푸르게(공기 원근)
        for (let q = 0; q < n; q++) {
          if (hash2(k, q, k0 + 9) < 0.22) continue;
          const cx = mx + (q - (n - 1) / 2) * gap + (hash2(k, q, k0) - 0.5) * gap * 0.6;
          if (k < 3 && Math.abs(cx - mx) < 70) continue; // 몬스터 발밑 바로 앞은 비워 몸이 보이게
          const cnt = 2 + Math.floor(hash2(q, k, k0 + 3) * 3), big = (30 + hash2(q, k, k0 + 1) * 34) * s;
          for (let c = 0; c < cnt; c++) {
            const f = cnt === 1 ? 0 : c / (cnt - 1) - 0.5, h = big * (c === Math.floor(cnt / 2) ? 1 : 0.45 + hash2(c, q, k0 + 4) * 0.35);
            pxCrystal(buf, cx + f * big * 0.35, by, h, 8 + h * 0.26, f * 0.9 + (cx - mx) / 1300, pal);
          }
        }
        buf.flush(ALAT_LINE.ice);
      }
      buf.paint(0, CARD_Y - 70, W, CARD_Y + 4, (x, y, i, j) => { // 맨 앞 마루에서 터지는 하얀 냉기
        const h = 50 + fbm(x / 50, 1, k0 + 11) * 40, d = (CARD_Y + 4 - y) / h; if (d > 1) return null;
        return bay(i, j) < (1 - d) * 0.85 * (0.5 + fbm(x / 16, y / 16, k0 + 12)) ? (d < 0.4 ? '#ffffff' : '#dcf4ff') : null;
      });
      buf.flush(null);
      return;
    }
    for (const [tx, ty] of targets) { cardBorderFx('ice', tx, k0, rnd); for (const [dx, h, a] of [[-50, 30, -0.35], [-34, 20, -0.7], [50, 30, 0.35], [34, 20, 0.7]]) pxCrystal(buf, tx + dx, ty + 30, h, 12 + h * 0.12, a, R); buf.flush(ALAT_LINE.ice); }
    for (let q = 0; q < 16; q++) { const x = rnd() * W, y = CARD_Y - 120 + rnd() * 160, h = 10 + rnd() * 16; pxCrystal(buf, x, y, h, 6 + h * 0.3, (rnd() - 0.5) * 3, R); } // 날아드는 얼음 파편
    buf.flush(ALAT_LINE.ice);
    for (let q = 0; q < 14; q++) { const x = snap(rnd() * W), y = snap(130 + rnd() * 480), L = 8 + Math.floor(rnd() * 3) * 4; ART.p.rect(x - L, y, L * 2 + 4, 4, '#ffffff'); ART.p.rect(x, y - L, 4, L * 2 + 4, '#ffffff'); ART.p.rect(x - 4, y - 4, 12, 12, '#dcf4ff'); ART.p.rect(x, y, 4, 4, '#ffffff'); } // 반짝임
    for (let q = 0; q < 22; q++) pxFlake(rnd() * W, 120 + rnd() * 500, rnd() < 0.4);
  } else if (el === 'dragon') {
    // 정면 광선: 입에서 쏜 굵은 광선이 화면(파티)을 정면으로 꿰뚫는다 — 흰 심, 붉고 검은 동심원, 방사 줄무늬가 화면을 채우고 테두리엔 붉은 번개
    const cx = mx, cy = oy + 8;
    if (field) {
      ART.p.roundRect(0, 0, W, H, 0, B.dark, 0.62);
      const edgeAt = (th) => 330 * (0.85 + 0.3 * fbm(Math.cos(th) * 2 + 3, Math.sin(th) * 2 + 3, k0));
      buf.paint(0, 112, W, H, (x, y, i, j) => {
        const dx = x - cx, dy = (y - cy) / 0.8, r = Math.hypot(dx, dy), th = Math.atan2(dy, dx), edge = edgeAt(th);
        if (r > edge) return r < edge + 150 && bay(i, j) < 0.5 * (1 - (r - edge) / 150) * (0.4 + 0.6 * (Math.sin(th * 14 + fbm(Math.cos(th) * 5, Math.sin(th) * 5, k0 + 4) * 4) * 0.5 + 0.5)) ? B.edge[hash2(i, j, k0) < 0.5 ? 1 : 2] : null;
        const q = r / edge; if (q < 0.15) return '#ffffff';
        const streak = Math.sin(th * 22 + fbm(Math.cos(th) * 4, q * 3, k0 + 2) * 5) * 0.5 + 0.5, ring = Math.sin(q * 26 - k0) > 0.86 ? 0.16 : 0;
        return ramp(R, 1 - q * 0.88 + (streak - 0.5) * 0.4 * q + ring, i, j);
      });
      buf.flush(null);
      speedLines(cx, cy, 70, 120, 640, B.ray, rnd, 0.8, 110, H);
      const arcs = [];
      for (let q = 0; q < 8; q++) { const a0 = rnd() * Math.PI * 2, pts = []; for (let s = 0; s <= 6; s++) { const a = a0 + s * 0.1, rr = edgeAt(a) * (0.95 + rnd() * 0.12); const y = cy + Math.sin(a) * rr * 0.8; if (y < 116) break; pts.push([cx + Math.cos(a) * rr, y]); } if (pts.length > 2) arcs.push([pts, q < 3 ? 1 : 0]); } // 광선 테두리를 기는 붉은 번개
      pxStrike(arcs, RED_BOLT, '#14000a', 4);
      return;
    }
    for (const [tx] of targets) cardBorderFx('dragon', tx, k0, rnd);
    scatterMotes(B.mote, B.tail, rnd, 44, (x, y) => { const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1; return [dx / d, dy / d]; });
  }
  alatTint(el, 0.07, 0.05);
}

// 알바트리온 기술 움직임: 정지 그림이라도 위치·크기·잔상으로 동작이 보이게 한다(이전 위치에 잔상, 진행 방향에 속도선).
//   브레스(화염·물·서리): 뒤로 젖혔다 앞으로 숙이며 내뿜음 / 낙뢰: 날개를 펴고 위로 솟구침 / 용의 숨결: 크게 부풀며 앞으로 / 발톱: 앞으로 돌진 / 필살(에스카톤): 선택 화면에서 떨며 떠오르고, 결과에선 내리꽂음
function alatMotion(fx, charging, cx, cy, turn) {
  // 몬스터가 연출 앞으로 튀어나와 커지지 않게: 크기·앞뒤 이동 없이 제자리에서 살짝 떠오르며 날갯짓하듯 위아래로만 움직인다(잔상·속도선 없음)
  const j = (k) => ((turn * 7 + k * 13) % 5) - 2; // 턴마다 다른 작은 떨림
  if (charging) return { x: cx + j(1) * 2, y: cy - 6 + j(2), s: 1, ghosts: [] };
  if (fx === 'smash') return { x: cx, y: cy - 4, s: 1, ghosts: [] };
  if (fx === 'attack') return { x: cx + 8, y: cy - 2, s: 1, ghosts: [] };
  if (ALAT_FX.includes(fx)) return { x: cx, y: cy - 8, s: 1, ghosts: [] };
  return null;
}
function alatStreaks({ x, y, dir }) { // 움직임 방향 속도선: dir 1 앞(아래)·-1 위·0 사방
  const col = ['#ffffff', '#cfc8e0', '#8a82a0'];
  for (let q = 0; q < 14; q++) {
    const sx = x + (q - 6.5) * 18 + ((q * 37) % 9) - 4, len = 16 + ((q * 53) % 22);
    const y0 = dir >= 0 ? y - 70 - ((q * 29) % 20) : y + 30 + ((q * 29) % 20);
    for (let t = 0; t < len; t += 4) if ((t / 4 + q) % 3) ART.p.rect(Math.round(sx / 4) * 4, Math.round((y0 + (dir >= 0 ? t : -t)) / 4) * 4, 4, 4, col[Math.min(2, Math.floor(t / (len / 3)))]);
  }
}
// 입 앞에서 아래로 짧게 퍼지는 숨결(몸 앞에 그린다): 입 속 빛 → 좁은 원뿔 → 흩어지는 입자. 몸통을 가리지 않게 짧고 가늘게
function alatMouthBurst(el, x, y, up) {
  const R = ALAT_RAMP[el], buf = pixBuf(), k = Math.floor(seedRng(ART.energyTick + 9)() * 50);
  buf.paint(x - 30, y - 4, x + 30, y + 46, (px, py, i, j) => {
    const t = (py - y) / 40; if (t < 0 || t > 1) return null;
    const hw = 4 + 20 * Math.pow(t, 0.9), a = Math.abs(px - x + (fbm(py / 9, 1, k) - 0.5) * 6 * t) / hw; if (a > 1) return null;
    if (bay(i, j) > (1 - t * 0.85) * 1.15) return null; // 끝으로 갈수록 성기게 흩어짐
    return ramp(R, 1 - a * 0.7 - t * 0.12, i, j);
  });
  buf.flush(null);
  for (let q = 0; q < 10; q++) { const t = 0.2 + ((q * 37) % 8) / 10, off = (((q * 53) % 9) - 4) * (3 + t * 4); ART.p.rect(Math.round((x + off) / 4) * 4, Math.round((y + t * 52) / 4) * 4, 4, 4, q % 2 ? '#ffffff' : R[R.length - 2]); }
}
// 알바트리온 전용 배경: 원작 알바트리온 전장 '깊숙한 골짜기' — 켜켜이 쌓인 주황빛 암벽이 좁은 틈으로 갈라져 하늘의 빛줄기가 쏟아지고,
// 왼쪽 벽에는 폭포와 물안개, 바닥은 모래빛 땅. 칸 안쪽에만 그린다(몬스터는 이 위에 그린다).
function alatCanyon(y, h, fullBleed = false, pal = null) { // pal: { ROCK, SKY, FLOOR } 로 속성 색 골짜기를 칠한다(에스카톤) // fullBleed: 화면 전체 배경이면 폭포를 뺀다(세로로 너무 길어 어색)
  const x0 = 24, x1 = W - 24, top = y + 4, bot = y + h - 4, gy = bot - 44, slitX = 478;
  const ROCK = pal?.ROCK ?? ['#120a08', '#26150f', '#3f2417', '#5e3a22', '#8a5832', '#b97c46', '#dfa468'];
  const k = 7;
  const edgeL = (yy) => slitX - 112 + (yy - top) * 0.2 + (fbm(yy / 18, 1.3, k) - 0.5) * 40; // 틈의 왼쪽 가장자리(들쭉날쭉)
  const edgeR = (yy) => slitX + 120 - (yy - top) * 0.22 + (fbm(yy / 16, 4.1, k + 2) - 0.5) * 40;
  const buf = pixBuf();
  buf.paint(x0, top, x1, bot, (x, yy, i, j) => {
    if (yy > gy + 2) { // 모래빛 바닥: 틈에서 쏟아진 빛 아래가 밝다
      const lit = Math.max(0, 1 - Math.abs(x - slitX) / 330), n = fbm(x / 26, yy / 8, k + 4);
      return ramp(pal?.FLOOR ?? ['#3a2418', '#6a4628', '#a26e3e', '#d49a58', '#f0c47e'], 0.2 + lit * 0.62 + (n - 0.5) * 0.3 - (yy - gy) / 260, i, j);
    }
    const l = edgeL(yy), r = edgeR(yy);
    if (x > l && x < r) { // 하늘: 틈 가운데가 가장 하얗다
      const t = (x - l) / (r - l), c = 1 - Math.abs(t - 0.5) * 2;
      return ramp(pal?.SKY ?? ['#a87a50', '#cfa670', '#e4c690', '#f0dcaa'], 0.35 + c * 0.7 - (yy - top) / (gy - top) * 0.25, i, j);
    }
    const dist = x < l ? l - x : x - r, side = x < l ? 0 : 1; // 암벽: 층리(비스듬한 줄무늬) + 틈에 가까울수록 빛을 받아 밝다
    const strata = Math.sin((yy + dist * (side ? -0.45 : 0.45)) / 5.5 + fbm(x / 40, yy / 30, k + 6) * 6) * 0.5 + 0.5;
    const light = Math.max(0, 1 - dist / 170) * (side ? 0.95 : 0.7), shade = (x < x0 + 120 && !side) || (x > x1 - 90 && side) ? 0.5 : 1; // 맨 왼쪽은 그늘
    const crag = fbm(x / 22, yy / 16, k + 9);
    return ramp(ROCK, (0.08 + light * 0.7 + strata * 0.26 + (crag - 0.5) * 0.4) * shade, i, j);
  });
  buf.flush(null);
  // (왼쪽 폭포와 물안개는 흰 세로 막대가 이상한 선으로 보여서 모든 화면에서 뺐다)
  // 틈에서 내리는 빛 기둥과 바닥의 빛 웅덩이
  if (pal?.clean) { haze(slitX + 4, gy - 60, 130, pal.SKY[3], 0.1); haze(slitX + 4, gy + 6, 160, pal.SKY[2], 0.1); } // 깨끗한 모드: 점 격자 대신 부드러운 빛번짐
  else { dotGlow(slitX + 4, gy - 40, 150, 120, pal?.SKY[3] ?? '#e8c890', 0.4, top); dotGlow(slitX + 4, gy + 6, 210, 34, pal?.SKY[2] ?? '#dcb878', 0.45, top); }
  // (바닥 바위 잔해는 어색해서 뺐다)
  const sd = seeded(31);
  if (!pal?.clean) for (let i = 0; i < 40; i++) ART.p.rect(x0 + sd() * (x1 - x0), top + sd() * (bot - top), 2, 2, i % 3 ? '#f4d8a0' : '#ffffff'); // 빛 속에 떠다니는 먼지
}

// ── 알바트리온 전용 테마(블랙월의 붉은 오염 테마를 참고): 폭풍을 두른 보랏빛 어둠의 화면 틀 + 지금 속성 색으로 번지는 가장자리 빛과 모서리 균열 ──
const ALAT_C = {
  bg: '#1c120b', frame: '#b07a40', gold: '#f6e0b8', box: '#0d0805', card: '#2c1f14', cardEmpty: '#4c3724',
  orange: '#e8a050', sub: '#f4e8d8', dim: '#8a7260', muted: '#c4ac94', hpBack: '#33241a',
};
const ALAT_EDGE = { none: [190, 186, 214], fire: [255, 124, 36], water: [70, 190, 255], thunder: [255, 236, 70], ice: [150, 220, 255], dragon: [232, 64, 122] };
// 테두리 전체에 은은하게 흐르는 속성 이펙트(모서리 이펙트와 이어짐): 폭 30px 안쪽으로 옅게, 바깥일수록 짙게. 불=아른거리는 열기 줄 · 물=흐르는 물결 줄 · 번개=깜빡이는 전기 선 · 얼음=서리 결 · 용=번지는 어둠과 붉은 맥
function alatEdges(el, heavy, scene) {
  el = el || 'none'; // 모집·결과 화면엔 지금 속성이 없다 — 무속성(은빛)
  const RM = ALAT_RAMP[el] ?? ALAT_RAMP.dragon, B = heavy ? 20 : 14, k = el.length * 5 + 3, buf = pixBuf();
  const dens = (d) => Math.pow(1 - d / B, 1.7); // 테두리에 가까울수록 짙게
  for (const [x0, y0, x1, y1, horiz] of [[0, 0, W, B, true], [0, H - B, W, H, true], [0, B, B, H - B, false], [W - B, B, W, H - B, false]]) {
    buf.paint(x0, y0, x1, y1, (x, y, i, j) => {
      const d = Math.min(x, W - x, y, H - y); if (d >= B) return null;
      if (scene === '전투' && y < 124 && x > 46 && x < W - 46) return null; // 보스 바·정보가 있는 헤더 구역은 이펙트를 그리지 않는다(가시성)
      const t = horiz ? x : y, dn = dens(d) * 0.2; // 최대 28%만 채움
      if (el === 'fire') { const n = fbm(t / 22, d / 9 - (horiz ? 0 : 0), k); return bay(i, j) < dn * (0.5 + n) ? ramp(RM, 0.25 + (1 - d / B) * 0.55 + n * 0.2, i, j) : null; }
      if (el === 'water') { const w = Math.sin(t / 14 + d / 6 + fbm(t / 40, d / 20, k) * 3); return bay(i, j) < dn * (0.5 + 0.5 * Math.max(0, w)) ? (w > 0.85 ? '#ffffff' : ramp(RM, 0.3 + (1 - d / B) * 0.4 + w * 0.12, i, j)) : null; }
      if (el === 'thunder') { const ridge = 1 - Math.abs(fbm(t / 26, d / 8, k) - 0.5) * 6; return ridge > 0.82 && d < B * 0.8 ? (ridge > 0.9 ? '#ffffff' : RM[4]) : (bay(i, j) < dn * 0.5 ? RM[2] : null); }
      if (el === 'ice') { const ridge = 1 - Math.abs(fbm(t / 20, d / 10, k) - 0.5) * 5.5; return ridge > 0.84 ? '#ffffff' : (bay(i, j) < dn * 0.9 ? ramp(RM, 0.45 + (1 - d / B) * 0.4, i, j) : null); }
      const ridge = 1 - Math.abs(fbm(t / 24, d / 9, k) - 0.5) * 6; return ridge > 0.86 && d < B * 0.85 ? RM[4] : (bay(i, j) < dn * (0.6 + fbm(t / 30, d / 12, k + 3)) ? ramp(RM, 0.05 + (1 - d / B) * 0.25, i, j) : null);
    });
  }
  buf.flush(null);
}
// 네 모서리 이펙트(디자인 좌표): 지금 속성마다 모서리에서 번지는 고밀도 도트 이펙트.
// 불=타오르는 불길과 용암 균열 · 물=겹겹의 물결 마루와 포말·물보라 · 번개=가지 친 번개와 전기 핏줄 · 얼음=가지 뻗는 서리 결정과 얼음 기둥 · 용=검붉은 연기와 균열 핏줄
function alatCorners(el, heavy, rnd, scene) {
  el = el || 'none';
  const S = heavy ? 1.3 : 1, K = scene === '결과' ? 0.62 : 1, Z = Math.round(46 * S * K), RM = ALAT_RAMP[el] ?? ALAT_RAMP.dragon, k0 = Math.floor(rnd() * 40);
  for (const [cx, cy, dx, dy] of [[0, 0, 1, 1], [W, 0, -1, 1], [0, H, 1, -1], [W, H, -1, -1]]) {
    const buf = pixBuf(), kk = k0 + (dx > 0 ? 0 : 7) + (dy > 0 ? 0 : 13);
    const x0 = dx > 0 ? cx : cx - Z, y0 = dy > 0 ? cy : cy - Z;
    const loc = (x, y) => [dx > 0 ? x - cx : cx - x, dy > 0 ? y - cy : cy - y];
    const map = (lx, ly) => [cx + dx * lx, cy + dy * ly];
    buf.paint(x0, y0, x0 + Z, y0 + Z, (x, y, i, j) => {
      const [lx, ly] = loc(x, y), r = Math.hypot(lx, ly), f = 1 - r / Z; if (f <= 0) return null;
      if (scene === '전투' && y < 124 && x > 46 && x < W - 46) return null; // 헤더 정보 구역 제외
      if (bay(i, j) > Math.min(1, f * 1.7) * 0.72) return null; // 바깥으로 갈수록 성기게 사라져 화면에 스며든다
      const edge = Math.max(0, 1 - Math.min(lx, ly) / 26); // 두 테두리에 붙은 정도
      if (el === 'fire') {
        const n = fbm(lx / 15 + ly / 46, ly / 15 - lx / 46 - kk * 0.1, kk), n2 = fbm(lx / 6, ly / 6, kk + 3);
        const I = f * 1.15 + edge * 0.5 * f + (n - 0.5) * 0.95 + (n2 - 0.5) * 0.25;
        if (I > 0.2) return ramp(RM, Math.min(1, (I - 0.1) * 1.25), i, j);
        return I > 0.02 && bay(i, j) < (I - 0.02) * 5 ? '#1a0a07' : null; // 그을음
      }
      if (el === 'water') {
        const wob = fbm(lx / 28, ly / 28, kk) * 5, wave = Math.sin(r / 8 - wob), cr = wave > 0.86;
        if (f + (fbm(lx / 10, ly / 10, kk + 2) - 0.5) * 0.5 < 0.14) return null;
        if (cr) return '#ffffff';
        if (wave > 0.62) return RM[5];
        return ramp(RM, 0.12 + f * 0.5 + wave * 0.12 + (fbm(lx / 7, ly / 7, kk + 5) - 0.5) * 0.25, i, j);
      }
      if (el === 'thunder') {
        const ridge = 1 - Math.abs(fbm(lx / 13, ly / 13, kk) - 0.5) * 6.2, haze = f * f * 0.5 + edge * 0.18 * f;
        if (ridge > 0.9 && f > 0.1) return '#ffffff';
        if (ridge > 0.8 && f > 0.06) return RM[4];
        if (ridge > 0.7 && f > 0.1 && bay(i, j) < 0.6) return RM[2];
        return bay(i, j) < haze * 0.9 ? (hash2(i, j, kk) < 0.3 ? RM[3] : RM[1]) : null;
      }
      if (el === 'ice') {
        const ridge = 1 - Math.abs(fbm(lx / 17, ly / 17, kk) - 0.5) * 5.6, I = f * 1.1 + edge * 0.4 * f + (fbm(lx / 9, ly / 9, kk + 4) - 0.5) * 0.6;
        if (ridge > 0.88 && f > 0.08) return '#ffffff';
        if (I > 0.42) return ramp(RM, 0.4 + I * 0.5 + (ridge > 0.74 ? 0.18 : 0), i, j);
        return I > 0.2 && bay(i, j) < (I - 0.2) * 4 ? RM[3] : null;
      }
      // 용: 검붉은 연기 + 균열 핏줄
      const ridge = 1 - Math.abs(fbm(lx / 12, ly / 12, kk) - 0.5) * 6.5, smoke = f * 1.1 + edge * 0.45 * f + (fbm(lx / 20, ly / 20, kk + 6) - 0.5) * 0.8;
      if (ridge > 0.9 && f > 0.06) return '#ffffff';
      if (ridge > 0.8 && f > 0.04) return RM[4];
      if (ridge > 0.72 && f > 0.04) return RM[3];
      if (smoke > 0.3) return ramp(RM, 0.04 + smoke * 0.3, i, j);
      return smoke > 0.14 && bay(i, j) < (smoke - 0.14) * 5 ? RM[0] : null;
    });
    buf.flush(null);
    // 속성별 덧그림: 모서리 장식
    if (el === 'fire') for (let q = 0; q < 9 * S; q++) { const [px, py] = map(4 + rnd() * Z * 0.9, 4 + rnd() * Z * 0.9); const sz = rnd() < 0.3 ? 4 : 2; ART.p.rect(snap(px), snap(py), sz, sz, ['#fffbe8', '#ffe28a', '#ffb347', '#ff7a2a'][Math.floor(rnd() * 4)]); } // 날리는 불씨
    if (el === 'water') for (let q = 0; q < 8 * S; q++) { const a = rnd() * 1.5, rr = 30 + rnd() * Z * 0.8, [px, py] = map(Math.cos(a) * rr, Math.sin(a) * rr); ART.p.circle(px, py, 1.5 + rnd() * 3, q % 2 ? '#dff4ff' : '#5ab4ff'); ART.p.rect(Math.round(px) - 1, Math.round(py) - 1, 2, 2, '#ffffff'); } // 튀는 물방울
    if (el === 'thunder' && !(scene === '전투' && cy === 0)) {
      const paths = [];
      for (let q = 0; q < 1; q++) {
        const a = Math.atan2(dy, dx) + (rnd() - 0.5) * 1.2, len = (80 + rnd() * 70) * S * K, pts = [[cx, cy]];
        let x = cx, y = cy, ang = a;
        for (let t = 0; t < len; t += 9) { ang += (rnd() - 0.5) * 1.0; x += Math.cos(ang) * 9; y += Math.sin(ang) * 9; pts.push([x, y]); if (t > 20 && rnd() < 0.3) paths.push([zigzag(x, y, x + Math.cos(ang + 1) * 30, y + Math.sin(ang + 1) * 30, rnd, 3, 8), 0]); }
        paths.push([pts, q === 0 ? 1 : 0]);
      }
      pxStrike(paths, RM, '#241a00', 3);
    }
    if (el === 'ice' && !(scene === '전투' && cy === 0)) for (let q = 0; q < 2; q++) { const along = 14 + rnd() * Z * 0.8, [px, py] = rnd() < 0.5 ? map(along, 4) : map(4, along); pxCrystal(buf, px, py + 6, (22 + rnd() * 52) * S * K, 9 + rnd() * 8, (rnd() - 0.5) * 0.9 + (dx < 0 ? 0.2 : -0.2), RM); buf.flush('#0a2440'); } // 테두리에서 자란 얼음 기둥
    if (el === 'ice') for (let q = 0; q < 6; q++) { const [px, py] = map(6 + rnd() * Z * 0.85, 6 + rnd() * Z * 0.85); pxFlake(px, py, rnd() < 0.4); }
    if (el === 'dragon') for (let q = 0; q < 6 * S; q++) { const [px, py] = map(4 + rnd() * Z * 0.8, 4 + rnd() * Z * 0.8); ART.p.rect(snap(px), snap(py), 4, 4, rnd() < 0.5 ? '#ffa0d0' : '#e8407a'); } // 떠다니는 불씨
  }
}
// 후처리: ① 가장자리를 속성 색으로 밝힘(분노면 더 넓고 강하게) ② 네 모서리에서 갈라지는 균열(속성 색 + 하얀 심) ③ 흩날리는 속성 색 불씨 ④ 가는 가로 주사선(폭풍 느낌)
function alatPost(scene, el, heavy) {
  const col = ALAT_EDGE[el] ?? [255, 150, 70], rnd = seeded(scene.length * 41 + 5 + (el ? el.length * 7 : 0));
  const w = ART.p.w, h = ART.p.h, buf = ART.p.buf;
  const inIcon = (x, y) => scene !== '모집' && scene !== '전투' ? false : ICON_KEEP.some(([kx, ky, kw, kh]) => x >= kx && x < kx + kw && y >= ky && y < ky + kh);
  const add = (x, y, c, k = 1) => { if (x < 0 || y < 0 || x >= w || y >= h || inIcon(x, y)) return; const j = (y * w + x) * 3; buf[j] = Math.min(255, buf[j] + Math.round(c[0] * k)); buf[j + 1] = Math.min(255, buf[j + 1] + Math.round(c[1] * k)); buf[j + 2] = Math.min(255, buf[j + 2] + Math.round(c[2] * k)); };
  const set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= w || y >= h || inIcon(x, y)) return; const j = (y * w + x) * 3; buf[j] = c[0]; buf[j + 1] = c[1]; buf[j + 2] = c[2]; };
  // 가장자리에 속성색이 은은하게 스며드는 음영만(모서리 효과·불씨 점·주사선은 지저분해 보여 뺐다). 부드럽게 퍼지도록 폭을 넓히고 세기는 낮춘다.
  const band = heavy ? 0.14 : 0.11, gain = heavy ? 0.26 : 0.17;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const e = Math.min(Math.min(x, w - 1 - x) / w, Math.min(y, h - 1 - y) / h);
    if (e >= band) { if (x > w * band && x < w * (1 - band)) x = Math.floor(w * (1 - band)); continue; }
    const t = (band - e) / band;
    add(x, y, col, t * t * (3 - 2 * t) * gain); // 부드러운 곡선(smoothstep)
  }
}
function alatRoarFx(cx, cy, box) { // 몬스터 뒤: 핏빛 후광 + 번져 나가는 충격파 점선 고리 + 바깥으로 쓸리는 바람 줄 + 떠오르는 불씨 (box=[x0,y0,x1,y1] 안에서만)
  const [x0, y0, x1, y1] = box, rnd = seeded(77);
  for (const [rw, rh, al] of [[250, 120, 0.1], [190, 92, 0.12], [130, 64, 0.16]]) ART.p.roundRect(cx - rw, cy - rh * 0.5, rw * 2, rh, rh / 2, '#ff9a50', al);
  for (let i = 0; i < 16; i++) { const left = i % 2 === 0, len = 40 + rnd() * 90, y = y0 + 14 + rnd() * (y1 - y0 - 28), x = left ? x0 + 14 + rnd() * 160 : x1 - 14 - rnd() * 160 - len; ART.p.rect(x, y, len, 2, '#ffe0b0' + alphaHex(0.12 + rnd() * 0.2)); }
  for (let i = 0; i < 26; i++) ART.p.rect(x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0), 3, 3, '#ffb050' + alphaHex(0.35 + rnd() * 0.5));
}
function alatEndFx(clear) { // 결과 화면 위쪽: 클리어는 금빛 후광과 떠오르는 금빛 가루, 전멸·도주는 붉게 달아오른 불씨
  const rnd = seeded(clear ? 5 : 9), col = clear ? '#ffe9b0' : '#ff8a6a';
  for (const [rw, rh, al] of [[300, 96, 0.08], [220, 72, 0.1], [150, 50, 0.12]]) ART.p.roundRect(W / 2 - rw, 70 - rh / 2, rw * 2, rh, rh / 2, clear ? '#ffd870' : '#c83a1c', al);
  for (let i = 0; i < 44; i++) ART.p.rect(30 + rnd() * 840, 16 + rnd() * 124, 3, 3, col + alphaHex(0.3 + rnd() * 0.5));
}
function alatHeader(b, shownEl) {
  const A = monsterModule(b.monster.id, '기믹'), al = b.alat, el = shownEl ?? al.element,col = ELEMENT_GLOW[el] || '#c8a0ff', rage = b.rage;
  const stone = '#33241a', rim = '#c08a50', rimDark = '#5a3c24';
  // 석판: 양 끝이 비스듬히 잘린 판 + 이중 테두리 + 위아래 균열 줄
  const plate = [30, 22, 56, 14, W - 56, 14, W - 30, 22, W - 22, 60, W - 30, 112, W - 56, 118, 56, 118, 30, 112, 22, 60];
  ART.p.poly(plate, rimDark); ART.p.poly(plate.map((v, i) => (i % 2 ? 66 + (v - 66) * 0.9 : W / 2 + (v - W / 2) * 0.985)), stone);
  { // 석재 질감: 어긋난 벽돌 이음 + 얼룩 + 지금 속성 색으로 빛나는 광물 핏줄
    const tb = pixBuf(), kz = 3;
    tb.paint(36, 20, W - 36, 112, (x, y, i, j) => {
      const row = Math.floor(y / 14), off = (row % 2) * 34, bx = (x + off) % 68, mortar = bx < 2 || (y % 14) < 2;
      const n = fbm(x / 22, y / 14, kz), vein = 1 - Math.abs(fbm(x / 30 + 4, y / 20, kz + 5) - 0.5) * 7.5;
      if (mortar) return '#1c120b';
      return ramp(['#2a1d13', '#3a2a1c', '#4c3824', '#5e4630', '#725a3c'], 0.3 + n * 0.5 + (y < 40 ? 0.08 : 0), i, j);
    });
    tb.flush(null);
  }
  ART.p.line(60, 17, W - 60, 17, 2, rim); ART.p.line(60, 115, W - 60, 115, 2, rim);
  for (const [rx, ry] of [[40, 28], [W - 40, 28], [40, 104], [W - 40, 104], [W / 2 - 150, 112], [W / 2 + 150, 112]]) { ART.p.circle(rx, ry, 5, rimDark); ART.p.circle(rx, ry, 3.5, rim); ART.p.circle(rx - 1, ry - 1, 1.5, '#d8b890'); } // 리벳
  for (let i = 0; i < 17; i++) { const x = 84 + i * 46, hh = 9 + (i % 3) * 4 + (Math.abs(i - 8) < 3 ? 6 : 0); ART.p.poly([x - 8, 16, x, 16 - hh, x + 8, 16], '#d8c8b0'); ART.p.poly([x, 16 - hh, x + 8, 16, x + 2, 16], '#8a7a66'); } // 판 윗선에 줄지은 뼈 가시
  for (let i = 0; i < 14; i++) { const x = 90 + i * 55; ART.p.line(x, 15, x + 7, 21, 1, rimDark); ART.p.line(x + 20, 117, x + 12, 111, 1, rimDark); } // 석판의 잔금
  // 이름 뒤로 그어진 발톱 자국 세 줄 + 이름 + 양옆 뿔 장식
  for (const [dx, c] of [[-46, '#2a140c'], [-18, '#3a1c10'], [10, '#2a140c']]) { ART.p.line(W / 2 + dx, 18, W / 2 + dx + 64, 52, 4, c); ART.p.line(W / 2 + dx + 2, 20, W / 2 + dx + 60, 50, 1, '#7a3a1c'); }
  const name = rage ? b.monster.rageName : b.monster.name, nw = Math.min(ART.p.textWidth(B(), name, 34), 360);
  { // 새긴 금속 글자: 속성 색 후광 → 어두운 외곽선 → 아래 그림자 → 본색 → 윗면 하이라이트
    const nc = rage ? '#ffb090' : '#f6e0b8', ny = 38;
    for (const [ox, oy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, -2], [-2, 2], [2, 2]]) text(name, W / 2 + ox, ny + oy, 27, '#1a0f08', { maxWidth: 360 });
    text(name, W / 2, ny + 3, 27, '#000000', { maxWidth: 360 });
    text(name, W / 2, ny, 27, nc, { maxWidth: 360 });
    text(name, W / 2, ny - 1, 27, mixHex(nc, '#ffffff', 0.35), { maxWidth: 360 }); // 윗면 하이라이트(살짝 위로 겹침)
    text(name, W / 2, ny + 1, 27, nc, { maxWidth: 360 });
  }
  if (rage) { ART.p.roundRect(W / 2 + nw / 2 + 22, 24, 58, 26, 6, '#5c1410'); text('분노', W / 2 + nw / 2 + 51, 37, 18, '#ffb4a8'); }
  // 보스 HP 바: 석재 틀 + 분절된 불씨빛 게이지 + 10% 눈금 + 40%(분노) 표식
  const bx = 140, by = 63, sl0 = 14, bw = W - 280 - sl0, bh = 23, sl = 14, ratio = Math.max(0, Math.min(1, b.hp / b.maxHp));
  const quad = (x, w, y, hh, c) => ART.p.poly([x + sl * (1 - (y - by) / bh), y, x + w + sl * (1 - (y - by) / bh), y, x + w + sl * (1 - (y + hh - by) / bh), y + hh, x + sl * (1 - (y + hh - by) / bh), y + hh], c);
  ART.p.poly([bx + sl - 6, by - 6, bx + bw + sl + 6, by - 6, bx + bw - 6, by + bh + 6, bx - 6, by + bh + 6], rimDark); ART.p.poly([bx + sl - 3, by - 3, bx + bw + sl + 3, by - 3, bx + bw - 3, by + bh + 3, bx - 3, by + bh + 3], '#0a0605');
  const ember = rage ? ['#2a0c20', '#7a1a4a', '#c8307a', '#ff6aa8', '#ffd0e4'] : ['#3a0a08', '#8a1a10', '#c8381c', '#f0661e', '#ffc060'];
  const seg = 4, n = Math.floor(bw / seg);
  for (let i = 0; i < n; i++) {
    const t = i / n, x = bx + i * seg, jag = Math.abs(t - ratio) < 0.05 ? (hash2(i, b.turn, 3) - 0.5) * 0.05 : 0; // 줄어든 끝은 칼로 벤 듯 들쭉날쭉
    if (t >= ratio + jag) { quad(x, seg - 1, by, bh, '#1c130f'); continue; }
    quad(x, seg - 1, by, bh, ramp(ember, 0.25 + 0.5 * (1 - Math.abs(0.5 - (i % 40) / 40) * 1.4) + t * 0.2, i, 0));
    quad(x, seg - 1, by, 5, ember[4]);
  }
  for (let q = 0; q < 6; q++) ART.p.rect(Math.round((bx + bw * ratio + sl * 0.5 + (hash2(q, b.turn, 7) - 0.5) * 30) / 4) * 4, by - 6 - Math.floor(hash2(q, b.turn, 9) * 12), 3, 3, q % 2 ? '#ffd070' : ember[3]); // 끊어진 끝에서 튀는 불씨
  for (let k = 1; k < 10; k++) { const x = bx + Math.round(bw * k / 10), y0 = k === 4 ? by - 2 : by; ART.p.line(x + sl * 0.5 + (k === 4 ? 2 : 0), y0, x - 1, by + bh + (k === 4 ? 6 : 0), k === 4 ? 3 : 2, k === 4 ? '#ff7a5a' : '#0a0605'); }
  ART.p.poly([bx + bw * 0.4 + sl * 0.25 - 6, by + bh + 14, bx + bw * 0.4 + sl * 0.25 + 6, by + bh + 14, bx + bw * 0.4 + sl * 0.25, by + bh + 5], '#ff7a5a');
  for (let i = 0; i < n; i++) { const t = i / n; if (t < ratio) quad(bx + i * seg, seg - 1, by + 1, 3, ember[4]); } // 바 윗면 광택
  ART.p.roundRect(bx + bw / 2 - 70, by + 3, 156, bh - 6, 6, '#050302', 0.62); // 숫자 뒤 어두운 판(눈금과 섞이지 않게)
  text(`${b.hp.toLocaleString()} / ${b.maxHp.toLocaleString()}`, bx + bw / 2 + sl / 2, by + bh / 2 + 1, 18, '#ffffff');
  // 억제 게이지: 방패 라벨 + 비스듬한 10칸 분절 게이지(속성 색, 칸마다 윗면 광택) + 숫자 판. 가득 차면(억제 성공 상태) 테두리가 빛나고 MAX 표시
  const gw = 380, gh = 12, sl2 = 7, gx = Math.round(W / 2 - (gw + sl2) / 2), gy = 96, gr = al.gauge / A.K.GAUGE_MAX, full = al.gauge >= A.K.GAUGE_MAX;
  const gq = (x, w, y, hh, c) => ART.p.poly([x + sl2 * (1 - (y - gy) / gh), y, x + w + sl2 * (1 - (y - gy) / gh), y, x + w + sl2 * (1 - (y + hh - gy) / gh), y + hh, x + sl2 * (1 - (y + hh - gy) / gh), y + hh], c);
  if (full) { ART.p.poly([gx - 6 + sl2, gy - 6, gx + gw + 6 + sl2, gy - 6, gx + gw + 6, gy + gh + 6, gx - 6, gy + gh + 6], mixHex('#0d0805', col, 0.55)); }
  ART.p.poly([gx - 3 + sl2, gy - 3, gx + gw + 3 + sl2, gy - 3, gx + gw + 3, gy + gh + 3, gx - 3, gy + gh + 3], rimDark); gq(gx, gw, gy, gh, '#0a0605');
  const cell = (gw - 9 * 3) / 10;
  for (let q = 0; q < 10; q++) {
    const cx0 = gx + q * (cell + 3), fill = Math.max(0, Math.min(1, gr * 10 - q));
    if (fill <= 0) { gq(cx0, cell, gy + 1, gh - 2, '#1c130f'); continue; }
    gq(cx0, cell * fill, gy + 1, gh - 2, mixHex(col, '#000000', 0.25)); gq(cx0, cell * fill, gy + 1, (gh - 2) * 0.55, col); gq(cx0, cell * fill, gy + 1, 3, mixHex(col, '#ffffff', 0.6));
  }
  // 왼쪽 방패 라벨
  const lx = gx - 26 + 4, ly = gy + gh / 2;
  ART.p.poly([lx - 13, ly - 13, lx + 13, ly - 13, lx + 13, ly + 3, lx, ly + 15, lx - 13, ly + 3], rim); ART.p.poly([lx - 10, ly - 10, lx + 10, ly - 10, lx + 10, ly + 2, lx, ly + 12, lx - 10, ly + 2], '#0d0805'); ART.p.poly([lx - 7, ly - 7, lx + 7, ly - 7, lx + 7, ly + 1, lx, ly + 9, lx - 7, ly + 1], mixHex('#0d0805', col, full ? 0.9 : 0.45));
  // 오른쪽 숫자 판
  const nx = gx + gw + sl2 + 26; // 왼쪽 방패 라벨과 대칭
  ART.p.roundRect(nx - 24, gy - 5, 48, gh + 10, 7, '#0d0805', 0.85); ART.p.strokeRoundRect(nx - 24, gy - 5, 48, gh + 10, 7, 1.5, full ? col : rimDark);
  text(full ? 'MAX' : `${Math.round(al.gauge)}`, nx, gy + gh / 2, 16, full ? '#ffffff' : col);
  // 왼쪽 TURN 메달
  const mx1 = 88, my1 = 66;
  ART.p.circle(mx1, my1, 34, rimDark); ART.p.circle(mx1, my1, 31, '#0a0605'); ART.p.circle(mx1, my1, 28, stone); ART.p.strokeRoundRect(mx1 - 28, my1 - 28, 56, 56, 28, 2, rim);
  text('TURN', mx1, my1 - 13, 12, C.muted); text(String(b.turn), mx1, my1 + 8, 28, C.gold);
  // 오른쪽: 지금 속성 표기 — 방패 문장 안에 속성 아이콘(글자 없음)
  const emblem = (cx, cy, R, e = el, glow = true) => {
    const col = ELEMENT_GLOW[e] || '#c8a0ff';
    if (glow) { ART.p.circle(cx, cy, R + 6, mixHex('#0d0805', col, 0.16)); ART.p.circle(cx, cy, R - 2, mixHex('#0d0805', col, 0.1)); } // 방패 없이 은은한 빛무리만
    const u = R * 0.85, hi = mixHex(col, '#ffffff', 0.6), P = (pts, c, dx = 0, dy = 0) => ART.p.poly(pts.flatMap(([x, y]) => [cx + dx + x * u, cy + dy + y * u]), c);
    { // 도트 비트맵 아이콘(가장자리 어둡게·왼쪽 밝게·오른쪽 어둡게 자동 음영)
      const ICE = (() => { // 눈 결정: 굵은 가로·세로·대각 가지 + 갈라진 곁가지 + 육각 중심(축은 하얗게)
        const N = 9, g = Array.from({ length: 2 * N + 1 }, () => Array(2 * N + 1).fill('.')), put = (x, y, ch) => { if (Math.abs(x) <= N && Math.abs(y) <= N) g[y + N][x + N] = ch; };
        for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) for (let d = 2; d <= N; d++) { // 굵은 가지(끝은 가늘게)
          if (d <= 6) for (const o of [-1, 1]) put(dx ? dx * d : o, dy ? dy * d : o, 'l');
          if (d === 4 || d === 7) for (const sg of [-1, 1]) for (let t = 1; t <= 2; t++) put(dx ? dx * (d + t) : sg * t, dy ? dy * (d + t) : sg * t, 'm'); // V자 곁가지
        }
        for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) for (let d = 2; d <= 6; d++) { put(dx * d, dy * d, 'l'); if (d <= 5) put(dx * d, dy * (d - 1), 'm'); put(dx * 6 + dx, dy * 6, 'm'); }
        for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) if (Math.abs(x) + Math.abs(y) <= 3) put(x, y, 'l'); // 육각 중심
        for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) for (let d = 0; d <= N; d++) put(dx * d, dy * d, 'w'); // 가지 중심선
        put(0, 0, 'w');
        return g.map(r => r.join(''));
      })();
      const FIRE = ['......F........', '......FF.......', '.....FFF....F..', '.....FFOF...FF.', '....FFOOF..FFF..', '....FFOOOF.FFOF.', '...FFFOOOFFFFOF', '...FFOOYOOFFOOF', '..FFFOOYYOOFOOF', '..FFOOOYYYOOOOF', '..FFOOYYYYYOOFF', '..FFOOYYYYYOOFF', '...FFOOYYYOOFF.', '...FFFOOYOOFFF.', '....FFFOOOFFF..', '.....FFFFFFF...'].map(r => r.slice(0, 15).padEnd(15, '.'));
      const WAT = (() => { // 물방울: 둥글게 부푼 방울 + 왼쪽 위 하이라이트 + 오른쪽 아래로 짙어지는 음영
        const hw = [0, 0, 1, 1, 2, 3, 3, 4, 5, 6, 6, 7, 7, 7, 7, 6, 6, 5, 3], H = hw.length;
        return hw.map((w, y) => { let r = ''; for (let x = -8; x <= 8; x++) { if (Math.abs(x) > w) { r += '.'; continue; } const t = (x + 7) / 14 * 0.45 + y / (H - 1) * 0.55; r += ((x <= -3 && x >= -4 && y >= 9 && y <= 13) || (x === -3 && y === 8)) ? 'H' : t < 0.3 ? 'a' : t < 0.48 ? 'b' : t < 0.66 ? 'c' : t < 0.84 ? 'd' : 'e'; } return r; });
      })();
      const THU = ['......TTTTT....', '.....TTTTT.....', '.....TTTT......', '....TTTTT......', '....TTTTTTTT...', '...TTTTTTTT....', '...TTTTTTT.....', '.......TTTT....', '......TTTT.....', '......TTT......', '.....TTT.......', '.....TT........', '....TT.........', '....T..........'];
      const DRG = ['.......P.......', '......PPP......', '..P...PPP...P..', '.PPP..PPP..PPP.', '.PPP..PPP..PPP.', '.LLL..PPL..LLL.', '.LLL..LLL..LLL.', '.LLL..LLL..LLL.', '.LLLL.LLL.LLLL.', '..LLLLLLLLLLL..', '...LLLLLLLLL...', '.....LLLLL.....', '.....LLLLL.....', '.....LLLLL.....', '....LLLLLLL....'];
      const PALS = {
        fire: { F: ['#ff7a2a', '#e03c14', '#8a1a0c'], O: ['#ffc04a', '#ff9a2a', '#e8601a'], Y: ['#fffbe0', '#fff0a0', '#ffd860'], o: '#3a0a05' },
        water: { a: '#c4f2ff', b: '#6cd2ff', c: '#36a4f0', d: '#2074cc', e: '#1850a4', H: '#ffffff', o: '#0a2a58' },
        thunder: { T: ['#fffbb0', '#f6e83a', '#c89a10'], o: '#3a2c00' },
        ice: { w: '#ffffff', l: '#a8e4ff', m: '#5eb2ee', o: '#0c3050' },
        dragon: { L: ['#d6cdf4', '#a69ad8', '#6e5fae'], P: ['#b070ff', '#8a3ae8', '#5a1fb0'], o: '#1e1040' },
      };
      const NEU = Array.from({ length: 15 }, (_, y) => Array.from({ length: 15 }, (_, x) => { const d = Math.hypot(x - 7, y - 7); return (d <= 7 && d >= 5) || d <= 1.7 ? 'N' : '.'; }).join('')); // 무속성: 빈 고리와 가운데 점
      PALS.none = { N: ['#f0eef8', '#c0bad0', '#7e788f'], o: '#1a1626' };
      const rows = { none: NEU, fire: FIRE, water: WAT, thunder: THU, ice: ICE }[e] || DRG, pal = PALS[e] || PALS.dragon;
      const c = R * (glow ? 1.6 : 2) / Math.max(rows.length, rows[0].length), ox = Math.round(cx - rows[0].length * c / 2), oy = Math.round(cy - rows.length * c / 2), at = (r, k) => rows[r]?.[k] ?? '.';
      for (let r = -1; r <= rows.length; r++) for (let k = -1; k <= rows[0].length; k++) {
        const ch = at(r, k); let color = null;
        if (ch === '.') { if (at(r - 1, k) !== '.' || at(r + 1, k) !== '.' || at(r, k - 1) !== '.' || at(r, k + 1) !== '.') color = pal.o; }
        else { let st = 0; while (at(r, k - 1 - st) === ch) st++; let len = st; while (at(r, k + len - st) === ch) len++; const f = st / Math.max(1, len - 1); const e = pal[ch]; color = typeof e === 'string' ? e : (len < 3 ? e[1] : e[f < 0.34 ? 0 : f > 0.67 ? 2 : 1]); }
        if (color) ART.p.rect(ox + k * c, oy + r * c, c, c, color);
      }
    }
  };
  ART.alatEmblem = emblem;
  emblem(W - 88, 66, 30);
}
// 에스카톤 결과 장면 하나(단계 st)를 가짜 전투로 그린다 — 미리 데우기 전용
function escWarmScene(monster, st) {
  const party = ROLE_ORDER.map((role, i) => ({ userId: `warm${i}`, name: ['아케이드', '레이드원', 'Player', '테스트'][i], role }));
  const battle = createBattle(monster, party);
  if (!battle.alat) return;
  battle.intent = 'smash'; battle.alat.cycleTurn = battle.alat.cycleLen;
  party.forEach(q => choose(battle, q.userId, 'attack'));
  resolveTurn(battle);
  renderBattle({ monster, party, battle, battleStartedAt: Date.now() - 180000, endedAt: Date.now(), showingResult: true, escStage: st });
}


  return {
    alatBodyFx, alatShiftBack, alatShiftFront, escField, escCharge, escCore, escBanner, alatNextBox,
    escFlash, alatRageAura, ALAT_FX, ALAT_MOVE_COLOR, ALAT_RAMP, ALAT_LINE, ALAT_FX_EL, alatOverlay,
    alatMotion, alatStreaks, alatCanyon, ALAT_C, alatPost, alatRoarFx, alatEndFx, alatHeader,
    escWarmScene,
  };
}

module.exports = { alat: createAlatArt };
