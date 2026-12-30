// 오버워치 전적 API 테스트: node tests/전적/오버API테스트.js
// 넥슨 홈페이지 검색과 OverFast(블리자드 공개 프로필) 응답을 같은 모양으로 바꾸는지, 오류를 어떻게 나누는지 확인한다. 응답은 실제 모양을 본뜬 가짜다.
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { createOwClient, parseBattleTag, OwError, owErrorMessage } = require(path.join(root, 'handlers', '전적', '오버API.js'));

const stats = o => Object.entries(o).map(([stat, amount]) => ({ stat, amount }));
const group = (gameMode, statsByType, over = {}) => ({ gameMode, statsByType: Object.entries(statsByType).map(([statType, s]) => (s ? { statType, stats: s } : { statType })), inputPool: 'MouseKeyboard', ...over });
const ranked = (name, statsByType, over) => group('RulesetGameMode', statsByType, { rulesetGroup: `Stats - OW2 Ranked - ${name}`, ...over });
const rank = (role, levelTier, rankSubTier, over = {}) => ({ role, levelTier, rankSubTier, heroicRank: 0, inputPool: 'MouseKeyboard', rulesetQueue: 'Ranked - OW2 - Season 26 RoleQueue', ...over });
const NEXON = {
  bnetAccountId: 77, battleTag: '아케이드#31618', visibility: 'PublicVisibility', lastUpdatedDate: '2026-12-30 12:04:21',
  alwaysPublicData: { avatarPortraitUrl: 'https://cdn.example/avatar.png', nameplateUrl: 'https://cdn.example/card.png', endorsementInfo: { endorsementLevel: 4 } },
  rankedProgression: [{ seasonData: [
    rank('지원', 'PlatinumTier', 2), rank('공격', 'GoldTier', 1), rank('돌격', 'UnknownTier', 0),
    rank('돌격', 'DiamondTier', 3, { inputPool: 'Controller' }), rank('역할 없음', 'UnknownTier', 0, { rulesetQueue: 'Ranked - OW2 - Season 26 OpenQueue' }),
  ] }],
  heroStatsByGameMode: [
    group('UnrankedStatGameMode', {
      // 같은 항목이 두 번 오면 앞의 것을 쓴다(뒤의 것은 다른 뜻의 값일 때가 있다)
      '모든 영웅': [...stats({ '치른 게임': '1,819', '승리한 게임': '925', '패배한 게임': '894', '플레이 시간': '108:06:18', 처치: '9,207', 죽음: '3,847', 지원: '4,172', '영웅에게 준 피해': '3,658,621', 치유: '1,655,573' }), { stat: '승리한 게임', amount: '3' }],
      트레이서: stats({ '치른 게임': '21', '승리한 게임': '15', '플레이 시간': '02:41:46', 처치: '282', 죽음: '131', '영웅에게 준 피해': '87,035' }),
      아나: stats({ '치른 게임': '40', '승리한 게임': '20', '플레이 시간': '06:00:00' }),
      리퍼: null, // 값이 없는 칸
      공격: stats({ '승리한 게임': '231', '플레이 시간': '56:17:46' }), // 역할 합계는 영웅이 아니다
    }, { rankedSeason: 0 }),
    ranked('Season 26 RoleQueue', { '모든 영웅': stats({ '치른 게임': '3', '승리한 게임': '1', '패배한 게임': '2', '플레이 시간': '39:11', 처치: '30', 죽음: '10', 지원: '20', '영웅에게 준 피해': '9,000', 치유: '500', 승률: '37.3%' }), 아나: stats({ '치른 게임': '1', '승리한 게임': '1', '플레이 시간': '08:35' }) }),
    ranked('Season 26 OpenQueue', { '모든 영웅': stats({ '치른 게임': '2', '승리한 게임': '1', '무승부 게임': '1', '플레이 시간': '20:49', 처치: '10', 죽음: '5', 지원: '0', '영웅에게 준 피해': '1,000' }), 아나: stats({ '치른 게임': '2', '승리한 게임': '1', '플레이 시간': '20:49' }) }),
    ranked('Season 9', { '모든 영웅': stats({ '치른 게임': '43', '승리한 게임': '22', '패배한 게임': '21', '플레이 시간': '06:54:06' }) }),
    ranked('Season 25 RoleQueue', { '모든 영웅': stats({ '치른 게임': '50', '승리한 게임': '30', '패배한 게임': '20', '플레이 시간': '09:00:00' }) }, { inputPool: 'Controller' }),
    group('RulesetGameMode', { '모든 영웅': stats({ '치른 게임': '9' }) }, { rulesetGroup: 'Stats - OW2 Ranked Mystery Heroes - Season 30' }),
    group('RulesetGameMode', { '모든 영웅': stats({ '치른 게임': '9' }) }, { rulesetGroup: 'Stats - CTF - Ranked Season 2' }),
    // 오버워치 1 시절 경쟁전: 시즌 탭에는 없고 전체에만 들어간다
    group('RankedStatGameMode', { '모든 영웅': stats({ '치른 게임': '100', '승리한 게임': '60', '플레이 시간': '10:00:00' }), 리퍼: stats({ '치른 게임': '100', '승리한 게임': '60', '플레이 시간': '10:00:00' }) }),
    group('RulesetGameMode', { '모든 영웅': stats({ '치른 게임': '10', '승리한 게임': '4', '플레이 시간': '01:00:00' }) }, { rulesetGroup: 'Stats - Ranked - Season 23 - JulAug 2020 OpenQueue' }),
    group('RulesetGameMode', { '모든 영웅': stats({ '치른 게임': '20', '승리한 게임': '9', '플레이 시간': '02:00:00' }) }, { rulesetGroup: 'Stats - Competitive Open Queue - Ranked Season 1' }),
    group('RulesetGameMode', { '모든 영웅': stats({ '치른 게임': '9' }) }, { rulesetGroup: 'Stats - Stadium - OW2 Ranked - Season 30' }),
  ],
};
const career = o => Object.entries(o).map(([category, s]) => ({ category, stats: Object.entries(s).map(([key, value]) => ({ key, value })) }));
const BLIZZARD = {
  summary: {
    username: 'Runner', avatar: 'https://cdn.example/of.png', namecard: 'https://cdn.example/of-card.png', endorsement: { level: 3 }, last_updated_at: 1798049350,
    competitive: { pc: { season: 23, tank: { division: 'platinum', tier: 4 }, damage: { division: 'ultimate', tier: 5 }, support: null, open: null }, console: null },
  },
  stats: { pc: {
    quickplay: {
      heroes_comparisons: { games_won: { values: [{ hero: 'ana', value: 799 }] } },
      career_stats: { 'all-heroes': career({ game: { time_played: 6998257, games_played: 13947, games_won: 7354, games_lost: 6592 }, combat: { eliminations: 177841, deaths: 69968, hero_damage_done: 74551264 }, assists: { assists: 40182, healing_done: 31697217 } }),
        ana: career({ game: { time_played: 762532, games_played: 1548, games_won: 364, games_lost: 749 }, combat: { eliminations: 13315, deaths: 6751 } }), hazard: null },
    },
    competitive: { heroes_comparisons: {}, career_stats: { 'all-heroes': career({ game: { time_played: 809, games_played: 1, games_lost: 1 } }) } },
  }, console: null },
};

