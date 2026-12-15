// 상주.js — 도주하지 않고 남아 있는 몬스터(raid.persistent)의 규칙과 모집 대기 중 XP 차감(raid.drain).
// 몬스터 데이터의 raid 블록만 보고 움직인다(지금은 블랙월·알바트리온 모두 persistent 만 쓰고 drain 은 쓰는 몬스터가 없음). 예전에는 레이드/index.js 안에 있었다.
const { deductXpFromAll, isExcludedGuild } = require('../레벨/레벨링');
const { logSystem } = require('../공통/로그');

// '남아 있는' 몬스터의 레이드 규칙은 몬스터 파일의 raid 블록이 정한다(Monster/블랙월/데이터.json):
// persistent = 모집 시간 제한·도주 없음 · drain = 대기 중 모든 유저 XP 실시간 차감 · defeatPenaltyXp = 패배 1번당 고정 차감 · clearXp·mvpBonusXp·mvpItem = 보상.
const raidRules = (r) => r?.monster?.raid ?? null;
const isPersistent = (r) => !!raidRules(r)?.persistent;
const DRAIN_LOG_MS = 10 * 60 * 1000; // 대기 차감은 5초마다라 로그는 10분에 한 번만 요약해서 남긴다
// 대기 차감 한 번(intervalMs 마다)의 몫(소수): 분당 minPerMin~maxPerMin 중 무작위 값을 intervalMs 만큼의 시간으로 환산
const drainShare = (cfg) => (cfg.minPerMin + Math.random() * (cfg.maxPerMin - cfg.minPerMin)) * (cfg.intervalMs / 60000);
// 잃은 XP 표시: 정수로 깎인 양 + 아직 안 깎인 소수점(내림, 소수 첫째 자리) — 숫자가 틱마다 움직여 보이게
const lostShown = (r) => (Math.floor(((r.lostPerUser || 0) + (r.drainCarry || 0)) * 10) / 10).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const waitedNow = (r, now = Date.now()) => (r.waitedMs || 0) + (r.waitSince ? Math.max(0, now - r.waitSince) : 0);

// 모집 대기 중 흐른 시간만큼 XP를 깎는다(drain.intervalMs=5초마다 min~max 무작위). 전투 중·끝난 뒤에는 안 깎는다.
// 봇이 꺼져 있던 사이에 흐른 시간도 다음 틱에서 한꺼번에 따라잡는다. 레벨 시스템이 없는 서버(테스트 서버)는 숫자만 센다.
function drainTick(r, now = Date.now()) {
  const rules = raidRules(r);
  if (!rules?.persistent || !rules.drain || r.phase !== 'recruit' || !r.waitSince) return false;
  const step = rules.drain.intervalMs;
  const waited = waitedNow(r, now);
  const steps = Math.min(Math.floor((waited - (r.drainedMs || 0)) / step), Math.floor((14 * 24 * 60 * 60 * 1000) / step));
  if (steps <= 0) return false;
  let total = 0;
  for (let i = 0; i < steps; i++) { r.drainCarry = (r.drainCarry || 0) + drainShare(rules.drain); const whole = Math.floor(r.drainCarry); r.drainCarry -= whole; total += whole; } // 소수점은 이월
  const cap = rules.drain.maxTotal; // 대기 차감 누적 한도(패배 차감은 별개, 한도와 무관하게 그대로 들어간다)
  if (cap > 0) { total = Math.max(0, Math.min(total, cap - (r.drainLost || 0))); if ((r.drainLost || 0) + total >= cap) r.drainCarry = 0; }
  r.drainLost = (r.drainLost || 0) + total;
  r.drainedMs = (r.drainedMs || 0) + steps * step;
  r.lostPerUser = (r.lostPerUser || 0) + total;
  if (total > 0 && r.freezesXp && !isExcludedGuild(r.guildId)) {
    deductXpFromAll(r.guildId, total, '', { quiet: true });
    r.drainLogAcc = (r.drainLogAcc || 0) + total;
    if (!r.drainLogAt) r.drainLogAt = now;
    else if (now - r.drainLogAt >= DRAIN_LOG_MS) { logSystem({ 유형: "XP 지급", 내용: "레이드 대기 차감 " + r.monster.name + " — 최근 " + Math.round((now - r.drainLogAt) / 60000) + "분간 모든 유저 -" + r.drainLogAcc + " XP" }); r.drainLogAt = now; r.drainLogAcc = 0; }
  }
  return true;
}

module.exports = { raidRules, isPersistent, drainShare, lostShown, waitedNow, drainTick };
