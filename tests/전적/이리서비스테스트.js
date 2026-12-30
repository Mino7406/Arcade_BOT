// 이터널 리턴 전적 조회 흐름 테스트: node tests/전적/이리서비스테스트.js
// API·아이콘·그림을 가짜로 끼워, 탭을 바꿔도 다시 부르지 않는지와 일부가 실패할 때를 확인한다.
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { createErService, ER_TABS } = require(path.join(root, 'handlers', '전적', '이리.js'));
const { ErError } = require(path.join(root, 'handlers', '전적', '이리API.js'));

const NOW = Date.parse('2026-12-29T15:00:00+09:00');
const H = 3600_000;
const game = (id, over = {}) => ({ id, mode: 3, char: 1, rank: 2, win: false, tk: 5, k: 2, a: 2, d: 1, dmg: 9000, rpGain: 5, rpAfter: 4000 + id, at: NOW - (1000 - id) * H, sec: 1200, items: [{ id: 101101, grade: 5 }], seasonId: 43, level: 77, team: 1, ...over });
const TABLES = {
  characters: { characters: [{ id: 1, name: '재키', communityImageUrl: '//cdn.dak.gg/assets/er/game-assets/13.4.0/CharCommunity_Jackie_S000.png',
    skins: [{ id: 1001000, imageUrl: '//cdn.dak.gg/a/Jackie_S000.png' }, { id: 1001001, imageUrl: '//cdn.dak.gg/a/Jackie_S001.png' }] }] },
  seasons: { seasons: [{ id: 43, key: 'SEASON_22', name: '시즌 13', isCurrent: true }] },
};

// pages: 쪽 배열([최신…]), fail: 실패시킬 호출 이름 → ErError 종류
function setup({ pages = [[1000, 999, 998].map(id => game(id))], fail = {}, tables = TABLES, rosters = {} } = {}) {
  const calls = [], icons = [], views = [];
  let t = NOW;
  const hit = (name, value) => { calls.push(name); const k = fail[name]; if (k) throw new ErError(k); return value; };
  const client = {
    user: async nick => hit('user', { uid: 'U', name: nick.toUpperCase() }),
    season: async () => hit('season', { id: 43, name: 'Season22', startAt: NOW - 900 * H }),
    rank: async () => hit('rank', { rp: 4321, rank: 5555 }),
    games: async (_uid, next) => { const i = next ?? 0; hit(`games${i}`); return { games: pages[i] ?? [], next: i + 1 < pages.length ? i + 1 : null }; },
    roster: async id => { hit(`roster${id}`); return rosters[id] ?? []; },
  };
  const service = createErService({
    client, now: () => t,
    statics: { urlIcon: async (kind, key, url, opt) => { icons.push([kind, String(key), url, opt]); return `/icons/${kind}/${key}.png`; } },
    fetchJson: async url => { if (!tables) throw new Error('dak.gg 접속 실패'); return url.includes('/characters') ? tables.characters : tables.seasons; },
    render: v => { views.push(v); return Buffer.from('png'); },
  });
  return { service, calls, icons, views, fail, tick: ms => { t += ms; } };
}

