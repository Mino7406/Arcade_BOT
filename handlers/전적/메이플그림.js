// 메이플그림.js — 메이플 캐릭터 화면(요약 · 장비 · 능력치 · HEXA·심볼 · 유니온 · 성장)을 PNG 한 장으로 그린다.
// 공통 모양은 꾸밈.js 에 있다. 폰트·그림판을 못 쓰면 render 는 null. view 의 모양은 메이플.js 가 만든다.
// 캐릭터·아이템은 도트 그림이라 섞어서 늘리면 흐려진다. 점 하나를 실제 픽셀 몇 칸으로 딱 맞게 키워 찍는다(dots).
const fs = require('fs');
const { Painter } = require('../레이드/그림판');
const { decodePng } = require('../공통/png');
const { cardRenderer, X, GAP, BODY, BOTTOM, SIDE, RX } = require('./꾸밈');
const { krNum, comma, GRADES, CORE_MAX } = require('./메이플집계');

const GRADE = { 레전드리: '#93d13d', 유니크: '#ffc52e', 에픽: '#b889ff', 레어: '#5cbff5' }; // 잠재능력·어빌리티 등급(게임과 같은 색 이름)
const STAR = '#ffd94a';
const FOOTER = 'Data based on NEXON Open API · 게임에 반영된 뒤 15분쯤 지나 보여요';
const FREED = { 1: '제네시스 해방', 2: '데스티니 1차 해방', 3: '데스티니 2차 해방' };
const plain = n => String(Math.round(n * 100) / 100);
const percent = n => `${plain(n)}%`;
const clock = sec => (sec >= 60 ? `${Math.floor(sec / 60)}분 ${sec % 60}초` : `${sec}초`);

const sprites = new Map(); // 도트 그림은 작아서(수 KB) 펼친 채로 둔다
function readDots(file) {
  if (!file) return null;
  if (!sprites.has(file)) {
    let img = null;
    try { img = decodePng(fs.readFileSync(file)); } catch { /* 그림이 없으면 빈칸 */ }
    if (sprites.size >= 400) sprites.delete(sprites.keys().next().value);
    sprites.set(file, img);
  }
  return sprites.get(file);
}

