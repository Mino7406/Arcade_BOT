// 알바트리온 전용 속성 직업 4종(데이터.json 의 partyClasses: "elemental").
// 봇이 몬스터 폴더를 읽을 때(handlers/레이드/몬스터.js loadMonsters) ROLES 에 더해지고, ROLE_SETS[SET] = ORDER 로 등록된다.
// kind 는 행동 분기용(기존 직업과 같은 동작 공유), hideName 은 화면에 이모지만 쓴다. 아이콘은 같은 폴더의 아이콘.js.
const SET = 'elemental';
const ORDER = ['fire', 'water', 'thunder', 'ice'];
const ROLES = {
  fire: {
    kind: 'sword', element: 'fire', hideName: true,
    name: '화염', emoji: '🔥', attack: [100, 120], hpWeight: 1.15,
    skill: { name: '플레임 버스트', cooldown: 3, damage: [270, 320], desc: '270~320 피해' },
  },
  thunder: {
    kind: 'archer', element: 'thunder', hideName: true,
    name: '번개', emoji: '⚡', attack: [80, 100], critChance: 0.25, critMultiplier: 1.5, hpWeight: 1.15,
    skill: { name: '체인 라이트닝', cooldown: 3, damage: [220, 260], critChance: 0.3, desc: '220~260 피해, 치명타 확률 30%' },
  },
  water: {
    kind: 'healer', element: 'water', hideName: true,
    name: '물', emoji: '💧', attack: [40, 60], hpWeight: 0.9,
    skill: { name: '아쿠아 웨이브', cooldown: 3, desc: '아군 전원 HP +20, 쓰러진 아군은 HP 25로 부활' },
  },
  ice: {
    kind: 'frost', element: 'ice', hideName: true,
    name: '얼음', emoji: '❄️', attack: [60, 80], hpWeight: 1.0,
    skill: { name: '프로스트 월', cooldown: 3, desc: '이번 턴 아군 전원이 받는 피해 -40%' },
  },
};

module.exports = { SET, ORDER, ROLES };