(async () => {
  assert.deepStrictEqual(ER_TABS.map(([k]) => k), ['all', 'rank', 'normal', 'cobalt', 'season', 'chars', 'duo', 'time']);

  // 최근: 닉네임은 게임에 적힌 대로, 실험체 이름·아이콘·장비·티어 그림
  let s = setup();
  let r = await s.service.lookup({ name: 'mino' }, 'all');
  assert.deepStrictEqual([r.ok, r.id, r.label, r.tab], [true, 'MINO', 'MINO', 'all']);
  assert.ok(Buffer.isBuffer(r.png));
  const v = s.views[0];
  assert.strictEqual(v.player.name, 'MINO'); assert.strictEqual(v.player.level, 77);
  assert.strictEqual(v.tier.text, '플래티넘 2 · 21 RP'); assert.deepStrictEqual(v.rank, { rp: 4321, rank: 5555 });
  assert.strictEqual(v.names[1], '재키'); assert.strictEqual(v.season, '시즌 13');
  assert.strictEqual(v.summary.games, 3);
  assert.strictEqual(v.icons.chars[1], '/icons/er-char/1.png'); assert.strictEqual(v.icons.items[101101], '/icons/er-item/101101.png'); assert.strictEqual(v.icons.tier, '/icons/er-tier/5.png');
  assert.ok(s.icons.some(i => i[2] === 'https://cdn.dak.gg/assets/er/game-assets/13.4.0/CharCommunity_Jackie_S000.png'));
  assert.ok(s.icons.some(i => i[2] === 'https://cdn.dak.gg/assets/er/game-assets/13.4.0/ItemIcon_101101.png'));
  assert.ok(s.icons.some(i => i[2] === 'https://cdn.dak.gg/assets/er/images/rank/full/5.png'));
  assert.ok(r.text.includes('MINO') && r.text.includes('재키'), '그림을 못 올릴 때 쓸 글자');

  // 큰 그림은 가장 최근에 입은 스킨. 스킨 번호가 없거나 모르는 번호면 기본 스킨
  assert.deepStrictEqual([v.hero, v.icons.arts[1]], [1, '/icons/er-art/1.png']);
  s = setup({ pages: [[game(1000, { skin: 9999999 }), game(999, { skin: 1001001 }), game(998, { skin: 1001000 })]] });
  await s.service.lookup({ name: 'mino' }, 'all');
  assert.strictEqual(s.views[0].icons.arts[1], '/icons/er-art/1001001.png');
  assert.ok(s.icons.some(i => i[2] === 'https://cdn.dak.gg/a/Jackie_S001.png'));

  // 최근 5경기에 없는 많이 한 실험체도 입은 스킨을 받는다(왼쪽 목록의 얼굴과 경기 줄의 그림이 같은 스킨)
  const two = { ...TABLES, characters: { characters: [...TABLES.characters.characters, { id: 2, name: '아야', communityImageUrl: '//cdn.dak.gg/a/Aya.png', skins: [{ id: 1002000, imageUrl: '//cdn.dak.gg/a/Aya_S000.png' }, { id: 1002003, imageUrl: '//cdn.dak.gg/a/Aya_S003.png' }] }] } };
  s = setup({ tables: two, pages: [Array.from({ length: 9 }, (_, i) => game(1000 - i, i < 6 ? { skin: 1001001 } : { char: 2, skin: 1002003 }))] });
  await s.service.lookup({ name: 'mino' }, 'all');
  assert.deepStrictEqual([s.views[0].chars.map(c => c.char), s.views[0].icons.arts], [[1, 2], { 1: '/icons/er-art/1001001.png', 2: '/icons/er-art/1002003.png' }]);

  // 코발트는 등수가 없는 모드라 글자에도 등수를 적지 않는다
  s = setup({ pages: [[game(1000, { mode: 6, rank: 1, win: true })]] });
  r = await s.service.lookup({ name: 'a' }, 'all');
  assert.ok(r.text.includes('승 코발트 재키') && !r.text.includes('등 '), r.text);

  // 탭을 바꿔도 받은 것은 다시 부르지 않고, 5분이 지나면 새로 받는다
  s = setup();
  await s.service.lookup({ name: 'mino' }, 'all');
  await s.service.lookup({ name: 'MINO' }, 'season'); await s.service.lookup({ name: 'Mino' }, 'chars'); await s.service.lookup({ name: 'mino' }, 'all');
  assert.deepStrictEqual([...s.calls].sort(), ['games0', 'rank', 'season', 'user'], '한 번씩만');
  s.tick(5 * 60_000 + 1);
  await s.service.lookup({ name: 'mino' }, 'all');
  assert.strictEqual(s.calls.filter(c => c === 'games0').length, 2);

  // 같은 조회가 동시에 들어와도 한 번만
  s = setup();
  await Promise.all(['all', 'all', 'season', 'time'].map(tab => s.service.lookup({ name: 'a' }, tab)));
  assert.strictEqual(s.calls.length, 4, String(s.calls));

  // 모드 탭: 롤·발로란트처럼 그 모드의 최근 20판으로 통계를 내고 목록은 5판. 모자라면 다음 쪽을 더 받는다.
  const page = (from, n = 10, over) => Array.from({ length: n }, (_, i) => game(from - i, over?.(i)));
  const mixed = Array.from({ length: 9 }, (_, k) => page(1000 - k * 10, 10, i => ({ mode: i % 2 ? 3 : i % 4 ? 2 : 13 })));
  s = setup({ pages: mixed });
  await s.service.lookup({ name: 'a' }, 'all');
  assert.deepStrictEqual([s.views[0].summary.games, s.views[0].games.length, s.calls.filter(c => c.startsWith('games')).length], [20, 5, 2]);
  await s.service.lookup({ name: 'a' }, 'rank');
  assert.deepStrictEqual([s.views[1].summary.games, s.calls.filter(c => c.startsWith('games')).length], [20, 4]);
  assert.ok(s.views[1].games.every(g => g.mode === 3));
  await s.service.lookup({ name: 'a' }, 'normal');
  assert.ok(s.views[2].games.every(g => g.mode === 2)); assert.strictEqual(s.calls.filter(c => c.startsWith('games')).length, 9, '끝까지 찾아본다');
  await s.service.lookup({ name: 'a' }, 'cobalt');
  assert.deepStrictEqual([s.views[3].summary.games, s.views[3].searched, s.calls.filter(c => c.startsWith('games')).length], [0, 90, 9], '없는 모드는 0판, 찾아본 판수');
  assert.deepStrictEqual(s.views.map(x => x.tab), ['all', 'rank', 'normal', 'cobalt']);

  // 시즌: 시즌 시작보다 오래된 판이 나오면 그만 받는다. 여러 쪽을 합친다.
  s = setup({ pages: [page(1000), page(990), [...page(980, 5), ...page(90, 5).map(g => ({ ...g, seasonId: 42 }))], page(50)] });
  r = await s.service.lookup({ name: 'a' }, 'season');
  assert.deepStrictEqual(s.calls.filter(c => c.startsWith('games')), ['games0', 'games1', 'games2']);
  assert.strictEqual(s.views[0].summary.games, 25); assert.strictEqual(s.views[0].series.length, 25); assert.strictEqual(s.views[0].chars.length, 1);
  // 아무리 많아도 12쪽까지
  s = setup({ pages: Array.from({ length: 20 }, (_, i) => page(1000 - i * 10)) });
  await s.service.lookup({ name: 'a' }, 'chars');
  assert.strictEqual(s.calls.filter(c => c.startsWith('games')).length, 12);

  // 중간 쪽이 실패하면 받은 만큼으로 보여 주고, 그 결과는 오래 두지 않는다
  s = setup({ pages: [page(1000), page(990)], fail: { games1: 'unavailable' } });
  r = await s.service.lookup({ name: 'a' }, 'season');
  assert.strictEqual(r.ok, true); assert.strictEqual(s.views[0].summary.games, 10);
  delete s.fail.games1;
  await s.service.lookup({ name: 'a' }, 'season');
  assert.strictEqual(s.views[1].summary.games, 20);

  // 랭크·시즌 확인만 실패하면 최근 전적은 그대로 나온다. 시즌 탭은 안내로 끝난다.
  s = setup({ fail: { rank: 'unavailable' } });
  assert.strictEqual((await s.service.lookup({ name: 'a' }, 'all')).ok, true);
  assert.strictEqual(s.views[0].tier.text, '랭크 확인 실패');
  s = setup({ fail: { season: 'unavailable' } });
  assert.strictEqual((await s.service.lookup({ name: 'a' }, 'all')).ok, true);
  r = await s.service.lookup({ name: 'a' }, 'season');
  assert.strictEqual(r.ok, false); assert.ok(r.message.includes('응답하지 않아요'));

  // 0판·랭크 기록 없음: 오류가 아니라 빈 화면
  for (const [tab] of ER_TABS) {
    s = setup({ pages: [[]] });
    r = await s.service.lookup({ name: 'a' }, tab);
    assert.strictEqual(r.ok, true, tab); assert.strictEqual(s.views.length, 1, tab);
  }

  // 듀오: 최근 8판의 참가자. 일부가 실패하면 확인한 판만, 전부 실패하면 안내.
  const ids = [1000, 999, 998, 997, 996, 995, 994, 993, 992, 991];
  const team = Object.fromEntries(ids.map(id => [id, [{ nickname: 'A', team: 1 }, { nickname: '친구', team: 1 }]]));
  s = setup({ pages: [ids.map(id => game(id))], rosters: team, fail: { roster999: 'unavailable' } });
  r = await s.service.lookup({ name: 'a' }, 'duo');
  assert.strictEqual(s.calls.filter(c => c.startsWith('roster')).length, 8);
  assert.deepStrictEqual([s.views[0].checked, s.views[0].duos[0].nickname, s.views[0].duos[0].games], [7, '친구', 7]);
  s = setup({ fail: { roster1000: 'rate', roster999: 'rate', roster998: 'rate' } });
  r = await s.service.lookup({ name: 'a' }, 'duo');
  assert.strictEqual(r.ok, false); assert.ok(r.message.includes('몰려'));

  s = setup({ pages: [[game(1000), game(999)]] }); // 참가자 정보가 아직 없거나 지워진 판
  r = await s.service.lookup({ name: 'a' }, 'duo');
  assert.ok(r.ok === false && r.message.includes('참가자') && !r.message.includes('닉네임'), r.message);
  s = setup({ pages: [[game(1000), game(999)]], rosters: { 999: team[999] } });
  await s.service.lookup({ name: 'a' }, 'duo');
  assert.strictEqual(s.views[0].checked, 1);

  // 플레이타임: 14일 전 판까지만 받는다. 거기까지 다 못 받았으면 지난주 비교는 숨긴다.
  s = setup({ pages: [page(1000), page(700), page(600), page(500)] }); // 지금 · 12일 전 · 16일 전 · 20일 전
  await s.service.lookup({ name: 'a' }, 'time');
  assert.deepStrictEqual(s.calls.filter(c => c.startsWith('games')), ['games0', 'games1', 'games2']);
  assert.ok(Number.isFinite(s.views[0].play.prevTotal));
  s = setup({ pages: Array.from({ length: 20 }, (_, i) => page(1000 - i * 10)) });
  await s.service.lookup({ name: 'a' }, 'time');
  assert.strictEqual(s.views[0].play.prevTotal, null);

  // 오류 안내와 이름표 실패
  s = setup({ fail: { user: 'not_found' } });
  r = await s.service.lookup({ name: 'ghost' }, 'all');
  assert.deepStrictEqual([r.ok, r.message.includes('찾을 수 없'), r.kind], [false, true, 'not_found']);
  delete s.fail.user;
  assert.strictEqual((await s.service.lookup({ name: 'ghost' }, 'all')).ok, true, '실패는 기억하지 않는다');
  s = setup({ tables: null });
  const { error } = console;
  console.error = () => {}; // 일부러 낸 실패의 기록은 감춘다
  r = await s.service.lookup({ name: 'a' }, 'all');
  console.error = error;
  assert.strictEqual(r.ok, true); assert.ok(r.text.includes('실험체 1'));
  // 이름표를 못 받은 그림은 두지 않는다(복구되면 바로 제대로 나온다). 한 번 받은 이름표는 새로 못 받아도 계속 쓴다.
  const dak = { ...TABLES };
  s = setup({ tables: dak });
  const real = dak.characters;
  console.error = () => {};
  delete dak.characters;
  await s.service.lookup({ name: 'a' }, 'all');
  dak.characters = real; s.tick(60_000);
  r = await s.service.lookup({ name: 'a' }, 'all');
  assert.ok(r.text.includes('재키'), '복구 뒤에는 이름이 나온다');
  delete dak.characters; s.tick(13 * H);
  r = await s.service.lookup({ name: 'a' }, 'all');
  console.error = error;
  assert.ok(r.text.includes('재키'), '옛 이름표라도 쓴다');
  assert.strictEqual((await setup().service.lookup({ name: 'a' }, '없는탭')).tab, 'all');

  // 계정 연결용 확인: 게임에 적힌 닉네임을 돌려주고, 없으면 오류
  assert.deepStrictEqual(await setup().service.verify('mino'), { name: 'MINO' });
  await assert.rejects(setup({ fail: { user: 'not_found' } }).service.verify('x'), e => e.kind === 'not_found');
  console.log('이리서비스테스트 통과');
})().catch(err => { console.error(err); process.exit(1); });
