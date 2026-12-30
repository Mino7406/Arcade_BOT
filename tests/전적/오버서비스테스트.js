// 오버워치 전적 조회 흐름 테스트: node tests/전적/오버서비스테스트.js
// 넥슨 → 블리자드 순서로 찾는지, 한쪽이 실패할 때 무엇을 보여 주는지, 탭을 바꿔도 다시 부르지 않는지 확인한다.
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { createOwService, OW_TABS } = require(path.join(root, 'handlers', '전적', '오버.js'));
const { OwError } = require(path.join(root, 'handlers', '전적', '오버API.js'));

const NOW = Date.parse('2026-12-30T15:00:00+09:00');
const total = (over = {}) => ({ games: 10, wins: 6, draws: 0, sec: 6000, elims: 200, deaths: 50, assists: 100, dmg: 80000, heal: 40000, ...over });
const hero = (name, sec) => ({ hero: name, ...total({ sec }) });
const profile = (over = {}) => ({
  source: 'nexon', name: 'Runner', tag: '1234', avatar: 'https://cdn.example/a/ABC123.png', card: 'https://cdn.example/a/CARD9.png', endorsement: 4, at: NOW - 3600_000, rankSeason: 26,
  ranks: { damage: { tier: 'gold', div: 1 } },
  all: { all: total({ games: 900 }), quick: total({ games: 800 }), comp: total({ games: 100 }), season: null, heroes: Array.from({ length: 9 }, (_, i) => hero(i ? `영웅${i}` : '아나', 9000 - i)) },
  quick: { all: total({ games: 800 }), heroes: Array.from({ length: 9 }, (_, i) => hero(i ? `영웅${i}` : '아나', 9000 - i)) },
  comp: { season: 26, all: total(), heroes: [hero('아나', 5000), hero('새영웅', 1000)] },
  seasons: Array.from({ length: 12 }, (_, i) => ({ season: 26 - i, ...total(), heroes: i % 3 ? ['ana', '새영웅'] : ['새영웅'] })), ...over,
});
const HEROES = [{ key: 'ana', name: '아나', portrait: 'https://cdn.example/ana.png', role: 'support' }];

// nexon·blizzard: 프로필 | null | 오류 종류
function setup({ nexon = profile(), blizzard = null, heroes = HEROES } = {}) {
  const calls = [], icons = [], views = [];
  let t = NOW;
  const state = { nexon, blizzard };
  const answer = who => async () => { calls.push(who); const r = state[who]; if (typeof r === 'string') throw new OwError(r); return r; };
  const service = createOwService({
    client: { nexon: answer('nexon'), blizzard: answer('blizzard'), findNexon: answer('nexon'), findBlizzard: answer('blizzard') }, now: () => t,
    statics: { urlIcon: async (kind, key, url, opt) => { icons.push([kind, String(key), url, opt]); return `/icons/${kind}/${key}.png`; } },
    fetchJson: async () => { if (!heroes) throw new Error('접속 실패'); return heroes; },
    render: v => { views.push(v); return Buffer.from('png'); },
  });
  return { service, calls, icons, views, state, tick: ms => { t += ms; } };
}
const ID = { name: 'runner', tag: '1234' };

