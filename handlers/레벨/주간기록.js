// 주간기록.js — 주간 결산에 쓸 한 주(KST 월요일 0시 ~ 일요일 밤) 활동을 서버·유저별로 모은다.
// XP 가 오르내리는 길은 모두 레벨링.applyXp 를 지나므로 거기서 record() 를 한 번 부른다. 무엇으로 받았는지는 reason 의 앞 글자로 가른다.
// 레벨링.js 가 이 파일을 불러오므로 여기서 레벨링.js 를 require 하지 않는다.
const fs = require('fs');
const path = require('path');
const { isExcludedGuild } = require('../../config');
const { KST_OFFSET_MS, kstDateString } = require('../공통/시간');
const { writeJsonIfChanged } = require('../공통/저장');
const { logSystem } = require('../공통/로그');

const STORE_PATH = path.join(__dirname, '..', '..', 'DB', 'weekly.json');
const DAY_MS = 24 * 60 * 60 * 1000;
// 유저 기록: xp 합 · levels 오른 레벨 · voice 통화 분 · match 내전·모집 완료 · win 미니게임 승리 · roulette 룰렛 손익 · quiz 정답 · raid 토벌
const KINDS = [
  [/^완료 보너스/, 'match'],
  [/^(오목|틱택토|끝말잇기) .*승리$/, 'win'],
  [/^퀴즈 정답/, 'quiz'],
  [/^레이드 토벌/, 'raid'],
];

let store = {}; // { [guildId]: { week, since, users: { [userId]: 기록 }, last: { week, since, users } | null, posted, off } }
let loaded = false; // 파일을 읽기 전이나 못 읽었을 때 저장하면 기록이 지워진다

function loadWeekly() {
  try {
    if (fs.existsSync(STORE_PATH)) store = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    loaded = true;
  } catch (err) {
    console.error('주간 기록 읽기 실패(이번 주 기록을 저장하지 않음):', err);
    logSystem({ 유형: '저장 오류', 내용: `weekly.json 읽기 실패 — 덮어쓰지 않으려고 주간 기록 저장 중지됨: ${err?.message ?? err}` });
    store = {};
  }
}
function saveWeekly() {
  if (loaded) writeJsonIfChanged(STORE_PATH, store);
}

// 그 시각이 든 주의 월요일 "YYYY-MM-DD"(KST)
function weekOf(now = Date.now()) {
  const day = (new Date(now + KST_OFFSET_MS).getUTCDay() + 6) % 7; // 월 0 … 일 6
  return kstDateString(now - day * DAY_MS);
}
const weekStart = week => Date.parse(`${week}T00:00:00Z`) - KST_OFFSET_MS;

// 그 서버의 기록. 주가 바뀌었으면 지금까지 모은 것을 last 로 넘기고 새로 시작한다.
function guildWeek(guildId, now = Date.now()) {
  const week = weekOf(now);
  let g = store[guildId];
  if (!g) g = store[guildId] = { week, since: now, users: {}, last: null, posted: null, off: false };
  if (g.week < week) {
    g.last = { week: g.week, since: g.since, users: g.users };
    Object.assign(g, { week, since: weekStart(week), users: {} });
  }
  return g;
}

function add(guildId, userId, values, now) {
  if (!guildId || isExcludedGuild(guildId)) return;
  const { users } = guildWeek(guildId, now);
  const u = (users[userId] ??= {});
  for (const [k, v] of Object.entries(values)) if (v) u[k] = (u[k] ?? 0) + v;
}
function record(guildId, userId, amount, levels, reason, now) {
  const values = { xp: amount, levels };
  if (reason?.startsWith('룰렛')) values.roulette = amount;
  const kind = reason && KINDS.find(([re]) => re.test(reason));
  if (kind) values[kind[1]] = 1;
  add(guildId, userId, values, now);
}
const recordVoice = (guildId, userId, now) => add(guildId, userId, { voice: 1 }, now);

module.exports = { STORE_PATH, DAY_MS, loadWeekly, saveWeekly, weekOf, weekStart, guildWeek, record, recordVoice };