function draw(k, v) {
  const { p, C, T, muted, width, panel, stack } = k;
  const right = 1120 - X, me = v.player;

  // 도트 그림의 at 지점(0~1)을 (cx, cy)에 맞춰 zoom 배로 찍는다. box 를 주면 그 네모 밖은 그리지 않는다
  function dots(file, cx, cy, zoom = 1, { at = [0.5, 0.5], box } = {}) {
    const img = readDots(file);
    if (!img) return;
    const x0 = Math.round(cx * p.s - img.w * zoom * at[0]), y0 = Math.round(cy * p.s - img.h * zoom * at[1]);
    const [l, t, r, b] = box ? [box[0], box[1], box[0] + box[2], box[1] + box[3]].map(n => Math.round(n * p.s)) : [0, 0, p.w, p.h];
    for (let y = Math.max(t, y0); y < Math.min(b, y0 + img.h * zoom); y++) for (let x = Math.max(l, x0); x < Math.min(r, x0 + img.w * zoom); x++) {
      const o = (Math.floor((y - y0) / zoom) * img.w + Math.floor((x - x0) / zoom)) * 4;
      if (img.data[o + 3]) p.blend((y * p.w + x) * 3, [img.data[o], img.data[o + 1], img.data[o + 2]], img.data[o + 3] / 255);
    }
  }
  const line = (x, y, w) => p.rect(x, y, w, 2, C.hole);
  // 아이템·스킬이 들어가는 어두운 칸. 테두리 색이 등급이다
  function slot(file, cx, cy, size, color) {
    p.roundRect(cx - size / 2, cy - size / 2, size, size, 8, '#0c0807', 0.75);
    if (color) p.strokeRoundRect(cx - size / 2, cy - size / 2, size, size, 8, 3, color);
    dots(file, cx, cy);
  }
  const title = (s, x, y, o) => T(s, x, y, { size: 25, bold: true, color: C.accent, ...o });

  // 머리 판: 왼쪽은 어느 화면이나 같고, 오른쪽 끝에 그 화면에서 가장 중요한 숫자 하나
  function header(label, value, detail) {
    const side = Math.max(width(label, 24), width(value, 46, true)) + 44;
    k.header({ name: me.name, corner: me.world, line: me.job, detail: detail ?? [me.guild && `길드 ${me.guild}`, v.popularity !== null && v.popularity !== undefined && `인기도 ${comma(v.popularity)}`].filter(Boolean).join(' · '), circle: true, emblem: v.icons.face, tint: C.accent, side });
    muted(label, right - 24, 47, { size: 24, align: 'right' });
    T(value, right - 24, 91, { size: 46, bold: true, align: 'right' });
    if (v.note) muted(v.note, right - 24, 122, { size: 20, align: 'right', color: C.gold });
  }

  // ── 요약 ──
  function home() {
    const s = v.stat;
    header('전투력', s.전투력 ? krNum(s.전투력) : '-');
    // 왼쪽: 캐릭터와 레벨
    const mid = X + SIDE / 2, floor = BODY + 318;
    panel(X, BODY, SIDE, BOTTOM - BODY, { tint: C.accent, strength: 0.3, from: 'right', reach: 1.4 });
    p.fill([ellipse(mid, floor, 92, 15)], '#000000', 0.35);
    dots(v.icons.body, mid, floor, 3, { at: v.look, box: [X, BODY, SIDE, BOTTOM - BODY] });
    T(`Lv.${me.level}`, mid, BODY + 378, { size: 50, bold: true, align: 'center' });
    k.bar(X + 28, BODY + 415, SIDE - 56, me.rate / 100, C.accent, 14);
    T(percent(me.rate), mid, BODY + 452, { size: 26, bold: true, align: 'center' });
    if (FREED[me.freed]) T(FREED[me.freed], mid, BODY + 496, { size: 23, bold: true, align: 'center', color: C.gold });

    // 오른쪽 위: 큰 숫자 넷
    const w = (right - RX - 3 * GAP) / 4, u = v.union, d = v.dojang;
    [
      ['유니온', u?.level ? comma(u.level) : '-', u?.grade ? u.grade.replace(/\s*유니온\s*/, ' ').trim() : ''], ['무릉도장', d?.floor ? `${d.floor}층` : '-', d?.floor ? clock(d.sec) : '기록 없음'],
      ['스타포스', s.스타포스 ? comma(s.스타포스) : '-', '전체 합계'], ['월드 랭킹', v.rank ? `${comma(v.rank)}위` : '-', v.rank ? me.world : '순위 없음'],
    ].forEach(([label, value, small], i) => {
      const x = RX + i * (w + GAP), cx = x + w / 2;
      panel(x, BODY, w, 126, { tint: C.accent, strength: 0.2 });
      muted(label, cx, BODY + 25, { align: 'center' });
      T(value, cx, BODY + 64, { size: 36, bold: true, align: 'center', maxWidth: w - 20 });
      muted(small, cx, BODY + 102, { align: 'center', maxWidth: w - 16 });
    });
    // 가운데: 사냥·보스에서 중요한 능력치 여덟
    const y1 = BODY + 134, h1 = 196;
    panel(RX, y1, right - RX, h1);
    [['보스 데미지', percent(s['보스 몬스터 데미지'] ?? 0)], ['방어율 무시', percent(s['방어율 무시'] ?? 0)], ['최종 데미지', percent(s['최종 데미지'] ?? 0)], ['크리 데미지', percent(s['크리티컬 데미지'] ?? 0)],
      [v.main.join('·'), comma(v.main.reduce((n, m) => n + (s[m] ?? 0), 0))], [v.attack, comma(s[v.attack] ?? 0)], ['아케인포스', comma(s.아케인포스 ?? 0)], ['어센틱포스', comma(s.어센틱포스 ?? 0)],
    ].forEach(([label, value], i) => stack(RX + (right - RX) * (i % 4 + 0.5) / 4, y1 + 52 + Math.floor(i / 4) * 92, value, label, { size: 32, maxWidth: 180 }));
    line(RX + 20, y1 + h1 / 2 - 1, right - RX - 40);
    // 아래: 어빌리티와 세트 효과
    const y2 = y1 + h1 + GAP, h2 = BOTTOM - y2, aw = 476, sx = RX + aw + GAP;
    panel(RX, y2, aw, h2); panel(sx, y2, right - sx, h2);
    title('어빌리티', RX + 20, y2 + 30); title('세트 효과', sx + 20, y2 + 30);
    const rows = [y2 + 74, y2 + 116, y2 + 158];
    if (!v.ability?.length) muted('정보가 없어요', RX + 20, rows[0]);
    (v.ability ?? []).slice(0, 3).forEach((a, i) => { p.roundRect(RX + 20, rows[i] - 11, 8, 22, 4, GRADE[a.grade] ?? C.muted); T(a.text, RX + 40, rows[i], { maxWidth: aw - 60 }); });
    if (!v.sets?.length) muted('없음', sx + 20, rows[0]);
    (v.sets ?? []).slice(0, 3).forEach((a, i) => { T(a.count, right - 20, rows[i], { bold: true, align: 'right', size: 24 }); T(a.name, sx + 20, rows[i], { maxWidth: right - sx - 76 }); });
    return k.footer(FOOTER);
  }

  // ── 장비 ── 테두리·바탕색이 잠재능력 등급, 둘째 줄은 별 · 잠재능력 | 에디셔널
  function gear() {
    header('스타포스', comma(v.stat.스타포스 ?? 0), v.sum.grades.map(([g, n]) => `${g} ${n}`).join(' · '));
    if (!v.gear.length) return k.footer(FOOTER, k.empty('장착한 장비가 없어요'));
    const cols = 3, rows = Math.max(6, Math.ceil(v.gear.length / cols)), w = (right - X - (cols - 1) * GAP) / cols, pitch = (BOTTOM + GAP - BODY) / rows, h = pitch - GAP;
    for (let i = 0; i < cols * rows; i++) {
      const it = v.gear[i], x = X + Math.floor(i / rows) * (w + GAP), y = BODY + (i % rows) * pitch, cy = y + h / 2;
      if (!it) { panel(x, y, w, h, { base: C.vacant }); continue; }
      const color = GRADE[it.grade], tx = x + 68, end = x + w - 12;
      panel(x, y, w, h, { tint: color, strength: 0.26, reach: 0.9 });
      slot(v.icons.items[it.icon], x + 33, cy, 50, color);
      T(it.name, tx, cy - 14, { bold: true, maxWidth: end - tx });
      let left = tx;
      const put = (s, c) => { const sw = width(s, 22, true); if (left + sw > end) return false; T(s, left, cy + 16, { bold: true, color: c }); left += sw + 9; return true; };
      if (it.star) put(`★${it.star}`, STAR); else if (it.ring) put(`Lv.${it.ring}`, STAR);
      const first = it.text.length ? it.text : it.grade ? [it.grade] : [], second = it.addText.length ? it.addText : it.addGrade ? [it.addGrade] : [];
      const room = second.length ? width(second[0], 22, true) + 11 : 0; // 에디셔널 한 가지가 들어갈 자리는 남겨 둔다
      first.every((s, n) => (!n || left + width(s, 22, true) + room <= end) && put(s, color));
      if (first.length && room && left + room <= end) { p.rect(left - 1, cy + 7, 2, 18, '#7d675c'); left += 11; }
      second.every(s => put(s, GRADE[it.addGrade]));
      if (left === tx) muted(it.slot, tx, cy + 16);
    }
    return k.footer(FOOTER);
  }

  // ── 능력치 ──
  function stat() {
    const s = v.stat, get = (name, show) => (s[name] === undefined ? '-' : show(s[name]));
    header('전투력', s.전투력 ? krNum(s.전투력) : '-');
    const rowsAt = (rows, x, y, w, pitch, big = 25) => rows.forEach(([label, value, color], i) => {
      const cy = y + pitch * (i + 0.5);
      if (i) line(x + 18, y + pitch * i - 1, w - 36);
      T(value, x + w - 20, cy, { size: big, bold: true, align: 'right', color: color ?? C.text, maxWidth: w * 0.62 });
      muted(label, x + 20, cy, { maxWidth: w - 52 - Math.min(w * 0.62, width(value, big, true)) });
    });
    // 왼쪽: 기본 능력치와 하이퍼 스탯
    const h0 = 236;
    panel(X, BODY, SIDE, h0, { tint: C.accent, strength: 0.2 });
    rowsAt([...['STR', 'DEX', 'INT', 'LUK'].map(n => [n, get(n, comma), v.main.includes(n) ? C.accent : undefined]), ['HP', get('HP', comma), v.main.includes('HP') ? C.accent : undefined]], X, BODY + 8, SIDE, (h0 - 16) / 5, 27);
    const y1 = BODY + h0 + GAP, h1 = BOTTOM - y1;
    panel(X, y1, SIDE, h1);
    title('하이퍼 스탯', X + 20, y1 + 28);
    if (!v.hyper.length) muted('찍은 것이 없어요', X + 20, y1 + 72);
    v.hyper.slice(0, 7).forEach((x, i) => {
      const cy = y1 + 66 + i * 32;
      T(`Lv.${x.level}`, X + SIDE - 20, cy, { bold: true, align: 'right' });
      muted(x.name, X + 20, cy, { maxWidth: SIDE - 110 });
    });
    // 오른쪽: 두 줄 표
    const w = (right - RX - GAP) / 2, x2 = RX + w + GAP, h = BOTTOM - BODY;
    panel(RX, BODY, w, h); panel(x2, BODY, w, h);
    const range = s['최대 스탯공격력'] ? krNum(s['최대 스탯공격력']) : '-';
    rowsAt([['스탯 공격력', range], ['데미지', get('데미지', percent)], ['보스 데미지', get('보스 몬스터 데미지', percent)], ['최종 데미지', get('최종 데미지', percent)], ['방어율 무시', get('방어율 무시', percent)], ['일반 몬스터 데미지', get('일반 몬스터 데미지', percent)],
      ['크리티컬 확률', get('크리티컬 확률', percent)], ['크리티컬 데미지', get('크리티컬 데미지', percent)], ['공격력', get('공격력', comma)], ['마력', get('마력', comma)], ['스타포스', get('스타포스', comma)]], RX, BODY + 8, w, (h - 16) / 11);
    rowsAt([['아케인포스', get('아케인포스', comma)], ['어센틱포스', get('어센틱포스', comma)], ['재사용 감소', `${plain(s['재사용 대기시간 감소 (초)'] ?? 0)}초 · ${percent(s['재사용 대기시간 감소 (%)'] ?? 0)}`], ['재사용 미적용', get('재사용 대기시간 미적용', percent)], ['버프 지속시간', get('버프 지속시간', percent)], ['속성 내성 무시', get('속성 내성 무시', percent)],
      ['상태이상 추가 데미지', get('상태이상 추가 데미지', percent)], ['소환수 지속시간', get('소환수 지속시간 증가', percent)], ['아이템 드롭률', get('아이템 드롭률', percent)], ['메소 획득량', get('메소 획득량', percent)], ['추가 경험치', get('추가 경험치 획득', percent)]], x2, BODY + 8, w, (h - 16) / 11);
    return k.footer(FOOTER);
  }

  // ── HEXA·심볼 ──
  function hexa() {
    const total = v.cores.reduce((n, c) => n + c.level, 0);
    header('HEXA 코어 레벨 합', comma(total), v.cores.length ? undefined : '아직 HEXA 코어가 없어요');
    // 왼쪽: 심볼. 한 줄에 넷
    const force = { true: v.stat?.아케인포스, false: v.stat?.어센틱포스 };
    let y = BODY;
    [[true, '아케인심볼'], [false, '어센틱심볼']].forEach(([arcane, name]) => {
      const list = v.symbols.filter(s => s.arcane === arcane).slice(0, 8), h = arcane ? 257 : BOTTOM - y;
      panel(X, y, SIDE, h, { tint: arcane ? '#5b8def' : '#b86bff', strength: 0.22 });
      title(name, X + 20, y + 28, { color: C.text });
      if (force[arcane]) muted(comma(force[arcane]), X + SIDE - 20, y + 28, { align: 'right' });
      if (!list.length) muted('장착한 심볼이 없어요', X + SIDE / 2, y + h / 2 + 14, { align: 'center' });
      const cell = (SIDE - 24) / 4;
      list.forEach((s, i) => {
        const cx = X + 12 + cell * (i % 4 + 0.5), cy = y + 78 + Math.floor(i / 4) * 98;
        slot(v.icons.items[s.icon], cx, cy, 50, s.max ? C.gold : undefined);
        T(s.level, cx, cy + 43, { size: 24, bold: true, align: 'center', color: s.max ? C.gold : C.text });
      });
      y += h + GAP;
    });
    // 오른쪽: 코어 두 줄, 아래에 HEXA 스탯
    const w = (right - RX - GAP) / 2, cores = v.cores.slice(0, 12), rows = 6, statH = 92, pitch = (BOTTOM - BODY - statH) / rows, h = pitch - GAP;
    for (let i = 0; i < rows * 2; i++) {
      const c = cores[i], x = RX + (i % 2) * (w + GAP), cy0 = BODY + Math.floor(i / 2) * pitch, cy = cy0 + h / 2, max = c?.level >= CORE_MAX;
      if (!c) { panel(x, cy0, w, h, { base: C.vacant }); continue; }
      panel(x, cy0, w, h, { tint: max ? C.gold : C.accent, strength: max ? 0.3 : 0.14 });
      slot(v.icons.items[c.icon], x + 36, cy, 52, max ? C.gold : undefined);
      T(`Lv.${c.level}`, x + w - 16, cy - 13, { size: 24, bold: true, align: 'right', color: max ? C.gold : C.text });
      T(c.name, x + 74, cy - 13, { size: 23, bold: true, maxWidth: w - 100 - width(`Lv.${c.level}`, 24, true) });
      k.bar(x + 74, cy + 12, w - 90, c.level / CORE_MAX, max ? C.gold : C.accent, 10);
    }
    // 맨 아래: HEXA 스탯은 코어마다 메인 스탯만
    const y2 = BOTTOM - statH + GAP, hs = statH - GAP, x1 = RX + 128, sw = (right - x1 - 12) / 4;
    panel(RX, y2, right - RX, hs, { tint: C.accent, strength: 0.2 });
    title('HEXA', RX + 22, y2 + 27); title('스탯', RX + 22, y2 + 57);
    if (!v.hexaStat.length) muted('아직 없어요', x1 + 12, y2 + hs / 2);
    v.hexaStat.forEach((c, i) => stack(x1 + sw * (i + 0.5), y2 + hs / 2, `Lv.${c.level}`, c.main, { size: 28, maxWidth: sw - 10 }));
    return k.footer(FOOTER);
  }

  // ── 유니온 ── 가로 22칸 × 세로 20칸 판에 블록이 놓인 모양을 그대로 보여 준다
  function union() {
    const u = v.union, r = v.raider;
    header('유니온', comma(u.level), [u.grade, u.artifact && `아티팩트 Lv.${u.artifact}`].filter(Boolean).join(' · '));
    const cell = 26, bw = 22 * cell, bx = right - bw - 6, by = BODY + 5;
    panel(right - bw - 12, BODY, bw + 12, BOTTOM - BODY, { base: C.vacant });
    for (let i = 0; i <= 22; i++) p.rect(bx + i * cell, by, 1, 20 * cell, '#31251f');
    for (let i = 0; i <= 20; i++) p.rect(bx, by + i * cell, bw, 1, '#31251f');
    if (!r?.blocks.length) muted('배치한 공격대가 없어요', bx + bw / 2, by + 10 * cell, { size: 25, align: 'center' });
    for (const b of r?.blocks ?? []) {
      const on = new Set(b.cells.map(c => c.join())), color = BLOCK[b.type] ?? '#8f8f9c';
      for (const [x, y] of b.cells) { // 같은 블록의 이웃 칸(오른쪽·아래)과는 이어 붙인다
        const cx = bx + (x + 11) * cell, cy = by + (10 - y) * cell, e = on.has(`${x + 1},${y}`), s = on.has(`${x},${y - 1}`);
        p.rect(cx + 2, cy + 2, cell - 3, cell - 3, color);
        if (e) p.rect(cx + cell - 1, cy + 2, 3, cell - 3, color);
        if (s) p.rect(cx + 2, cy + cell - 1, cell - 3, 3, color);
        if (e && s && on.has(`${x + 1},${y - 1}`)) p.rect(cx + cell - 1, cy + cell - 1, 3, 3, color);
      }
    }
    // 왼쪽: 점령 효과와 챔피언
    const w = right - bw - 12 - GAP - X, champs = v.champions.slice(0, 6), ch = champs.length ? 150 : 0, eh = BOTTOM - BODY - (ch ? ch + GAP : 0);
    panel(X, BODY, w, eh, { tint: C.accent, strength: 0.18 });
    title('점령 효과', X + 20, BODY + 28);
    const effects = (r?.effects ?? []).map(e => /^(.*?)\s*([\d.]+%?)$/.exec(e)).filter(Boolean).map(([, name, value]) => [name, value]);
    if (!effects.length) muted('없음', X + 20, BODY + 74);
    const max = Math.floor((eh - 56) / 34);
    effects.slice(0, max).forEach(([name, value], i) => { const cy = BODY + 72 + i * 34; T(`+${value}`, X + w - 20, cy, { bold: true, align: 'right', size: 24 }); muted(name, X + 20, cy, { maxWidth: w - 56 - width(`+${value}`, 24, true) }); });
    if (ch) {
      const y = BOTTOM - ch, cw = (w - 24) / 3;
      panel(X, y, w, ch);
      champs.forEach((c, i) => { const cx = X + 12 + cw * (i % 3 + 0.5), cy = y + 38 + Math.floor(i / 3) * 74; T(c.grade || '-', cx, cy - 10, { size: 28, bold: true, align: 'center', color: RANK[c.grade] ?? C.text }); muted(c.job, cx, cy + 20, { align: 'center', maxWidth: cw - 8 }); });
    }
    return k.footer(FOOTER);
  }

  // ── 성장 ── 날마다 번 경험치(레벨의 몇 %)를 막대로
  function grow() {
    const g = v.growth;
    header(`Lv.${me.level}`, percent(me.rate));
    panel(X, BODY, SIDE, BOTTOM - BODY, { tint: C.accent, strength: 0.2 });
    const mid = X + SIDE / 2, item = (y, label, value, small) => { muted(label, mid, y, { size: 24, align: 'center' }); T(value, mid, y + 42, { size: 40, bold: true, align: 'center', maxWidth: SIDE - 30 }); if (small) muted(small, mid, y + 82, { align: 'center', maxWidth: SIDE - 30 }); };
    const gained = gainText(g.total);
    item(BODY + 40, '최근 7일', gained, `하루 평균 ${gainText(g.perDay)}`);
    line(X + 40, BODY + 172, SIDE - 80);
    item(BODY + 216, '다음 레벨까지', g.left === null ? '-' : `${comma(g.left)}일`, g.left === null ? '경험치 변화가 없어요' : '지금 속도로 계속하면');
    line(X + 40, BODY + 348, SIDE - 80);
    item(BODY + 392, '가장 많이 큰 날', g.best ? `${g.best.date} (${g.best.dow})` : '-', g.best ? gainText(g.best.gain) : '');
    panel(RX, BODY, right - RX, BOTTOM - BODY);
    title('날마다 얻은 경험치', RX + 24, BODY + 32);
    const x0 = RX + 24, w = right - RX - 48, base = BOTTOM - 74, top = BODY + 104, slotW = w / g.days.length, most = Math.max(...g.days.map(d => d.gain), 1e-9);
    p.rect(x0, base, w, 2, C.hole);
    g.days.forEach((d, i) => {
      const cx = x0 + slotW * (i + 0.5), h = d.gain ? Math.max(6, (base - top) * d.gain / most) : 0, now = i === g.days.length - 1;
      if (h) p.fill([Painter.roundRectPts(cx - 27, base - h, 54, h, 5)], C.accent, now ? 0.62 : 1);
      T(gainText(d.gain), cx, base - h - 20, { size: 23, bold: true, align: 'center', color: d.gain ? C.text : C.muted, maxWidth: slotW - 6 });
      if (d.up) T('레벨 업', cx, base - h - 48, { size: 22, bold: true, align: 'center', color: C.gold, maxWidth: slotW - 6 });
      muted(now ? '오늘' : d.date, cx, base + 24, { align: 'center' });
      muted(d.dow, cx, base + 52, { align: 'center', color: d.dow === '일' ? '#ff8f86' : d.dow === '토' ? '#8fb8ff' : C.muted });
    });
    return k.footer(FOOTER);
  }

  return { home, gear, stat, hexa, union, grow }[v.tab]();
}

