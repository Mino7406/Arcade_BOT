// 대결규칙.js — 전적 대결에서 이긴 사람에게 XP 를 주는 규칙과 그 기록(DB/duel.json). 화면과 흐름은 대결.js 에 있다.
// 기록이 좋은 사람은 겨룰 때마다 이긴다. 그래서 받는 횟수를 사람마다, 그리고 상대마다 따로 막는다.
const fs = require('fs');
const path = require('path');
const { writeJsonIfChanged } = require('../공통/저장');
const { kstDateString } = require('../공통/시간');
const { logSystem, userLabel } = require('../공통/로그');

const DAY_MS = 24 * 60 * 60 * 1000;
const WIN_XP = 100;       // 이긴 사람이 받는다. 진 사람은 잃지 않는다
const PAIR_DAYS = 7;      // 같은 두 사람은 게임이 달라도 이 기간에 한 번만
const MIN_GAMES = 10;     // 두 사람 모두 이만큼은 한 기록이 있어야 한다
const FILE = path.join(__dirname, '..', '..', 'DB', 'duel.json');

// 연결한 계정 때문에 XP 를 못 거는 까닭(계정.js linkProblem 이 돌려주는 말 → 안내)
const LINK_TEXT = {
  swapped: id => `<@${id}>님이 연결한 계정을 바꾼 지 ${PAIR_DAYS}일이 안 돼 XP는 없어요.`,
  shared: id => `<@${id}>님의 계정은 다른 멤버가 먼저 연결해서 XP는 없어요.`,
};

function createDuelRules({ file = FILE, xp, linkProblem, now = Date.now }) {
  let store = {}; // { [guildId]: { day: { [이긴 사람]: 받은 날(KST) }, pair: { 'a:b': 받은 때(ms) } } }
  const pairKey = pair => [...pair].sort().join(':');
  const usedToday = (guildId, id) => store[guildId]?.day[id] === kstDateString(now());

  function load() {
    try {
      if (fs.existsSync(file)) store = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      console.error('전적 대결 XP 기록 읽기 실패(하루 한 번 · 7일 제한이 새로 시작됨):', err);
      logSystem({ 유형: '저장 오류', 내용: `duel.json 읽기 실패 — 전적 대결 XP 제한이 새로 시작됨: ${err?.message ?? err}` });
      store = {};
    }
  }
  const save = () => writeJsonIfChanged(file, store);

  // 누가 이기든 XP 를 받을 수 없는 까닭. 받을 수 있으면 null
  function problem(guildId, pair, gameId) {
    if (xp.isMinigameXpFrozen()) return xp.isRaidXpFrozen() ? '몬스터 때문에 지금은 XP를 받을 수 없어요.' : '미니게임 XP가 잠시 멈춰 있어 XP는 없어요.';
    const rest = (store[guildId]?.pair[pairKey(pair)] ?? -Infinity) + PAIR_DAYS * DAY_MS - now();
    if (rest > 0) return `이 상대와는 ${Math.ceil(rest / DAY_MS)}일 뒤에 다시 XP를 받을 수 있어요.`;
    if (pair.every(id => usedToday(guildId, id))) return '두 사람 모두 오늘은 이미 XP를 받았어요.';
    for (const id of pair) {
      const why = linkProblem(id, gameId, now());
      if (why) return LINK_TEXT[why](id);
    }
    return null;
  }

  // 겨루기가 끝났을 때: 규칙에 맞으면 이긴 사람에게 XP 를 주고 { xp, leveledUp, newLevel }, 아니면 { why: 까닭 }
  // winner: 이긴 사람 번호(0 | 1), 비기면 null. games: 두 사람의 판 수
  function settle(guildId, pair, winner, game, games) {
    const id = pair[winner];
    const why = winner === null ? '비기면 XP는 없어요.'
      : xp.isExcludedGuild(guildId) ? '테스트 서버라 XP는 쌓이지 않아요.'
        : !xp.isLevelsLoaded() ? 'XP 데이터를 불러오는 중이라 XP는 없어요.'
          : problem(guildId, pair, game.id)
            ?? (Math.min(...games) < MIN_GAMES ? `두 사람 모두 ${MIN_GAMES}판은 해야 XP를 받아요.` : null)
            ?? (usedToday(guildId, id) ? '오늘은 이미 전적 대결로 XP를 받았어요.' : null)
            ?? (xp.isUserXpFrozen(guildId, id) ? '이긴 사람의 XP 지급이 멈춰 있어요.' : null);
    if (why) return { why };
    const g = store[guildId] ??= { day: {}, pair: {} }, today = kstDateString(now());
    for (const key in g.day) if (g.day[key] !== today) delete g.day[key];
    for (const key in g.pair) if (now() - g.pair[key] >= PAIR_DAYS * DAY_MS) delete g.pair[key];
    g.day[id] = today;
    g.pair[pairKey(pair)] = now();
    return { xp: WIN_XP, ...xp.applyXp(guildId, id, WIN_XP, `전적 대결 승리(${game.name}, 상대 ${userLabel(pair[1 - winner])})`) };
  }

  return { load, save, problem, usedToday, settle };
}

module.exports = { createDuelRules, WIN_XP, PAIR_DAYS };