// routes: 주소 조각 → 응답 본문 | { status, body } | Error
function setup(routes) {
  const calls = [];
  const client = createOwClient({
    limiter: { schedule: fn => fn() },
    fetchFn: async (url, opt) => {
      calls.push([decodeURIComponent(url), opt]);
      const key = Object.keys(routes).find(k => decodeURIComponent(url).includes(k));
      const r = routes[key];
      if (r instanceof Error) throw r;
      const { status, body } = typeof r?.status === 'number' ? r : { status: 200, body: r };
      return { ok: status < 400, status, json: async () => { if (body === undefined) throw new Error('JSON 아님'); return body; } };
    },
  });
  return { client, calls };
}
const found = (list = [{ bnetAccountId: 5, battleTag: '아케이드#999' }, { bnetAccountId: 77, battleTag: '아케이드#31618' }]) => ({ status: 'success', data: list });
const kind = async p => { try { await p; } catch (err) { assert.ok(err instanceof OwError, String(err?.stack)); return err.kind; } return null; };

(async () => {
  // 배틀태그: 이름 2~12자 + #숫자. 앞뒤와 # 둘레 공백은 봐준다
  assert.deepStrictEqual(parseBattleTag(' 아케이드 # 31618 '), { name: '아케이드', tag: '31618' });
  assert.deepStrictEqual(parseBattleTag('Runner#1234'), { name: 'Runner', tag: '1234' });
  for (const bad of ['Runner', 'Runner#', '#1234', 'a#1234', 'Runner#KR1', 'Runner#12', 'a b#1234', 'x'.repeat(13) + '#1234', 'a:b#1234', '', null, undefined]) assert.strictEqual(parseBattleTag(bad), null, String(bad));

  // ── 넥슨: 이름이 같은 사람이 여럿이어도 배틀태그가 똑같은 사람만 쓴다 ──
  let s = setup({ '/Profile/search': found(), '/Profile/77': { status: 'success', data: NEXON } });
  let p = await s.client.nexon({ name: '아케이드', tag: '31618' });
  assert.deepStrictEqual(s.calls.map(([u]) => u), ['https://overwatch-api.nexon.com/Profile/search?q=아케이드#31618', 'https://overwatch-api.nexon.com/Profile/77']);
  assert.ok(s.calls.every(([, o]) => /ArcadeBot/.test(o.headers['User-Agent']) && o.signal), '봇 이름과 시간 제한');
  assert.deepStrictEqual([p.source, p.name, p.tag, p.avatar, p.card, p.endorsement], ['nexon', '아케이드', '31618', 'https://cdn.example/avatar.png', 'https://cdn.example/card.png', 4]);
  assert.strictEqual(p.at, Date.parse('2026-12-30T12:04:21+09:00'), '갱신 시각은 한국 시간');
  assert.strictEqual(p.rankSeason, 26);
  assert.deepStrictEqual(p.ranks, { damage: { tier: 'gold', div: 1 }, support: { tier: 'platinum', div: 2 } }, '배치 전 역할과 컨트롤러 기록은 뺀다');
  assert.deepStrictEqual(p.quick.all, { games: 1819, wins: 925, draws: 0, sec: 108 * 3600 + 6 * 60 + 18, elims: 9207, deaths: 3847, assists: 4172, dmg: 3658621, heal: 1655573 });
  assert.deepStrictEqual(p.quick.heroes.map(h => h.hero), ['아나', '트레이서'], '오래 한 순서, 역할 합계와 빈 칸은 뺀다');
  assert.strictEqual(p.quick.heroes[1].heal, 0, '없는 항목은 0');
  // 이번 시즌: 가장 높은 시즌의 역할 고정과 자유를 더한다
  assert.strictEqual(p.comp.season, 26);
  assert.deepStrictEqual(p.comp.all, { games: 5, wins: 2, draws: 1, sec: 3600, elims: 40, deaths: 15, assists: 20, dmg: 10000, heal: 500 });
  assert.deepStrictEqual(p.comp.heroes.map(h => [h.hero, h.games, h.wins]), [['아나', 3, 2]]);
  assert.deepStrictEqual(p.seasons.map(x => [x.season, x.games]), [[26, 5], [9, 43]], '최신 시즌부터. 수수께끼 영웅·스타디움·컨트롤러는 뺀다');

  // 전체: 빠른 대전 + 모든 시즌의 경쟁전(1,819 + 5 + 43 + 100 + 10 + 20). 아케이드 경쟁전은 뺀다
  assert.deepStrictEqual([p.all.all.games, p.all.all.wins, p.all.quick.games, p.all.comp.games, p.all.season], [1997, 925 + 2 + 22 + 60 + 4 + 9, 1819, 178, null]);
  assert.deepStrictEqual(p.all.heroes.map(h => [h.hero, h.games]), [['리퍼', 100], ['아나', 43], ['트레이서', 21]], '같은 영웅은 더해서 오래 한 순서');

  // 대소문자가 달라도 찾고, 실제로 적힌 배틀태그를 돌려준다
  s = setup({ '/Profile/search': found([{ bnetAccountId: 77, battleTag: 'Runner#1234' }]), '/Profile/77': { status: 'success', data: { ...NEXON, battleTag: 'Runner#1234' } } });
  p = await s.client.nexon({ name: 'runner', tag: '1234' });
  assert.deepStrictEqual([p.name, p.tag], ['Runner', '1234']);
  assert.deepStrictEqual(await s.client.findNexon({ name: 'RUNNER', tag: '1234' }), { id: 77, name: 'Runner', tag: '1234' });

  // 검색에 없으면 null(상세를 부르지 않는다), 비공개로 바뀐 사람은 hidden
  s = setup({ '/Profile/search': found([]) });
  assert.strictEqual(await s.client.nexon({ name: '없음', tag: '1234' }), null); assert.strictEqual(s.calls.length, 1);
  s = setup({ '/Profile/search': found(), '/Profile/77': { status: 'success', data: { ...NEXON, visibility: 'PrivateVisibility', heroStatsByGameMode: null, rankedProgression: null } } });
  assert.strictEqual(await kind(s.client.nexon({ name: '아케이드', tag: '31618' })), 'hidden');
  // 경쟁전을 한 번도 안 한 사람
  s = setup({ '/Profile/search': found(), '/Profile/77': { status: 'success', data: { ...NEXON, rankedProgression: null, heroStatsByGameMode: [NEXON.heroStatsByGameMode[0]] } } });
  p = await s.client.nexon({ name: '아케이드', tag: '31618' });
  assert.deepStrictEqual([p.comp, p.seasons, p.ranks, p.rankSeason], [null, [], {}, null]);
  assert.deepStrictEqual([p.all.all.games, p.all.comp], [1819, null]);
  // 아무 기록도 없는 사람
  s = setup({ '/Profile/search': found(), '/Profile/77': { status: 'success', data: { ...NEXON, rankedProgression: null, heroStatsByGameMode: [] } } });
  assert.strictEqual((await s.client.nexon({ name: '아케이드', tag: '31618' })).all, null);

  // ── 블리자드(OverFast) ──
  s = setup({ '/players/Runner-1234': BLIZZARD });
  p = await s.client.blizzard({ name: 'Runner', tag: '1234' });
  assert.strictEqual(s.calls[0][0], 'https://overfast-api.tekrop.fr/players/Runner-1234');
  assert.deepStrictEqual([p.source, p.name, p.tag, p.endorsement, p.at, p.rankSeason], ['blizzard', 'Runner', '1234', 3, 1798049350000, 23]);
  assert.deepStrictEqual(p.ranks, { tank: { tier: 'platinum', div: 4 }, damage: { tier: 'champion', div: 5 } }, 'ultimate 는 챔피언');
  assert.deepStrictEqual(p.quick.all, { games: 13947, wins: 7354, draws: 1, sec: 6998257, elims: 177841, deaths: 69968, assists: 40182, dmg: 74551264, heal: 31697217 });
  assert.deepStrictEqual(p.quick.heroes.map(h => [h.hero, h.games, h.wins]), [['ana', 1548, 799]], '영웅별 승수는 비교표 값을 쓴다');
  assert.deepStrictEqual([p.comp.season, p.comp.all.games, p.comp.all.wins], [23, 1, 0]);
  assert.strictEqual(p.seasons, null, '지난 시즌 기록은 없다');
  assert.deepStrictEqual([p.all.all.games, p.all.comp.games, p.all.season], [13948, 1, 23], '경쟁전은 이번 시즌 것뿐이라 시즌을 적어 둔다');
  // 비공개(통계 없음)·없는 계정
  s = setup({ '/players/Runner-1234': { ...BLIZZARD, stats: null } });
  assert.strictEqual(await kind(s.client.blizzard({ name: 'Runner', tag: '1234' })), 'hidden');
  s = setup({ '/players/': { status: 404, body: { error: 'Player not found' } } });
  assert.strictEqual(await s.client.blizzard({ name: 'Runner', tag: '1234' }), null);
  assert.strictEqual(await s.client.findBlizzard({ name: 'Runner', tag: '1234' }), null);
  s = setup({ '/players/Runner-1234/summary': BLIZZARD.summary });
  assert.deepStrictEqual(await s.client.findBlizzard({ name: 'Runner', tag: '1234' }), { name: 'Runner', tag: '1234' });

  // ── 오류 ── 넥슨은 실패를 HTTP 200 본문의 status 로도 알린다
  for (const [r, want] of [[{ status: 429, body: {} }, 'rate'], [{ status: 503, body: {} }, 'unavailable'], [{ status: 403, body: {} }, 'unavailable'], [new Error('끊김'), 'unavailable'], [Object.assign(new Error('줄'), { queueFull: true }), 'rate'], [{ status: 200 }, 'unavailable']]) {
    assert.strictEqual(await kind(setup({ '/Profile/search': r }).client.nexon({ name: 'ab', tag: '1234' })), want);
    assert.strictEqual(await kind(setup({ '/players/': r }).client.blizzard({ name: 'ab', tag: '1234' })), want);
  }
  s = setup({ '/Profile/search': { status: 200, body: { status: 'error', message: 'x', data: null } } });
  assert.strictEqual(await kind(s.client.nexon({ name: 'ab', tag: '1234' })), 'unavailable');
  // 문서로 약속된 API 가 아니라서 응답 모양이 바뀔 수 있다: 서버 오류로 다루고 원인은 콘솔에 남긴다
  const log = console.error, logged = []; console.error = (...a) => { logged.push(a); };
  s = setup({ '/Profile/search': found(), '/Profile/77': { status: 'success', data: { ...NEXON, battleTag: undefined } }, '/players/': { stats: BLIZZARD.stats } });
  assert.strictEqual(await kind(s.client.nexon({ name: '아케이드', tag: '31618' })), 'unavailable');
  assert.strictEqual(await kind(s.client.blizzard({ name: 'Runner', tag: '1234' })), 'unavailable');
  console.error = log;
  assert.strictEqual(logged.length, 2);
  assert.ok(owErrorMessage(new OwError('hidden')).includes('소셜') && owErrorMessage(new OwError('hidden')).includes('공개'), '공개로 바꾸는 방법');
  assert.ok(owErrorMessage(new Error('x')).includes('잠시 후'));
  console.log('오버워치 API 테스트 통과');
})().catch(err => { console.error(err); process.exit(1); });
