// 아이템.js — 레이드 보상 아이템(룰렛에서 쓰는 것들)의 보유량·이모지를 한곳에서 관리한다.
// 예전에는 해킹툴.js · 블랙월게이트웨이.js · 역린.js 세 파일에 거의 같은 코드가 복사돼 있었다.
// 아이템마다 다른 것(이름·최대 보유량·저장 파일·이모지)은 아래 ITEMS 표 한 줄에만 두고, 저장·지급·사용·이모지 등록은 공통 함수가 맡는다.
//
//  - 🛠️ 해킹 툴        : 일반 레이드 토벌 참가자에게 1개. 룰렛 꽝 직후 쓰면 같은 베팅으로 다시 돌린다.
//  - 🌐 블랙월 게이트웨이: 블랙월 AI 레이드 MVP. 돌리기 전 로비에서 발동하면 그 판이 100% 7️⃣ 잭팟.
//  - 🐲 역린            : 알바트리온 레이드(MVP 2개·일반 1개). 결과 직후 릴 한 칸만 골라 다시 돌린다.
//
// 서버(길드)별로 따로 센다. 지급·사용이 드물어 바뀔 때마다 바로 저장한다(30초 자동 저장에 넣지 않음).
// 이모지는 assets/이모지/*.png 를 봇이 켜질 때 앱 이모지로 등록해 쓴다(ensureItemEmojis). 등록 전이거나 실패하면 fallback 으로 보인다.
// 그림을 바꾸면 name 의 _v 숫자를 올려 새로 등록되게 한다.
//
// 이 모듈은 저장·로그 도구만 require 한다(순환참조 방지).

const fs = require('fs');
const path = require('path');
const { writeJsonIfChanged } = require('../공통/저장');
const { logSystem } = require('../공통/로그');

const EMOJI_DIR = path.join(__dirname, '..', '..', 'assets', '이모지');
const DB_DIR = path.join(__dirname, '..', '..', 'DB');

// 아이템 표. emojis 의 첫 번째(main)가 글자 속 아이템 이모지, 나머지는 버튼 등 보조 이모지.
const ITEMS = {
  hackTool: {
    name: '해킹 툴', max: 2, file: 'hacktool.json',
    emojis: {
      main: { name: 'hacktool_v2', file: 'hacktool.png', fallback: '🛠️', id: null },
      use: { name: 'hackuse_v3', file: 'hackuse.png', fallback: '🛠️', id: null }, // 꽝 확인 메시지의 '사용' 버튼
    },
  },
  gateway: {
    name: '블랙월 게이트웨이', max: 1, file: 'gateway.json',
    emojis: { main: { name: 'blackwall_v1', file: 'blackwall.png', fallback: '🌐', id: null } },
  },
  reroll: {
    name: '역린', max: 2, file: 'reroll.json',
    desc: '룰렛 결과가 나온 직후 릴 **한 칸**만 골라 다시 돌려요', // 로비 보상 안내·사용 확인 창이 같이 쓰는 한 줄 설명
    emojis: { main: { name: 'reroll_v2', file: 'reroll.png', fallback: '🐲', id: null } },
  },
};

// 이름 뒤 조사를 받침에 맞춰 붙인다: withJosa('해킹 툴', '을') → '해킹 툴을', withJosa('해킹 툴', '으로') → '해킹 툴로'
function withJosa(word, josa) {
  const code = word.charCodeAt(word.length - 1) - 0xAC00;
  const jong = code >= 0 && code <= 11171 ? code % 28 : 0; // 0 = 받침 없음, 8 = ㄹ
  const pick = { 을: ['를', '을'], 이: ['가', '이'], 은: ['는', '은'], 과: ['와', '과'] }[josa];
  if (pick) return word + pick[jong ? 1 : 0];
  if (josa === '으로') return word + (jong && jong !== 8 ? '으로' : '로');
  return word + josa;
}

const textEmoji = (e) => (e.id ? `<:${e.name}:${e.id}>` : e.fallback);
const buttonEmoji = (e) => (e.id ? { id: e.id, name: e.name } : e.fallback);