const BLOCK = { 전사: '#e0626e', 마법사: '#4db7dd', 궁수: '#8cc751', 도적: '#a375e0', 해적: '#7f93b8', 하이브리드: '#d977b4', '메이플 M 캐릭터': '#f0b94f' };
const RANK = { SSS: '#ffd166', SS: '#ffd166', S: '#ffb27a', A: '#d7a6ff' };
const gainText = gain => (gain >= 1 ? `${(Math.floor(gain * 100) / 100).toFixed(2)}레벨` : gain ? `+${(gain * 100).toFixed(gain < 0.1 ? 2 : 1)}%` : '0%');
function ellipse(cx, cy, rx, ry) {
  return Array.from({ length: 48 }, (_, i) => i / 24 * Math.PI).flatMap(a => [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
}

// 미리 데우기용 샘플(그림 없이 그린다)
const sampleView = () => ({
  tab: 'home', player: { name: '미리데우기', world: '스카니아', job: '히어로', level: 285, rate: 45.2, guild: '리본', freed: 1 }, look: [0.5, 0.8], main: ['STR'], attack: '공격력', popularity: 12, rank: 1234, dojang: { floor: 60, sec: 754 }, union: { level: 9000, grade: '그랜드 마스터 유니온 5' },
  stat: { 전투력: 123456789, 스타포스: 400, STR: 60000, 공격력: 5000 }, ability: [{ grade: GRADES[0], text: '보스 몬스터 공격 시 데미지 20% 증가' }], sets: [{ name: '칠흑의 보스 세트', count: 5 }], icons: { face: null, body: null, items: {} },
});

const createMapleRenderer = cardRenderer({ name: '메이플', theme: 'maple', draw, sample: sampleView });
const defaultRenderer = createMapleRenderer();
const renderMaple = view => defaultRenderer.render(view);
const warmMapleRender = () => defaultRenderer.warm();

module.exports = { renderMaple, createMapleRenderer, warmMapleRender };