(async () => {
  assert.deepStrictEqual(OW_TABS.map(([k]) => k), ['all', 'comp', 'quick', 'season'], '다른 게임처럼 전체가 처음');

  // 넥슨에 있으면 블리자드는 부르지 않는다
  let s = setup();
  let r = await s.service.lookup(ID, 'comp');
  assert.deepStrictEqual([r.ok, r.id, r.label, r.tab], [true, 'Runner#1234', 'Runner#1234', 'comp']);
  assert.ok(Buffer.isBuffer(r.png));
  assert.deepStrictEqual(s.calls, ['nexon']);
  let v = s.views[0];
  assert.deepStrictEqual([v.tab, v.player.name, v.player.tag, v.player.endorsement, v.at, v.note, v.rankSeason], ['comp', 'Runner', '1234', 4, NOW - 3600_000, '', 26]);
  assert.deepStrictEqual(v.ranks, { damage: { tier: 'gold', div: 1, text: '골드 1' } });
  assert.strictEqual(v.mode.season, 26); assert.strictEqual(v.mode.all.games, 10);
  assert.strictEqual(v.names['아나'], '아나'); assert.strictEqual(v.names['새영웅'], '새영웅', '표에 없는 새 영웅은 받은 이름 그대로');
  assert.strictEqual(v.icons.heroes['아나'], '/icons/ow-hero/ana.png'); assert.strictEqual(v.icons.heroes['새영웅'], undefined);
  assert.strictEqual(v.icons.avatar, '/icons/ow-avatar/ABC123.png', '같은 아바타를 쓰는 사람끼리 파일 하나');
  assert.strictEqual(v.icons.card, '/icons/ow-card/CARD9.png', '플레이어 카드');
  assert.strictEqual(v.favorite, '아나');
  assert.ok(s.icons.every(i => i[3]?.size), '큰 원본은 줄여 저장한다');
  for (const want of ['Runner#1234', '골드 1', '10판 6승 4패', '아나']) assert.ok(r.text.includes(want), `글자 화면: ${want}\n${r.text}`);

  assert.ok((await s.service.lookup(ID, 'season')).text.includes('2026 시즌 6 10판 6승 4패'));
  s = setup(); await s.service.lookup(ID, 'comp');

  // 탭을 바꿔도 받은 것은 다시 부르지 않고, 5분이 지나면 새로 받는다
  await s.service.lookup({ name: 'RUNNER', tag: '1234' }, 'quick'); await s.service.lookup(ID, 'season'); await s.service.lookup(ID, 'comp');
  assert.deepStrictEqual(s.calls, ['nexon']);
  assert.deepStrictEqual([s.views[1].tab, s.views[1].mode.all.games, s.views[1].mode.heroes.length], ['quick', 800, 7], '빠른 대전은 영웅 7명');
  assert.deepStrictEqual([s.views[2].tab, s.views[2].seasons.length, s.views[2].seasons[0].season], ['season', 8, 26], '최근 8시즌');
  assert.deepStrictEqual([s.views[2].favorite, s.views[2].icons.heroes.ana], ['새영웅', '/icons/ow-hero/ana.png'], '시즌마다 많이 한 영웅');
  assert.strictEqual(s.views.length, 3, '같은 화면은 다시 그리지 않는다');
  s.tick(5 * 60_000 + 1);
  await s.service.lookup(ID, 'comp');
  assert.strictEqual(s.calls.length, 2);
  // 전체: 영웅 5명과 모드별 합계
  s = setup(); r = await s.service.lookup(ID, 'all');
  assert.deepStrictEqual([r.tab, s.views[0].mode.all.games, s.views[0].mode.quick.games, s.views[0].mode.comp.games, s.views[0].mode.heroes.length], ['all', 900, 800, 100, 5]);
  assert.ok(r.text.includes('(전체)') && r.text.includes('골드 1'));
  // 동시에 눌러도 한 번만, 모르는 탭은 첫 탭
  s = setup();
  await Promise.all(['all', 'all', 'quick', 'nope'].map(t => s.service.lookup(ID, t)));
  assert.deepStrictEqual([s.calls.length, s.views.length], [1, 2]);

  // 넥슨에 없으면 블리자드(스팀·해외). 영문 키를 한국어 이름으로 바꾼다
  const steam = profile({ source: 'blizzard', seasons: null, comp: null, all: null, quick: { all: total(), heroes: [hero('ana', 5000), hero('new-hero', 100)] } });
  s = setup({ nexon: null, blizzard: steam });
  r = await s.service.lookup(ID, 'quick');
  assert.deepStrictEqual(s.calls, ['nexon', 'blizzard']);
  v = s.views[0];
  assert.deepStrictEqual([v.note, v.names.ana, v.names['new-hero'], v.icons.heroes.ana], ['', '아나', 'new-hero', '/icons/ow-hero/ana.png']);
  for (const [tab] of OW_TABS) assert.strictEqual((await s.service.lookup(ID, tab)).ok, true, `${tab}: 기록이 없어도 오류가 아니다`);
  assert.strictEqual(s.views.at(-1).seasons, null);

  // 넥슨 이관 전에서 멈춘 블리자드 기록이면 최신이 아닐 수 있다고 알린다(어느 쪽 기록인지는 적지 않는다)
  s = setup({ nexon: null, blizzard: { ...steam, at: Date.parse('2026-08-06T03:54:00+09:00') } });
  await s.service.lookup(ID, 'quick');
  assert.strictEqual(s.views[0].note, '최신 기록이 아닐 수 있어요');

  // 넥슨이 실패하면 블리자드 기록을 보여 주되 최신이 아닐 수 있다고 적고, 그 결과는 두지 않는다
  s = setup({ nexon: 'unavailable', blizzard: steam });
  r = await s.service.lookup(ID, 'quick');
  assert.strictEqual(r.ok, true); assert.strictEqual(s.views[0].note, '최신 기록이 아닐 수 있어요'); assert.ok(r.text.includes(s.views[0].note));
  s.state.nexon = profile();
  await s.service.lookup(ID, 'quick');
  assert.strictEqual(s.views[1].note, '', '넥슨이 돌아오면 바로 넥슨 기록');

  // 못 찾은 이유를 섞지 않는다: 둘 다 없으면 비공개·오타 안내, 하나라도 확인하지 못했으면 서버 안내
  for (const [nexon, blizzard, kind] of [[null, null, 'hidden'], ['hidden', steam, 'hidden'], [null, 'hidden', 'hidden'], ['unavailable', null, 'unavailable'], ['rate', null, 'rate'], [null, 'unavailable', 'unavailable'], ['unavailable', 'unavailable', 'unavailable']]) {
    s = setup({ nexon, blizzard });
    r = await s.service.lookup(ID, 'comp');
    assert.deepStrictEqual([r.ok, r.kind], [false, kind], `${nexon} / ${blizzard?.source ?? blizzard}`);
    assert.ok(r.message.includes(kind === 'hidden' ? '비공개' : '잠시 후'));
    await s.service.lookup(ID, 'comp');
    assert.ok(s.calls.filter(c => c === 'nexon').length === 2, '실패는 두지 않는다');
  }

  // 영웅 표를 못 받아도 전적은 나온다. 결과는 두지 않아 다음에 이름·그림이 채워진다
  s = setup({ heroes: null });
  const log = console.error; console.error = () => {};
  r = await s.service.lookup(ID, 'comp');
  console.error = log;
  assert.strictEqual(r.ok, true); assert.strictEqual(s.views[0].names['아나'], '아나'); assert.deepStrictEqual(s.views[0].icons.heroes, {});

  // 계정 연결 확인: 실제 배틀태그로 저장, 못 찾으면 오류
  s = setup({ nexon: { id: 1, name: 'Runner', tag: '1234' } });
  assert.deepStrictEqual(await s.service.verify('runner', '1234'), { name: 'Runner', tag: '1234' });
  s = setup({ nexon: null, blizzard: { name: 'Steam', tag: '9999' } });
  assert.deepStrictEqual(await s.service.verify('Steam', '9999'), { name: 'Steam', tag: '9999' });
  s = setup({ nexon: 'unavailable', blizzard: { name: 'Steam', tag: '9999' } });
  assert.deepStrictEqual(await s.service.verify('Steam', '9999'), { name: 'Steam', tag: '9999' });
  for (const [nexon, kind] of [[null, 'hidden'], ['unavailable', 'unavailable']]) await assert.rejects(setup({ nexon }).service.verify('a', '1'), err => err instanceof OwError && err.kind === kind);
  console.log('오버워치 서비스 테스트 통과');
})().catch(err => { console.error(err); process.exit(1); });
