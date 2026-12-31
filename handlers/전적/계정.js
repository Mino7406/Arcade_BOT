// 계정.js — /전적에서 쓰는 게임 계정 연결 저장소와 "테스트 서버 한정" 판정.
// 저장 모양: { [discordUserId]: { lol?: { puuid, name, tag }, valorant?: { name, tag, region }, er?: { name }, ow?: { name, tag }, maple?: { name } } }
// 계정마다 at(그 계정을 연결한 때), swapped(다른 계정에서 바꿔 연결했으면 true)가 붙는다. 이 표시가 생기기 전에 연결한 것에는 없다.
const fs = require('fs');
const path = require('path');
const { writeJsonIfChanged } = require('../공통/저장');
const { RECORD_SEARCH_TEST_ONLY, RECORD_SEARCH_CHANNEL_IDS, RECORD_DUEL_CHANNEL_IDS, isTestGuild } = require('../../config');
const { isTempVoiceChannel } = require('../레벨/음성채널');

const ACCOUNTS_PATH = path.join(__dirname, '..', '..', 'DB', 'riot-accounts.json');
let accounts = {};
let dirty = false; // 마지막 저장 뒤 바뀌었나

// "이름#태그" → { name, tag }. 이름 3~16자(공백·한글 허용), 태그 3~5자(영문·숫자). 틀리면 null.
function parseRiotId(text) {
  if (typeof text !== 'string') return null;
  const i = text.lastIndexOf('#');
  if (i < 0) return null;
  const name = text.slice(0, i).trim();
  const tag = text.slice(i + 1).trim();
  if (name.length < 3 || name.length > 16) return null;
  if (!/^[A-Za-z0-9]{3,5}$/.test(tag)) return null;
  return { name, tag };
}

function loadRecordAccounts() {
  try {
    if (fs.existsSync(ACCOUNTS_PATH)) accounts = JSON.parse(fs.readFileSync(ACCOUNTS_PATH, 'utf8'));
  } catch (err) {
    console.error('전적 계정 연결 읽기 실패(연결 정보가 초기화됨):', err);
    accounts = {};
  }
}

function saveRecordAccounts() {
  if (!dirty) return;
  writeJsonIfChanged(ACCOUNTS_PATH, accounts);
  dirty = false;
}

function getLinked(userId) {
  return accounts[userId] ?? null;
}

const SWAP_MS = 7 * 24 * 60 * 60 * 1000;
const fullName = a => `${a.name}#${a.tag ?? ''}`.toLowerCase();
const sameAccount = (a, b) => (!!a.puuid && a.puuid === b.puuid) || fullName(a) === fullName(b);

function setLinked(userId, linked, now = Date.now()) {
  const old = accounts[userId] ?? {}, next = { ...old };
  for (const [game, acc] of Object.entries(linked)) {
    const before = old[game], { at, swapped } = !before ? { at: now } : sameAccount(before, acc) ? before : { at: now, swapped: true };
    next[game] = { ...acc, ...(at && { at }), ...(swapped && { swapped }) };
  }
  accounts[userId] = next;
  dirty = true;
}

// 전적 대결에서 이 계정에 XP 를 줄 수 없는 까닭: 'swapped'(다른 계정으로 바꾼 지 7일이 안 됨) | 'shared'(다른 멤버가 먼저 연결한 계정) | null
function linkProblem(userId, game, now = Date.now()) {
  const acc = accounts[userId]?.[game];
  if (!acc) return null;
  if (acc.swapped && now - acc.at < SWAP_MS) return 'swapped';
  return Object.entries(accounts).some(([id, a]) => id !== userId && a[game] && (a[game].at ?? 0) < (acc.at ?? 0) && sameAccount(a[game], acc)) ? 'shared' : null;
}

// 테스트 한정 동안은 테스트 서버(길드)에서만 true.
function canUseRecordSearch(guildId) {
  return !RECORD_SEARCH_TEST_ONLY || isTestGuild(guildId);
}

// 이 채널에서 /전적을 쓸 수 있나: 테스트 서버는 어디서나, 그 밖에는 메인·TTS 채팅과 임시 음성채널 채팅방에서만.
function canUseRecordChannel(guildId, channelId) {
  return isTestGuild(guildId) || RECORD_SEARCH_CHANNEL_IDS.includes(channelId) || isTempVoiceChannel(channelId);
}

// 전적 대결은 놀이터와 메인 채팅에서만 한다. 놀이터의 /전적은 전적 대결 카드로 열리고, 메인 채팅은 전적 검색 카드에 [전적 대결] 버튼이 붙는다.
function canCompareHere(guildId, channelId) {
  return isTestGuild(guildId) || RECORD_DUEL_CHANNEL_IDS.includes(channelId);
}

module.exports = { canUseRecordChannel, canCompareHere, parseRiotId, loadRecordAccounts, saveRecordAccounts, getLinked, setLinked, linkProblem, canUseRecordSearch };
