// 이터널 리턴 공식 API 호출 테스트: node tests/전적/이리API테스트.js
// 응답 모양은 윤수봇이 실제로 쓰는 것과 같게 만들었다. 네트워크는 쓰지 않는다.
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { createErClient, ErError, erErrorMessage } = require(path.join(root, 'handlers', '전적', '이리API.js'));

const KEY = 'SECRET-KEY-VALUE';
const res = (body, status = 200) => ({ status, ok: status >= 200 && status < 300, json: async () => { if (body === undefined) throw new SyntaxError('JSON 아님'); return body; } });
// routes: 경로 → 응답 하나 또는 차례로 줄 응답 배열
function client(routes, { key = KEY } = {}) {
  const calls = [], waits = [];
  const fetchFn = async (url, opt) => {
    const p = url.replace('https://open-api.bser.io', '');
    calls.push({ path: p, opt });
    const r = routes[p];
    const out = Array.isArray(r) ? r.shift() : r;
    if (out instanceof Error) throw out;
    if (!out) throw new Error(`준비되지 않은 경로 ${p}`);
    return out;
  };
  const limiter = { schedule: fn => fn(), penalize: ms => waits.push(ms) };
  return { c: createErClient({ key, fetchFn, limiter }), calls, waits };
}
const kind = k => e => e instanceof ErError && e.kind === k;

