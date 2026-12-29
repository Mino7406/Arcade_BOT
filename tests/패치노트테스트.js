// 패치노트 감시 테스트: node tests/패치노트테스트.js
// 네트워크·디스코드 없이 파서와 "새 글만 공지" 규칙을 확인한다. 기록 파일은 임시 폴더에만 쓴다.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  createWatcher, buildPatchNotePayload, parseRiotPatches, parseOverwatchPatches, parsePubgPatches,
  parseRiotMaintenances, POLL_MS, MAX_BACKOFF, describeFetchError, GAMES, cardFor,
} = require('../handlers/관리/패치노트');
const { patchSourceLines } = require('../handlers/관리/홈');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'patchnote-'));
let n = 0;
const newStore = () => path.join(tmp, `s${n++}.json`);
const E = (key, at = 0) => ({ key, title: `글 ${key}`, url: `https://x/${key}`, at });

// ── 파서 ──
test('라이엇: "패치 노트" 제목 글만, 주소·시각 추출, 중복 제거', () => {
  const data = { a: { items: [
    { title: '리그 오브 레전드 26.22 패치 노트', action: { payload: { url: '/ko-kr/news/game-updates/p-26-22' } }, analytics: { publishDate: '2026-11-03T19:00:00.000Z' } },
    { title: '리그 오브 레전드 26.22 패치 노트', action: { payload: { url: '/ko-kr/news/game-updates/p-26-22' } } },
    { title: '신규 스킨 소개', action: { payload: { url: '/ko-kr/news/x' } } },
    { title: '26.21 패치 노트', action: { payload: { url: 'https://abs.example/p-26-21' } } },
  ] } };
  const html = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></html>`;
  const r = parseRiotPatches(html, 'https://base');
  assert.deepStrictEqual(r.map(e => e.key).sort(), ['https://abs.example/p-26-21', 'https://base/ko-kr/news/game-updates/p-26-22']);
  assert.strictEqual(r.find(e => e.url.endsWith('p-26-22')).at, Date.parse('2026-11-03T19:00:00.000Z'));
  assert.deepStrictEqual(parseRiotPatches('<html>no data</html>', 'https://base'), []);
  assert.deepStrictEqual(parseRiotPatches('<script id="__NEXT_DATA__">{broken</script>', 'https://base'), []);
});

test('오버워치(넥슨): Nuxt 데이터에서 패치노트 제목만, 대시 두 종류, 같은 날짜는 하나로, 글 주소', () => {
  // Nuxt 납작한 배열: 객체의 값은 배열 안 위치
  const arr = [
    { newsNo: 1, title: 2, slug: 3 }, 880, '오버워치 패치 노트 – 2026년 12월 9일', 'patch-2026-12-08',
    { newsNo: 5, title: 6 }, 858, '오버워치 패치 노트 - 2026년 11월 4일',
    { newsNo: 8, title: 9 }, 884, '2026: 6시즌 알려진 현상 안내',
    { newsNo: 11, title: 2 }, 881,
  ];
  const html = `<html><script type="application/json" id="__NUXT_DATA__">${JSON.stringify(arr)}</script></html>`;
  const r = parseOverwatchPatches(html, 'https://ow');
  assert.deepStrictEqual(r.map(e => e.key), ['ow-2026-12-09', 'ow-2026-11-04']);
  assert.strictEqual(r[0].url, 'https://ow/news/patchnotes/880');
  assert.strictEqual(r[0].title, '오버워치 패치 노트 – 2026년 12월 9일');
  assert.strictEqual(r[0].at, Date.UTC(2026, 11, 9) - 9 * 3600_000); // 한국 시간 자정
  assert.deepStrictEqual(parseOverwatchPatches('<html>no data</html>'), []);
  assert.deepStrictEqual(parseOverwatchPatches('<script id="__NUXT_DATA__">{broken</script>'), []);
});

const pubgJson = posts => JSON.stringify({ _embedded: { post: posts } });
const post = (id, title, category, start, labels = ['label_pc', 'label_console']) => ({ postId: id, title, category, displayStartTime: start, labels });

test('배그: 패치노트 분류만, 예약 글 제외, PC/콘솔 표시, 주소', () => {
  const now = Date.parse('2026-11-03T12:00:00+09:00');
  const r = parsePubgPatches(pubgJson([
    post(1, '패치 노트 - 업데이트 44.1', 'patch_notes', '2026-11-03 06:00:00'),
    post(2, '패치 노트 - 업데이트 44.2', 'patch_notes', '2026-11-17 06:00:00'),
    post(3, '상점 안내', 'notice', '2026-11-03 06:00:00'),
  ]), now);
  assert.deepStrictEqual(r.map(e => e.key), ['pubg-1']);
  assert.strictEqual(r[0].url, 'https://www.pubg.com/ko/news/1');
  assert.strictEqual(r[0].note, 'PC · 콘솔');
});

test('배그 점검: 공지 중 제목에 "점검"이 든 글만', () => {
  const r = parsePubgPatches(pubgJson([
    post(10, '[점검] 11월 정기점검 안내', 'notice', '2026-11-03 06:00:00'),
    post(11, '2026년 11월 상점 안내', 'notice', '2026-11-03 06:00:00'),
    post(12, '패치 노트 - 업데이트 44.1 점검', 'patch_notes', '2026-11-03 06:00:00'),
  ]), Date.now(), { category: 'notice', titleHas: '점검' });
  assert.deepStrictEqual(r.map(e => e.key), ['pubg-10']);
});

test('배그: 깨진 응답은 빈 목록', () => {
  assert.deepStrictEqual(parsePubgPatches('nope'), []);
  assert.deepStrictEqual(parsePubgPatches('{}'), []);
});

test('라이엇 점검: 한국어 제목 우선, 없으면 영어, 둘 다 없으면 기본 문구', () => {
  const json = JSON.stringify({ maintenances: [
    { id: 7, created_at: '2026-11-11T01:00:00.000Z', titles: [{ locale: 'en_US', content: 'Maintenance' }, { locale: 'ko_KR', content: '정기 점검' }] },
    { id: 8, titles: [{ locale: 'en_US', content: 'Only English' }] },
    { id: 9, titles: [] },
  ], incidents: [{ id: 99, titles: [{ locale: 'ko_KR', content: '장애' }] }] });
  const r = parseRiotMaintenances(json, 'https://status');
  assert.deepStrictEqual(r.map(e => [e.key, e.title]), [['maint-7', '정기 점검'], ['maint-8', 'Only English'], ['maint-9', '점검 안내']]);
  assert.deepStrictEqual(parseRiotMaintenances('{"maintenances":[],"incidents":[]}', 'u'), []);
  assert.deepStrictEqual(parseRiotMaintenances('garbage', 'u'), []);
});

// ── 감시 규칙 ──
const mkWatcher = (list, extra = {}) => {
  const sent = [];
  const game = { id: 'g', kind: 'patch', name: 'G', load: async () => list.slice(), ...extra.game };
  const storePath = extra.storePath ?? newStore();
  const w = createWatcher({ games: [game], send: extra.send ?? (async (_g, e) => { sent.push(e.key); }), storePath, now: extra.now, logFail: extra.logFail, logInfo: extra.logInfo });
  return { w, game, sent, storePath };
};

test('처음 확인: 이미 올라와 있는 글은 기억만 하고 공지하지 않는다', async () => {
  const list = [E('a', 1), E('b', 2)];
  const { w, game, sent } = mkWatcher(list);
  assert.strictEqual(await w.checkGame(game), 0);
  assert.deepStrictEqual(sent, []);
});

test('그 뒤 새 글이 올라오면 한 번만 공지(재확인·재시작에도 다시 안 보냄)', async () => {
  const list = [E('a', 1)];
  const { w, game, sent, storePath } = mkWatcher(list);
  await w.checkGame(game);
  list.unshift(E('b', 2));
  assert.strictEqual(await w.checkGame(game), 1);
  await w.checkGame(game);
  assert.deepStrictEqual(sent, ['b']);
  // 봇 재시작(기록 파일에서 복원)
  const again = createWatcher({ games: [game], send: async (_g, e) => sent.push(e.key), storePath });
  await again.checkGame({ ...game, load: async () => list.slice() });
  assert.deepStrictEqual(sent, ['b']);
});

test('제목이 바뀌거나 순서가 달라져도 키가 같으면 다시 공지하지 않는다', async () => {
  const list = [E('a', 1), E('b', 2)];
  const { w, game, sent } = mkWatcher(list);
  await w.checkGame(game);
  list.reverse();
  list[0] = { ...list[0], title: '제목이 수정됨' };
  await w.checkGame(game);
  assert.deepStrictEqual(sent, []);
});

test('전송 실패하면 기록하지 않아 다음 확인 때 다시 시도', async () => {
  const list = [E('a', 1)];
  let fail = true;
  const sent = [];
  const { w, game } = mkWatcher(list, { send: async (_g, e) => { if (fail) throw new Error('디스코드 오류'); sent.push(e.key); } });
  await w.checkGame(game);
  list.push(E('b', 2));
  await assert.rejects(() => w.checkGame(game), /디스코드 오류/);
  fail = false;
  assert.strictEqual(await w.checkGame(game), 1);
  assert.deepStrictEqual(sent, ['b']);
});

test('새 글이 여러 개면 오래된 것부터 순서대로', async () => {
  const list = [E('a', 1)];
  const { w, game, sent } = mkWatcher(list);
  await w.checkGame(game);
  list.push(E('c', 30), E('b', 20));
  await w.checkGame(game);
  assert.deepStrictEqual(sent, ['b', 'c']);
});

test('한꺼번에 새 글이 4개 이상이면 구조 변경으로 보고 공지 없이 기억만', async () => {
  const list = [E('a', 1)];
  const infos = [];
  const { w, game, sent } = mkWatcher(list, { logInfo: m => infos.push(m) });
  await w.checkGame(game);
  list.push(E('b', 2), E('c', 3), E('d', 4), E('e', 5));
  assert.strictEqual(await w.checkGame(game), 0);
  assert.deepStrictEqual(sent, []);
  assert.strictEqual(infos.length, 1);
  await w.checkGame(game);
  assert.deepStrictEqual(sent, []); // 다음 확인 때도 안 보냄
});

test('구조 변경으로 봐도 최근 2일 안의 글은 알리고, 최근 글마저 4개 이상이면 하나도 안 알린다', async () => {
  const t = Date.parse('2026-12-09T13:00:00+09:00');
  const DAY = 24 * 3600_000;
  const list = [E('old0', t - 90 * DAY)];
  const { w, game, sent } = mkWatcher(list, { now: () => t });
  await w.checkGame(game);
  // 출처를 바꿔 옛 글 여러 개와 최근 글 2개(5일 전·오늘)가 한꺼번에 새로 보임
  list.push(E('old1', t - 60 * DAY), E('old2', t - 50 * DAY), E('old3', t - 40 * DAY), E('d4', t - 5 * DAY), E('d9', t - 4 * 3600_000), { ...E('noat'), at: null });
  assert.strictEqual(await w.checkGame(game), 1);
  assert.deepStrictEqual(sent, ['d9']);
  await w.checkGame(game);
  assert.deepStrictEqual(sent, ['d9'], '다음 확인 때 다시 보내지 않음');

  const l2 = [E('x', t - 90 * DAY)];
  const m2 = mkWatcher(l2, { now: () => t });
  await m2.w.checkGame(m2.game);
  l2.push(...[1, 2, 3, 4].map(i => E(`r${i}`, t - i * 3600_000)));
  assert.strictEqual(await m2.w.checkGame(m2.game), 0);
  assert.deepStrictEqual(m2.sent, []);
});

test('목록이 비어 읽히면 실패(기억하지 않음) — 이후 정상 목록이 와도 도배하지 않는다', async () => {
  let list = [];
  const { w, game, sent } = mkWatcher(() => list);
  game.load = async () => list.slice();
  await assert.rejects(() => w.checkGame(game), /비어/);
  list = [E('a', 1), E('b', 2)];
  assert.strictEqual(await w.checkGame(game), 0); // 이제서야 처음 기억
  assert.deepStrictEqual(sent, []);
});

test('점검처럼 비어 있는 게 정상인 목록: 빈 채로 기억하고 이후 새 점검은 공지', async () => {
  const list = [];
  const { w, game, sent } = mkWatcher(list, { game: { allowEmpty: true } });
  assert.strictEqual(await w.checkGame(game), 0);
  list.push(E('maint-1', 5));
  assert.strictEqual(await w.checkGame(game), 1);
  await w.checkGame(game);
  assert.deepStrictEqual(sent, ['maint-1']);
});

test('기록 파일이 깨져 있어도 도배하지 않고 다시 기억만 한다', async () => {
  const storePath = newStore();
  fs.writeFileSync(storePath, '{깨진 json');
  const infos = [];
  const { w, game, sent } = mkWatcher([E('a', 1), E('b', 2)], { storePath, logInfo: m => infos.push(m) });
  assert.strictEqual(await w.checkGame(game), 0);
  assert.deepStrictEqual(sent, []);
  assert.strictEqual(infos.length, 1);
});

test('tick: 연속 실패하면 간격이 1→2→4배…최대 배수로 늘고, 성공하면 원래대로', async () => {
  let t = 1_000_000;
  let ok = false;
  let calls = 0;
  const game = { id: 'g', kind: 'patch', name: 'G', load: async () => { calls++; if (!ok) throw new Error('접속 실패'); return [E('a', 1)]; } };
  const w = createWatcher({ games: [game], send: async () => {}, storePath: newStore(), now: () => t });
  await w.tick(); // 실패 1회째 → 다음은 1배 뒤
  for (const mult of [1, 2, 4, MAX_BACKOFF, MAX_BACKOFF]) {
    const before = calls;
    t += mult * POLL_MS - 1;
    await w.tick();
    assert.strictEqual(calls, before, `${mult}배 간격 1ms 전에는 확인하지 않아야 한다`);
    t += 1;
    await w.tick();
    assert.strictEqual(calls, before + 1, `${mult}배 간격이 되면 확인해야 한다`);
  }
  ok = true;
  t += MAX_BACKOFF * POLL_MS;
  await w.tick(); // 성공 → 실패 횟수 초기화(다음은 1배 간격)
  const before = calls;
  t += POLL_MS - 1;
  await w.tick();
  assert.strictEqual(calls, before);
  t += 1;
  await w.tick();
  assert.strictEqual(calls, before + 1);
});

test('tick: 한 번 실패는 로그 없이 넘기고, 연달아 실패하면 남기고, 회복되면 알린다', async () => {
  let t = 1_000_000;
  let ok = false;
  const fails = [], infos = [];
  const game = { id: 'g', kind: 'maintenance', allowEmpty: true, name: 'G', load: async () => { if (!ok) throw new Error('fetch failed'); return []; } };
  const w = createWatcher({ games: [game], send: async () => {}, storePath: newStore(), now: () => t,
    logFail: (_g, _e, n) => fails.push(n), logInfo: m => infos.push(m) });
  await w.tick();
  assert.deepStrictEqual(fails, [], '1회 실패는 남기지 않음');
  t += POLL_MS; await w.tick();
  assert.deepStrictEqual(fails, [2], '2회 연속이면 남김(연속 횟수 함께)');
  ok = true;
  t += 2 * POLL_MS; await w.tick();
  assert.deepStrictEqual(infos, ['G 점검 공지 확인 다시 정상(연속 실패 2회 뒤)']);
  ok = false;
  t += POLL_MS; await w.tick();
  ok = true;
  t += POLL_MS; await w.tick();
  assert.deepStrictEqual(fails, [2], '한 번 실패 뒤 바로 회복하면 실패·회복 로그 둘 다 없음');
  assert.strictEqual(infos.length, 1);
});

test('fetch 실패 문구: cause 코드와 시간 초과를 보여준다', () => {
  const e = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo ENOTFOUND x'), { code: 'ENOTFOUND' }) });
  assert.strictEqual(describeFetchError(e, 'https://x'), 'fetch failed [ENOTFOUND] (https://x)');
  const to = Object.assign(new Error('aborted'), { name: 'TimeoutError' });
  assert.strictEqual(describeFetchError(to, 'https://x'), '응답 시간 초과(15초) (https://x)');
});

// ── 대상마다 다른 규칙(이터널 리턴 쿠폰·갤러리 제보) ──
test('pollMs: 대상마다 확인 간격이 다르고, 확인에 걸린 시간만큼 밀리지 않는다', async () => {
  let t = 1_000_000;
  const calls = { fast: 0, slow: 0 };
  const mk = (id, extra) => ({ id, kind: 'patch', name: id, load: async () => { calls[id]++; t += 5_000; return [E('a', 1)]; }, ...extra });
  const w = createWatcher({ games: [mk('fast', { pollMs: 60_000 }), mk('slow', {})], send: async () => {}, storePath: newStore(), now: () => t });
  await w.checkNow();
  assert.deepStrictEqual(calls, { fast: 1, slow: 1 });
  t = 1_000_000;
  for (let i = 1; i <= 9; i++) { t = 1_000_000 + i * 60_000; await w.tick(); }
  assert.deepStrictEqual(calls, { fast: 10, slow: 1 }, '1분 대상은 매번, 10분 대상은 아직');
  t = 1_000_000 + 10 * 60_000; await w.tick();
  assert.strictEqual(calls.slow, 2);
});

test('load 는 첫 기억인지(seeded)를 받고, maxFresh 로 한 번에 알릴 개수를 늘릴 수 있다', async () => {
  const flags = [], sent = [];
  const list = [E('a', 1)];
  const game = { id: 'c', kind: 'coupon', name: 'C', maxFresh: 10, load: async o => { flags.push(o.seeded); return list.slice(); } };
  const w = createWatcher({ games: [game], send: async (_g, e) => sent.push(e.key), storePath: newStore() });
  await w.checkGame(game);
  list.push(E('b', 2), E('c', 3), E('d', 4), E('e', 5), E('f', 6));
  await w.checkGame(game);
  assert.deepStrictEqual(flags, [false, true]);
  assert.deepStrictEqual(sent, ['b', 'c', 'd', 'e', 'f']);
});

test('warn: 받은 글은 알리면서 실패로 표시하고 로그도 남긴다. 확인 간격은 늘리지 않는다', async () => {
  let t = 1e12, entries = [E('a')], broken = false;
  const sent = [], logs = [];
  const game = { id: 'g', name: '게임', kind: 'coupon', pollMs: 120_000, load: async ({ warn }) => { if (broken) warn(new Error('글 하나를 못 읽음')); return entries; } };
  const w = createWatcher({ games: [game], send: async (g, e) => { sent.push(e.key); }, storePath: newStore(), now: () => t, logFail: (g, err, fails) => logs.push(`${err.message} ${fails}`), logInfo: m => logs.push(m) });
  await w.tick();
  broken = true; entries = [E('a'), E('b')];
  for (let i = 0; i < 6; i++) { t += 120_000; await w.tick(); }
  assert.deepStrictEqual(sent, ['b'], '읽은 글은 알린다');
  const st = w.status().games.find(g => g.id === 'g');
  assert.ok(st.ok === false && st.fails === 6 && st.error === '글 하나를 못 읽음', JSON.stringify(st));
  assert.ok(logs.length && logs[0].startsWith('글 하나를 못 읽음'));
  broken = false; t += 120_000; await w.tick();
  assert.strictEqual(w.status().games.find(g => g.id === 'g').ok, true);
});

test('maxAgeMs: 오래된 글이 목록에 다시 나타나도(다른 글이 삭제됨) 알리지 않고 기억만 한다', async () => {
  const DAY = 86400_000, now = 1e12;
  let entries = [E('a', now - DAY)];
  const sent = [];
  const game = { id: 'g', name: '게임', kind: 'patch', maxAgeMs: 7 * DAY, load: async () => entries };
  const w = createWatcher({ games: [game], send: async (g, e) => { sent.push(e.key); }, storePath: newStore(), now: () => now });
  await w.checkGame(game);
  entries = [E('old', now - 70 * DAY), E('a', now - DAY), E('new', now), { ...E('nodate'), at: null }];
  await w.checkGame(game);
  assert.deepStrictEqual(sent.sort(), ['new', 'nodate']);
  await w.checkGame(game);
  assert.strictEqual(sent.length, 2);
});

test('이터널 리턴: 공식 소식은 오래된 글을 알리지 않고, 시즌 패치노트가 여러 편이어도 알린다', () => {
  for (const id of ['er', 'er-maint', 'er-coupon']) assert.strictEqual(GAMES.find(g => g.id === id).maxAgeMs, 7 * 86400_000, id);
  assert.strictEqual(GAMES.find(g => g.id === 'er').maxFresh, 6);
});

test('skipSeenOf: 공식이 먼저 알린 코드는 제보로 안 나가고, 제보로 나간 코드는 공식으로 한 번 더 나간다(재시작해도 그대로)', async () => {
  const official = [E('old', 1)], tips = [E('old', 1)], sent = [];
  const storePath = newStore();
  const games = [
    { id: 'er-coupon', kind: 'coupon', name: 'ER', load: async () => official.slice() },
    { id: 'er-tip', kind: 'tip', name: 'ER', skipSeenOf: 'er-coupon', load: async () => tips.slice() },
  ];
  const mk = () => createWatcher({ games, send: async (g, e) => sent.push(`${g.id}:${e.key}`), storePath });
  let w = mk();
  await w.checkNow();
  official.push(E('A', 2)); tips.push(E('A', 2), E('B', 3));
  await w.checkNow();
  assert.deepStrictEqual(sent, ['er-coupon:A', 'er-tip:B']);
  official.push(E('B', 4));
  await w.checkNow();
  assert.deepStrictEqual(sent, ['er-coupon:A', 'er-tip:B', 'er-coupon:B']);
  w = mk();
  await w.checkNow();
  assert.strictEqual(sent.length, 3);
});

test('이터널 리턴: 갤러리가 막혀도 관리 화면의 "이터널 리턴"은 정상, 갤러리만 따로 실패로 보인다', async () => {
  const er = GAMES.filter(g => g.id.startsWith('er'));
  assert.deepStrictEqual(er.map(g => g.id), ['er', 'er-maint', 'er-coupon', 'er-tip']);
  const games = er.map(g => ({ ...g, load: async () => { if (g.id === 'er-tip') throw new Error('막힘'); return [E('a', 1)]; } }));
  const w = createWatcher({ games, send: async () => {}, storePath: newStore() });
  await w.checkNow();
  const lines = patchSourceLines(w.status()).split('\n');
  assert.strictEqual(lines.length, 2);
  assert.ok(lines[0].startsWith('✅ **이터널 리턴** —'), lines[0]);
  assert.ok(lines[1].startsWith('⚠️ **이터널 리턴 갤러리** —'), lines[1]);
});

test('알림 카드 고르기: 대상이 자기 카드를 가지면 그것을, 아니면 패치노트·점검 카드를 쓴다. 이터널 리턴 썸네일은 윤수봇과 같은 이모지', () => {
  const [er, , coupon] = GAMES.filter(g => g.id.startsWith('er'));
  const json = cardFor(er, { key: 'k', title: '13.4 패치노트', url: 'https://x/', at: null }).components[0].toJSON();
  assert.ok(JSON.stringify(json).includes('📢 **이터널 리턴** · 새 패치노트'));
  assert.ok(json.components.find(c => c.type === 9)?.accessory.media.url.includes('/emojis/1569940070784569354.'), JSON.stringify(json));
  assert.ok(JSON.stringify(cardFor(coupon, { key: 'k', title: 't', url: 'https://x/', at: null, code: 'ABCD1' }).components[0].toJSON()).includes('새 쿠폰'));
});

// ── 카드 ──
test('카드: 컴포넌트 v2 컨테이너·썸네일 섹션·링크 버튼, 게임 색, 점검은 문구가 다름', () => {
  const game = { id: 'lol', kind: 'patch', name: '리그 오브 레전드', color: 0xc89b3c, emojiId: '1510933684750913626' };
  const p = buildPatchNotePayload(game, { key: 'k', title: '26.22 패치 노트', url: 'https://x/p', at: Date.parse('2026-11-12T03:00:00+09:00'), note: 'PC · 콘솔' });
  assert.ok(p.flags & (1 << 15), 'IsComponentsV2 플래그');
  assert.deepStrictEqual(p.allowedMentions, { parse: [] });
  const c = p.components[0].toJSON();
  assert.strictEqual(c.type, 17);
  assert.strictEqual(c.accent_color, 0xc89b3c);
  const section = c.components[0];
  assert.strictEqual(section.type, 9);
  assert.strictEqual(section.accessory.type, 11);
  assert.strictEqual(section.accessory.media.url, 'https://cdn.discordapp.com/emojis/1510933684750913626.png?size=128');
  const texts = section.components.map(x => x.content);
  assert.ok(texts[0].includes('리그 오브 레전드') && texts[0].includes('새 패치노트'));
  assert.ok(texts[1].includes('26.22 패치 노트'));
  assert.ok(texts[2].includes('11월 12일 게시') && texts[2].includes('PC · 콘솔'));
  const btn = c.components[1].components[0];
  assert.strictEqual(btn.style, 5);
  assert.strictEqual(btn.url, 'https://x/p');
  assert.strictEqual(btn.label, '내용 보기');

  const m = buildPatchNotePayload({ ...game, kind: 'maintenance' }, { key: 'k', title: '정기 점검', url: 'https://x/s', at: null }).components[0].toJSON();
  assert.ok(m.components[0].components[0].content.includes('점검 공지'));
  assert.strictEqual(m.components[1].components[0].label, '내용 보기');
  assert.strictEqual(m.components[0].components.length, 2); // 날짜·표시가 없으면 줄이 없다
});

// ── 관리(/관리)용: 일시정지·상태·오늘 알림 수 ──
test('일시정지하면 tick 이 확인하지 않고, 재개하면 바로 다시 확인한다(상태는 재시작해도 유지)', async () => {
  let t = 1_000_000;
  let calls = 0;
  const game = { id: 'g', kind: 'patch', name: 'G', load: async () => { calls++; return [E('a', 1)]; } };
  const storePath = newStore();
  const w = createWatcher({ games: [game], send: async () => {}, storePath, now: () => t });
  w.setPaused(true);
  assert.strictEqual(w.isPaused(), true);
  t += 10 * POLL_MS;
  await w.tick();
  assert.strictEqual(calls, 0, '일시정지 중에는 확인하지 않아야 한다');
  assert.strictEqual(await w.checkNow(), false, '일시정지 중 지금 확인은 하지 않는다');
  // 재시작해도 일시정지가 유지된다
  const again = createWatcher({ games: [game], send: async () => {}, storePath, now: () => t });
  assert.strictEqual(again.isPaused(), true);
  again.setPaused(false);
  await again.tick();
  assert.strictEqual(calls, 1, '재개하면 바로 한 번 확인해야 한다');
});

test('상태: 마지막 확인 시각·성공/실패·오늘 알림 수, 날짜가 바뀌면 0부터', async () => {
  let t = Date.parse('2026-11-12T03:00:00Z');
  const list = [E('a', 1)];
  let fail = false;
  const game = { id: 'g', kind: 'patch', name: 'G', load: async () => { if (fail) throw new Error('접속 실패'); return list.slice(); } };
  const sent = [];
  const w = createWatcher({ games: [game], send: async (_g, e) => sent.push(e.key), storePath: newStore(), now: () => t });
  assert.strictEqual(w.status().games[0].lastAt, null, '확인 전에는 시각이 없다');
  await w.checkNow();
  let st = w.status();
  assert.strictEqual(st.games[0].ok, true);
  assert.strictEqual(st.games[0].lastAt, t);
  assert.strictEqual(st.today, 0);
  list.unshift(E('b', 2));
  await w.checkNow();
  assert.strictEqual(w.status().today, 1, '새 글 하나를 알리면 오늘 1개');
  fail = true;
  t += 1000;
  await w.checkNow();
  st = w.status();
  assert.strictEqual(st.games[0].ok, false);
  assert.ok(st.games[0].error.includes('접속 실패'));
  t += 24 * 3600_000; // 다음 날(KST)
  assert.strictEqual(w.status().today, 0, '날짜가 바뀌면 오늘 알림 수는 0부터');
});

(async () => {
  let failed = 0;
  for (const { name, fn } of tests) {
    try { await fn(); passed++; console.log(`  ✓ ${name}`); }
    catch (err) { failed++; console.log(`  ✗ ${name}\n      ${err.stack?.split('\n').slice(0, 4).join('\n      ')}`); }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passed}/${tests.length} 통과${failed ? `, ${failed} 실패` : ''}`);
  process.exit(failed ? 1 : 0);
})();
