// 연출.js — 원숭이 대장 전용 그림 — 부하 원숭이·바나나.
// 예전에는 handlers/레이드/그림.js 안에 섞여 있었다. 그림.js 가 처음 쓸 때 이 함수에 자기 그리기 도구(ART)를 넘겨 한 번 만든다.
// 그리는 중 바뀌는 상태(p)는 그림.js 에 있어서 ART.이름 으로 읽고 쓴다.
// 그림.js 는 findMonsterExport('연출', 'minions') 로 찾는다.

function createArt(ART) {
  const {
    W, text, bar, drawPixels, dot, haze,
  } = ART;

const BANANA = { rows: ['...y', '..yy', '.yyd', 'yyd.', 'dd..'], palette: { y: '#f5d040', d: '#a8781a' } };
const MINION_SPOTS = [-172, 172, -262];
function drawMinions(b, last, showingResult) {
  const mn = b.monster.minions;
  const list = b.minions ?? [];
  if (!mn || !list.length) return false;
  let shown = false;
  list.forEach((mi, i) => {
    const hitNow = showingResult ? last?.minionHits?.[i] : 0;
    if (mi.hp <= 0 && !hitNow) return;
    shown = true;
    const cx = W / 2 + MINION_SPOTS[i % MINION_SPOTS.length], cy = 222;
    if (showingResult && last?.summoned) {
      for (const [dx, dy, r] of [[-30, 26, 12], [28, 28, 11], [0, 34, 14]]) haze(cx + dx, cy + dy, r, '#c9a27a', 0.45);
      for (const [dx, dy] of [[-40, 10], [42, 6], [-22, -30], [24, -34]]) dot(cx + dx, cy + dy, 4, '#e8d0b0');
    }
    drawPixels(mn.sprite, cx, cy, 6, { dim: mi.hp <= 0, colors: b.rage ? mn.sprite.rageColors : null });
    bar(cx - 36, cy + 42, 72, 10, mi.hp / mi.maxHp, '#f0b232');
    if (hitNow) {
      // 머리 위는 몬스터 기술 말풍선과 겹쳐서 HP 막대 아래에(결과 화면엔 예고 상자가 없음)
      ART.p.roundRect(cx - 34, cy + 58, 68, 28, 8, '#100c09');
      text(`-${hitNow}`, cx, cy + 72, 22, '#ff5a45');
    }
  });
  return shown;
}

// ── 알바트리온 전용 헤더(기본 틀 대신): 갈라진 석판에 뿔 장식, 왼쪽 TURN 메달·오른쪽 속성 메달, 가운데 보스 HP 바(10% 눈금·분노 40% 표식)와 억제 게이지·에스카톤 ──

  return {
    BANANA, drawMinions,
  };
}

module.exports = { minions: createArt };
