// 레벨 복구·차감 하한 테스트: node tests/레벨복구테스트.js
// 레벨 모듈은 DB/를 handlers 옆 폴더로 잡으므로, 임시 폴더에 handlers·config.js를 복사해 그 안에서 돌린다(진짜 DB를 건드리지 않음).
const fs = require('fs'), os = require('os'), path = require('path');
const repo = path.join(__dirname, '..');
process.env.NODE_PATH = path.join(repo, 'node_modules');
require('module').Module._initPaths(); // 임시 폴더에서도 discord.js 등을 찾게
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lvrestore-'));
fs.cpSync(path.join(repo, 'handlers'), path.join(tmp, 'handlers'), { recursive: true });
fs.cpSync(path.join(repo, 'config.js'), path.join(tmp, 'config.js'));
fs.mkdirSync(path.join(tmp, 'DB'));

let fail = 0, pass = 0;
const assert = (ok, name) => { if (ok) { pass++; console.log('✅ ' + name); } else { fail++; console.log('❌ ' + name); } };

const config = require(path.join(tmp, 'config.js'));
const G = '1339928155359543306'; // 본서버
const EX = config.EXCLUDED_GUILD_IDS[0]; // 레벨 시스템 제외 서버
const [TTS1, TTS2] = config.XP_TTS_CHANNEL_IDS;
const PLAY = config.LEVEL_UP_ANNOUNCE_CHANNEL_ID, XPCH = config.XP_CHANNEL_ID;

// 유저 id는 실제처럼 17자리 이상이어야 정규식에 걸린다
const U = (n) => `10000000000000000${n}`;
const levelsFile = path.join(tmp, 'DB', 'levels.json');
const recordFile = path.join(tmp, 'DB', 'level-restore.json');