// 아이템 하나의 보유량 저장소: { [guildId]: { [userId]: 개수 } }
function createStore(item) {
  const file = path.join(DB_DIR, item.file);
  let counts = {};
  const load = () => {
    try {
      counts = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) || {} : {};
    } catch (err) {
      console.error(`${item.name} 기록 읽기 실패(보유량이 초기화됨):`, err);
      logSystem({ 유형: '저장 오류', 내용: `${item.file} 읽기 실패 — ${item.name} 보유량 초기화됨: ${err?.message ?? err}` });
      counts = {};
    }
  };
  const save = () => {
    try {
      fs.mkdirSync(DB_DIR, { recursive: true });
      writeJsonIfChanged(file, counts);
    } catch (err) {
      console.error(`${item.name} 저장 실패:`, err);
      logSystem({ 유형: '저장 오류', 내용: `${item.file} 저장 실패: ${err?.message ?? err}` });
    }
  };
  const get = (guildId, userId) => counts[guildId]?.[userId] ?? 0;
  const set = (guildId, userId, n) => {
    if (!counts[guildId]) counts[guildId] = {};
    if (n > 0) counts[guildId][userId] = n;
    else delete counts[guildId][userId];
  };
  // count 개를 더한다(최대 보유량까지). 실제로 받은 개수(0이면 한도라 못 받음).
  const grant = (guildId, userId, count = 1) => {
    const have = get(guildId, userId);
    const given = Math.max(0, Math.min(count, item.max - have));
    if (given <= 0) return 0;
    set(guildId, userId, have + given);
    save();
    return given;
  };
  // 1개 사용. 썼으면 true, 없으면 false.
  const use = (guildId, userId) => {
    const have = get(guildId, userId);
    if (have <= 0) return false;
    set(guildId, userId, have - 1);
    save();
    return true;
  };
  return { load, save, get, grant, use };
}

const stores = Object.fromEntries(Object.entries(ITEMS).map(([key, item]) => [key, createStore(item)]));

// 앱 이모지 목록을 한 번 조회하고, 없는 것만 등록한다(봇이 켜질 때 한 번). 그림 파일이 없으면 fallback 으로 둔다.
async function ensureItemEmojis(client) {
  const manager = client.application?.emojis;
  if (!manager) return false;
  let list;
  try {
    list = await manager.fetch();
  } catch (err) {
    console.error('아이템 이모지 목록 조회 실패(대신 이모지로 표시):', err);
    return false;
  }
  for (const item of Object.values(ITEMS)) {
    for (const e of Object.values(item.emojis)) {
      try {
        let emoji = list.find(x => x.name === e.name);
        if (!emoji) {
          const file = path.join(EMOJI_DIR, e.file);
          if (!fs.existsSync(file)) continue;
          emoji = await manager.create({ attachment: file, name: e.name });
          logSystem({ 유형: '봇 상태', 내용: `${item.name} 앱 이모지 등록 (${e.name})` });
        }
        e.id = emoji.id;
      } catch (err) {
        console.error(`${item.name} 이모지 ${e.name} 준비 실패(대신 ${e.fallback}로 표시):`, err);
      }
    }
  }
  return true;
}

function loadItems() { for (const s of Object.values(stores)) s.load(); }

// 화면 모음(tests/카드화면.js)처럼 봇 없이 그릴 때 이모지 자리를 채우는 용도
const setItemEmojiId = (key, id) => { for (const e of Object.values(ITEMS[key].emojis)) e.id = id; };

const { hackTool: HT, gateway: GW, reroll: RR } = ITEMS;

module.exports = {
  ITEMS, EMOJI_DIR, withJosa, ensureItemEmojis, loadItems, setItemEmojiId,

  // ── 해킹 툴 ──
  HACK_TOOL_NAME: HT.name,
  HACK_TOOL_MAX: HT.max,
  hackToolWith: (josa) => withJosa(HT.name, josa),
  hackToolEmoji: () => textEmoji(HT.emojis.main),
  hackToolButtonEmoji: () => buttonEmoji(HT.emojis.main),
  hackUseEmoji: () => textEmoji(HT.emojis.use), // '해킹 툴 N회 사용' 표시
  hackUseButtonEmoji: () => buttonEmoji(HT.emojis.use),
  getHackTools: stores.hackTool.get,
  grantHackTool: (g, u) => stores.hackTool.grant(g, u, 1) > 0, // 받았으면 true, 최대 보유라 못 받았으면 false
  useHackTool: stores.hackTool.use,

  // ── 블랙월 게이트웨이 ──
  GATEWAY_NAME: GW.name,
  GATEWAY_MAX: GW.max,
  gatewayEmoji: () => textEmoji(GW.emojis.main),
  gatewayButtonEmoji: () => buttonEmoji(GW.emojis.main),
  getGateways: stores.gateway.get,
  grantGateway: (g, u) => stores.gateway.grant(g, u, 1) > 0,
  useGateway: stores.gateway.use,

  // ── 역린 ──
  REROLL_NAME: RR.name,
  REROLL_MAX: RR.max,
  REROLL_DESC: RR.desc,
  rerollEmoji: () => textEmoji(RR.emojis.main),
  rerollButtonEmoji: () => buttonEmoji(RR.emojis.main),
  getRerolls: stores.reroll.get,
  grantReroll: stores.reroll.grant, // 실제로 받은 개수(0이면 한도)
  useReroll: stores.reroll.use,
};