(async () => {
  // 닉네임 → 계정. 한글은 주소에 맞게 바꾸고 키는 헤더로만 보낸다.
  const nickPath = `/v1/user/nickname?query=${encodeURIComponent('윤수 팬')}`;
  let t = client({ [nickPath]: res({ code: 200, user: { userId: 'U-1', nickname: '윤수 팬' } }) });
  assert.deepStrictEqual(await t.c.user('윤수 팬'), { uid: 'U-1', name: '윤수 팬' });
  assert.strictEqual(t.calls[0].opt.headers['x-api-key'], KEY);
  assert.ok(!t.calls[0].path.includes(KEY));

  // 없는 닉네임: 본문 code 404(HTTP 200) · HTTP 404 · user 없음 모두 not_found
  const q = '/v1/user/nickname?query=x';
  for (const r of [res({ code: 404, message: 'Not Found' }), res({ message: 'Not Found' }, 404), res({ code: 200 })]) {
    await assert.rejects(client({ [q]: r }).c.user('x'), kind('not_found'));
  }
  await assert.rejects(client({ [q]: res({ message: 'Forbidden' }, 403) }).c.user('x'), kind('denied'));
  await assert.rejects(client({ [q]: res({ code: 500 }) }).c.user('x'), kind('unavailable'));
  await assert.rejects(client({ [q]: res(undefined, 502) }).c.user('x'), kind('unavailable'));
  await assert.rejects(client({ [q]: res(undefined, 200) }).c.user('x'), kind('unavailable'), 'JSON 이 아닌 응답');
  await assert.rejects(client({ [q]: new TypeError(`fetch failed ${KEY}`) }).c.user('x'), e => kind('unavailable')(e) && !`${e.message}${e.stack}`.includes(KEY));
  await assert.rejects(client({ [q]: Object.assign(new Error('가득'), { queueFull: true }) }).c.user('x'), kind('rate'));

  // 429: 쉬었다가 다시, 세 번까지
  const ok = () => res({ code: 200, user: { userId: 'U', nickname: 'x' } });
  t = client({ [q]: [res({ code: 429 }), res({ message: 'Too Many Requests' }, 429), ok()] });
  assert.strictEqual((await t.c.user('x')).uid, 'U');
  assert.strictEqual(t.waits.length, 2); assert.ok(t.waits.every(w => w >= 1000));
  t = client({ [q]: [1, 2, 3, 4, 5].map(() => res({ code: 429 })) });
  await assert.rejects(t.c.user('x'), kind('rate'));
  assert.strictEqual(t.calls.length, 4);

  // 키가 없으면 부르지 않는다
  t = client({}, { key: '' });
  await assert.rejects(t.c.user('x'), kind('no_key'));
  assert.strictEqual(t.calls.length, 0);

  // 시즌: 지금 시즌의 번호·이름·시작 시각(한국 시각)
  t = client({ '/v2/data/Season': res({ code: 200, data: [
    { seasonID: 42, seasonName: 'Pre', isCurrent: 0, seasonStart: '2026-11-12 11:00:00' }, { seasonID: 43, seasonName: 'Season22', isCurrent: 1, seasonStart: '2026-11-19 11:00:00' }, { seasonID: 44, seasonName: 'Next', isCurrent: 0 }] }) });
  assert.deepStrictEqual(await t.c.season(), { id: 43, name: 'Season22', startAt: Date.parse('2026-11-19T02:00:00Z') });

  // 랭크: 스쿼드(3). 기록이 없으면(404) 0
  t = client({ '/v1/rank/uid/U/43/3': [res({ code: 200, userRank: { mmr: 5123, rank: 4567 } }), res({ code: 404 }), res({ code: 200 })] });
  assert.deepStrictEqual(await t.c.rank('U', 43), { rp: 5123, rank: 4567 });
  assert.deepStrictEqual(await t.c.rank('U', 43), { rp: 0, rank: 0 });
  assert.deepStrictEqual(await t.c.rank('U', 43), { rp: 0, rank: 0 });

  // 경기: 필요한 값만 남긴다. 다음 쪽은 next 로.
  const raw = {
    gameId: 777, matchingMode: 3, characterNum: 35, skinCode: 1035002, gameRank: 2, victory: 0, teamKill: 9, playerKill: 4, playerAssistant: 3, playerDeaths: 2, damageToPlayer: 15432,
    mmrGain: -12, mmrAfter: 5111, startDtm: '2026-12-28T21:30:00.000+0900', playTime: 1200, equipment: { 1: 202, 0: 101, 2: 0 }, equipmentGrade: { 0: 5, 1: 4, 2: 0 },
    seasonId: 43, accountLevel: 88, teamNumber: 3, nickname: 'x', hugeLog: 'x'.repeat(5000),
  };
  t = client({ '/v1/user/games/uid/U': res({ code: 200, userGames: [raw, { ...raw, gameId: 776, matchingMode: 6, gameRank: 1, victory: 1, mmrGain: undefined, equipment: null, equipmentGrade: null }], next: 776 }), '/v1/user/games/uid/U?next=776': res({ code: 404 }) });
  const page = await t.c.games('U');
  assert.deepStrictEqual(page.games[0], {
    id: 777, mode: 3, char: 35, skin: 1035002, rank: 2, win: false, tk: 9, k: 4, a: 3, d: 2, dmg: 15432, rpGain: -12, rpAfter: 5111, at: Date.parse('2026-12-28T12:30:00Z'), sec: 1200,
    items: [{ id: 101, grade: 5 }, { id: 202, grade: 4 }], seasonId: 43, level: 88, team: 3,
  });
  assert.strictEqual(page.games[1].win, true); assert.strictEqual(page.games[1].rpGain, 0); assert.deepStrictEqual(page.games[1].items, []);
  assert.strictEqual(page.next, 776);
  assert.deepStrictEqual(await t.c.games('U', page.next), { games: [], next: null }, '더 없으면 빈 쪽');

  // 참가자
  t = client({ '/v1/games/777': res({ code: 200, userGames: [{ nickname: 'x', teamNumber: 3, big: 1 }, { nickname: '친구', teamNumber: 3 }] }) });
  assert.deepStrictEqual(await t.c.roster(777), [{ nickname: 'x', team: 3 }, { nickname: '친구', team: 3 }]);

  assert.deepStrictEqual(await client({ '/v1/games/778': res({ code: 404 }) }).c.roster(778), [], '참가자 정보가 없는 판은 닉네임 오류가 아니다');

  for (const k of ['not_found', 'denied', 'rate', 'unavailable', 'no_key', 'no_roster']) assert.ok(erErrorMessage(new ErError(k)).length > 5);
  assert.ok(erErrorMessage(new ErError('not_found')).includes('찾을 수 없'));
  assert.ok(!erErrorMessage(new ErError('not_found')).includes('태그'), '이터널 리턴 닉네임에는 #태그가 없다');
  console.log('이리API테스트 통과');
})().catch(err => { console.error(err); process.exit(1); });