(async () => {
  try {
    const lv = require(path.join(tmp, 'handlers/레벨/레벨링.js'));
    const R = require(path.join(tmp, 'handlers/레벨/레벨복구.js'));
    const start = (L) => lv.xpForLevelStart(L);

    // ── 1) 차감 하한: 지금 레벨의 시작 XP 밑으로는 안 내려간다 ──
    fs.writeFileSync(levelsFile, JSON.stringify({ [G]: { a: start(10) + 300, b: start(10) + 20, c: start(10), d: 40, e: 0 } }));
    lv.loadLevels();
    const d1 = lv.deductXpFromAll(G, 200, '테스트');
    assert(lv.getXp(G, 'a') === start(10) + 100, '여유 있는 유저는 200 그대로 깎임');
    assert(lv.getXp(G, 'b') === start(10) && lv.levelFromXp(lv.getXp(G, 'b')).level === 10, '레벨 시작점 근처 유저는 시작점에서 멈춤(Lv.10 유지)');
    assert(lv.getXp(G, 'c') === start(10), '이미 시작점이면 안 깎임');
    assert(lv.getXp(G, 'd') === 0 && lv.getXp(G, 'e') === 0, 'Lv.0은 시작점이 0이라 0까지');
    assert(d1.affected === 3 && d1.total === 200 + 20 + 40, `영향 인원·합계는 실제 깎인 값(3명/260 → ${d1.affected}명/${d1.total})`);

    // ── 2) 레벨 복구 ──
    // 랭킹: U(10)이 1위(Lv.25), 채우기 33명이 2~34위(Lv.20), U(11)이 딱 35위(Lv.19) → 1~34위는 복구 안 함, 35위부터 복구
    const fillers = Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`top${i}`, start(20) + i]));
    fs.writeFileSync(levelsFile, JSON.stringify({
      [G]: { ...fillers, [U(10)]: start(25), [U(11)]: start(19), [U(1)]: 0, [U(2)]: start(4) + 10, [U(3)]: start(2) + 50, [U(4)]: 0, [U(5)]: 0, [U(7)]: 0, [U(8)]: 0 },
      [EX]: { [U(6)]: 0 },
    }));
    lv.loadLevels();
    lv.setUserXpFrozen(G, U(4), true); // 관리자가 막아 둔 유저

    // 가짜 디스코드: 메시지 id는 시각으로 만든 스노우플레이크라 before 조회가 진짜처럼 동작한다
    const sf = (ms) => String((BigInt(ms) - 1420070400000n) << 22n);
    const T = (s) => Date.parse(s + '+09:00');
    let seq = 0;
    const msg = (time, author, { content = '', components = [] } = {}) => { const ts = T(time) + (seq++); return { id: sf(ts), createdTimestamp: ts, author: { id: author }, content, embeds: [], components }; };
    const card = (uid, L) => lv.buildLevelUpPayload(uid, L).components; // 지금 쓰는 카드(컴포넌트 V2) 모양 그대로
    const channels = {};
    let fetchCalls = 0, failAt = Infinity;
    const mkChannel = (id, guildId, list) => {
      const sorted = list.sort((x, y) => y.createdTimestamp - x.createdTimestamp);
      channels[id] = { id, guildId, messages: { fetch: async ({ limit, before }) => {
        if (++fetchCalls >= failAt) throw new Error('가짜 네트워크 오류');
        const got = sorted.filter(m => !before || BigInt(m.id) < BigInt(before)).slice(0, limit);
        return new Map(got.map(m => [m.id, m]));
      } } };
    };
    const chatter = (n, from) => Array.from({ length: n }, (_, i) => msg(`2026-10-${String(1 + (i % 28)).padStart(2, '0')}T12:00:00`, from));

    mkChannel(PLAY, G, [
      ...chatter(240, U(9)), // 사람들 잡담(250개가 넘어 여러 번 나눠 읽는지 확인)
      msg('2026-08-10T10:00:00', 'BOT', { content: `<@${U(1)}>님이 5레벨을 달성했어요. 🎉` }), // 옛 글자 모양
      msg('2026-11-20T10:00:00', 'BOT', { components: card(U(1), 7) }), // 지금 카드 모양
      msg('2026-11-21T10:00:00', 'BOT', { components: card(U(2), 3) }),
      msg('2026-09-01T10:00:00', 'BOT', { content: `🎊 <@${U(3)}>님이 **6레벨**을 달성했어요!` }),
      msg('2026-09-02T10:00:00', 'BOT', { components: card(U(4), 5) }),
      msg('2026-09-03T10:00:00', U(5), { content: `<@${U(5)}>님이 99레벨을 달성했어요. 🎉` }), // 사람이 흉내 낸 글 → 무시
      msg('2026-09-04T10:00:00', 'BOT', { components: card(U(10), 30) }), // 랭킹 1위인데 레벨이 내려간 사람
      msg('2026-09-05T10:00:00', 'BOT', { components: card(U(11), 22) }), // 딱 35위인데 레벨이 내려간 사람
    ]);
    mkChannel(XPCH, G, [
      ...chatter(30, U(9)),
      msg('2026-08-20T10:00:00', 'BOT', { content: `<@${U(7)}>님이 9레벨을 달성했어요. 🎉` }), // 08-04 이후 XP 채널은 안 읽음(이 무렵 축하는 놀이터로 감)
      msg('2026-07-30T10:00:00', 'BOT', { content: `<@${U(8)}>님이 4레벨을 달성했어요. 🎉` }), // 옛 시절 XP 채널 축하 → 읽음
      msg('2026-07-01T10:00:00', 'BOT', { content: `<@${U(8)}>님이 30레벨을 달성했어요. 🎉` }), // 레벨 시스템 이전(그 묶음에서 멈추므로 섞여 들어와도 07-23 이전 묶음은 더 안 읽음)
    ]);
    mkChannel(TTS1, EX, [msg('2026-07-29T10:00:00', 'BOT', { content: `<@${U(6)}>님이 3레벨을 달성했어요. 🎉` })]); // 제외 서버
    // TTS2는 없는 채널(삭제됨) → 건너뜀
    const client = { user: { id: 'BOT' }, channels: { fetch: async (id) => channels[id] ?? null } };

    assert(R.levelUpsInMessage(msg('2026-11-01T00:00:00', 'BOT', { components: card(U(1), 12) })).some(([u, L]) => u === U(1) && L === 12), '카드(컴포넌트 V2) 레벨업 문구에서 유저·레벨 읽기');

    const r1 = await R.restoreLostLevelsOnce(client, { recordPath: recordFile });
    assert(!r1.error, `복구 오류 없음${r1.error ? ' — ' + r1.error.message : ''}`);
    assert(lv.getXp(G, U(1)) === start(7), `최고 레벨(글자 5 · 카드 7 중 7)의 시작 XP로 복구 (${lv.getXp(G, U(1))})`);
    assert(lv.getXp(G, U(2)) === start(4) + 10, '지금 레벨(4)이 최고 레벨(3)보다 높으면 그대로');
    assert(lv.getXp(G, U(3)) === start(6), 'Lv.2로 떨어진 유저 → Lv.6 시작 XP');
    assert(lv.getXp(G, U(4)) === 0 && r1.skippedFrozen.some(s => s.userId === U(4)), 'XP 지급 정지 유저는 복구하지 않고 따로 표시');
    assert(lv.getXp(G, U(5)) === 0, '사람이 쓴 흉내 글은 무시');
    assert(lv.getXp(G, U(7)) === 0, '08-04 이후 XP 채널 글은 읽지 않음');
    assert(lv.getXp(G, U(8)) === start(4), '07-23~08-03 XP 채널 축하 기록으로 복구(07-23 이전 기록은 무시)');
    assert(lv.getXp(EX, U(6)) === 0, '레벨 시스템 제외 서버는 건너뜀');
    assert(r1.stats.skippedChannels.includes(TTS2), '없는 채널은 건너뛰고 계속');
    assert(R.PROTECTED_TOP_RANK === 34, '랭킹 보호 범위는 1~34위');
    assert(lv.getXp(G, U(10)) === start(25) && r1.skippedTop.some(s => s.userId === U(10) && s.rank === 1), '랭킹 1위는 레벨이 내려갔어도 복구 안 함(제외 명단에 순위와 함께 남음)');
    assert(lv.getXp(G, U(11)) === start(22), '딱 35위는 복구함');
    assert(r1.skippedTop.length === 1, `랭킹 제외는 1명(채우기 33명은 레벨이 안 내려가 대상 아님) (${r1.skippedTop.length})`);
    assert(r1.restored.length === 4, `복구 인원 4명 (${r1.restored.length})`);
    const saved = JSON.parse(fs.readFileSync(levelsFile, 'utf8'));
    assert(saved[G][U(1)] === start(7), 'levels.json에 바로 저장');
    const rec = JSON.parse(fs.readFileSync(recordFile, 'utf8'));
    assert(rec.restored.length === 4 && rec.restored.find(x => x.userId === U(3))?.oldLevel === 2 && rec.skippedTop[0]?.userId === U(10), '복구 기록 파일에 누가 몇 레벨에서 몇 레벨로 갔는지 · 랭킹으로 제외된 사람 남음');

    // 다시 켜도 또 돌지 않는다(그 뒤 내기·관리자 조정으로 내려간 건 되돌리지 않게)
    lv.setXp(G, U(1), 0);
    const r2 = await R.restoreLostLevelsOnce(client, { recordPath: recordFile });
    assert(r2.skipped && lv.getXp(G, U(1)) === 0, '기록 파일이 있으면 다시 복구하지 않음');

    // 읽다가 실패하면 아무것도 바꾸지 않고 기록도 안 남겨 다음 재시작에 다시 시도
    fs.rmSync(recordFile);
    fetchCalls = 0; failAt = 3; // 놀이터를 읽는 도중 실패
    const r3 = await R.restoreLostLevelsOnce(client, { recordPath: recordFile });
    assert(r3.error && lv.getXp(G, U(1)) === 0 && !fs.existsSync(recordFile), '채널 읽기 실패 → 하나도 안 바꾸고 기록도 안 남김');
    failAt = Infinity;
    const r4 = await R.restoreLostLevelsOnce(client, { recordPath: recordFile });
    assert(!r4.error && lv.getXp(G, U(1)) === start(7) && fs.existsSync(recordFile), '다음 시도에서 정상 복구');
  } catch (err) {
    fail++;
    console.log('❌ 테스트 중 오류: ' + (err.stack || err));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`\n통과 ${pass} · 실패 ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})();
