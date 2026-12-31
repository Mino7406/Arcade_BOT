// 오버API.js — 오버워치 전적을 두 곳에서 받아 같은 모양으로 바꾼다. 호출은 전부 요청 대기열(limiter)을 거친다.
//   넥슨: 넥슨 오버워치 홈페이지의 플레이어 검색이 쓰는 주소. 2026-08-12 부터 한국 배틀넷 PC 계정의 기록은 여기에만 쌓인다.
//   블리자드: 공개 프로필을 읽어 주는 OverFast API. 스팀·해외 계정은 여기서 찾는다.
// 둘 다 문서로 약속된 API 가 아니라서 예고 없이 바뀔 수 있다. 키는 필요 없고, 프로필을 공개한 사람만 나온다.
// 넥슨 응답은 한 사람이 2~4MB 라 받자마자 전적에 쓰는 값만 남긴다.
//
// 돌려주는 모양: { source, name, tag, avatar, card(플레이어 카드 그림), endorsement, at, rankSeason, ranks: { tank|damage|support|open: { tier, div } },
//   all: { all, heroes, quick: 합계|null, comp: 합계|null, season: 경쟁전이 한 시즌 것뿐이면 그 시즌 } | null, quick: { all, heroes } | null, comp: { season, all, heroes } | null, seasons: [{ season, ...합계, heroes: [오래 한 영웅 이름 셋] }] | null(지난 시즌을 알 수 없음) }
// 합계 한 벌: { games, wins, draws, sec, elims, deaths, assists, dmg, heal } — 영웅은 여기에 hero(넥슨은 한국어 이름, 블리자드는 영문 키)가 붙는다.
const NEXON = 'https://overwatch-api.nexon.com';
const OVERFAST = 'https://overfast-api.tekrop.fr';
const HEADERS = { 'User-Agent': 'ArcadeBot/1.0 (Discord bot)', Accept: 'application/json' };
const TIMEOUT_MS = 15_000;
const POOL = 'MouseKeyboard'; // 넥슨 홈페이지와 같이 마우스·키보드 기록만 센다

class OwError extends Error {
  constructor(kind, status = 0) {
    super(`오버워치 전적 오류(${kind}, ${status})`);
    this.kind = kind; // 'hidden' | 'rate' | 'unavailable'
    this.status = status;
  }
}

const MESSAGES = {
  hidden: '프로필이 비공개이거나 배틀태그가 달라요.\n게임의 **옵션 → 소셜**에서 프로필을 **공개**로 바꿔 주세요.\n바꾼 뒤 반영까지 시간이 걸릴 수 있어요.\n배틀태그는 대소문자까지 똑같이 적어 주세요.',
  rate: '요청이 몰려 있어요. 잠시 후 다시 해 주세요.',
  unavailable: '오버워치 전적 서버가 응답하지 않아요.\n잠시 후 다시 해 주세요.',
};
const owErrorMessage = err => MESSAGES[err?.kind] ?? MESSAGES.unavailable;

// "이름#숫자" → { name, tag }. 틀리면 null.
function parseBattleTag(text) {
  const m = /^([^\s#:]{2,12})\s*#\s*(\d{3,8})$/.exec(String(text ?? '').trim());
  return m ? { name: m[1], tag: m[2] } : null;
}

// ── 합계 ──
const EMPTY = { games: 0, wins: 0, draws: 0, sec: 0, elims: 0, deaths: 0, assists: 0, dmg: 0, heal: 0 };
const add = (a, b) => Object.fromEntries(Object.keys(EMPTY).map(k => [k, a[k] + b[k]]));
const byTime = (a, b) => b.sec - a.sec;
// 같은 영웅끼리 더해 오래 한 순서로
function mergeHeroes(list) {
  const map = new Map();
  for (const { hero, ...t } of list) map.set(hero, add(map.get(hero) ?? EMPTY, t));
  return [...map].map(([hero, t]) => ({ hero, ...t })).filter(h => h.sec > 0).sort(byTime);
}
// 전체 = 빠른 대전 + 경쟁전
function together(quick, comp, season = null) {
  if (!quick && !comp) return null;
  return { all: add(quick?.all ?? EMPTY, comp?.all ?? EMPTY), heroes: mergeHeroes([...(quick?.heroes ?? []), ...(comp?.heroes ?? [])]), quick: quick?.all ?? null, comp: comp?.all ?? null, season };
}

// ── 넥슨 응답 ──
const NEXON_ROLES = { 돌격: 'tank', 공격: 'damage', 지원: 'support', '역할 없음': 'open' };
const NEXON_ALL = '모든 영웅';
const SEASON_GROUP = /^Stats - OW2 Ranked - Season (\d+)(?: |$)/; // 뒤에 RoleQueue · OpenQueue 가 붙기도 한다
// 모든 시즌의 경쟁전(오버워치 1 시절 포함). 아케이드 경쟁전·수수께끼 영웅·스타디움은 아니다
const isRanked = g => g.gameMode === 'RankedStatGameMode' || /^Stats - (?:(?:OW2 )?Ranked - Season \d|Competitive Open Queue )/.test(g.rulesetGroup ?? '');
const toNumber = s => Number(String(s ?? '').replace(/,/g, '')) || 0;
const toSeconds = s => String(s ?? '').split(':').reduce((sum, x) => sum * 60 + (Number(x) || 0), 0);

function nexonTotals(stats) {
  const v = {};
  for (const { stat, amount } of stats ?? []) v[stat] ??= amount; // 같은 이름이 또 나오면 다른 뜻의 값일 때가 있어 앞의 것만
  return {
    games: toNumber(v['치른 게임']), wins: toNumber(v['승리한 게임']), draws: toNumber(v['무승부 게임']), sec: toSeconds(v['플레이 시간']),
    elims: toNumber(v['처치']), deaths: toNumber(v['죽음']), assists: toNumber(v['지원']), dmg: toNumber(v['영웅에게 준 피해']), heal: toNumber(v['치유']),
  };
}
// 모드 묶음 여러 개 → { all, heroes }
function nexonMode(groups) {
  const types = groups.flatMap(g => g.statsByType ?? []);
  return {
    all: types.filter(t => t.statType === NEXON_ALL).map(t => nexonTotals(t.stats)).reduce(add, EMPTY),
    heroes: mergeHeroes(types.filter(t => t.statType !== NEXON_ALL && !(t.statType in NEXON_ROLES)).map(t => ({ hero: t.statType, ...nexonTotals(t.stats) }))),
  };
}

function fromNexon(d) {
  if (d.visibility !== 'PublicVisibility') throw new OwError('hidden');
  const [name, tag] = d.battleTag.split('#');
  const groups = (d.heroStatsByGameMode ?? []).filter(g => g.inputPool === POOL);
  const mode = list => (list.length ? nexonMode(list) : null);
  const quick = mode(groups.filter(g => g.gameMode === 'UnrankedStatGameMode'));
  const bySeason = new Map();
  for (const g of groups) {
    const season = Number(SEASON_GROUP.exec(g.rulesetGroup ?? '')?.[1]);
    if (season) bySeason.set(season, [...(bySeason.get(season) ?? []), g]);
  }
  const order = [...bySeason.keys()].sort((a, b) => b - a);
  const ranks = {};
  let rankSeason = null;
  for (const r of (d.rankedProgression ?? []).flatMap(p => p.seasonData ?? []).filter(x => x.inputPool === POOL)) {
    rankSeason = Math.max(rankSeason ?? 0, Number(/Season (\d+)/.exec(r.rulesetQueue)?.[1]) || 0) || null;
    const role = NEXON_ROLES[r.role];
    if (role && r.levelTier && r.levelTier !== 'UnknownTier') ranks[role] = { tier: tierKey(r.levelTier.replace(/Tier$/, '')), div: r.rankSubTier || 0 };
  }
  return {
    source: 'nexon', name, tag, avatar: d.alwaysPublicData?.avatarPortraitUrl ?? null, card: d.alwaysPublicData?.nameplateUrl ?? null, endorsement: d.alwaysPublicData?.endorsementInfo?.endorsementLevel ?? 0,
    at: Date.parse(`${String(d.lastUpdatedDate ?? '').replace(' ', 'T')}+09:00`) || null, rankSeason, ranks,
    all: together(quick, mode(groups.filter(isRanked))),
    quick,
    comp: order.length ? { season: order[0], ...nexonMode(bySeason.get(order[0])) } : null,
    seasons: order.map(season => { const m = nexonMode(bySeason.get(season)); return { season, ...m.all, heroes: m.heroes.slice(0, 3).map(h => h.hero) }; }),
  };
}

// ── 블리자드(OverFast) 응답 ──
const tierKey = s => { const k = String(s).toLowerCase(); return k === 'ultimate' ? 'champion' : k; };

function blizzardMode(mode) {
  if (!mode?.career_stats) return null;
  // 영웅별 승수는 career_stats 쪽이 실제보다 적게 나올 때가 있어 비교표(heroes_comparisons) 값을 먼저 쓴다
  const won = Object.fromEntries((mode.heroes_comparisons?.games_won?.values ?? []).map(x => [x.hero, x.value]));
  const totals = (categories, wins) => {
    const v = Object.fromEntries((categories ?? []).flatMap(c => c.stats ?? []).map(x => [x.key, x.value]));
    const n = key => Number(v[key]) || 0;
    const games = n('games_played'), w = wins ?? n('games_won');
    return {
      games, wins: w, draws: 'games_lost' in v ? Math.max(0, games - w - n('games_lost')) : 0, sec: n('time_played'),
      elims: n('eliminations'), deaths: n('deaths'), assists: n('assists'), dmg: n('hero_damage_done'), heal: n('healing_done'),
    };
  };
  const { 'all-heroes': all, ...heroes } = mode.career_stats;
  if (!all) return null;
  return { all: totals(all), heroes: mergeHeroes(Object.entries(heroes).filter(([, c]) => c).map(([hero, c]) => ({ hero, ...totals(c, won[hero]) }))) };
}

function fromBlizzard({ summary, stats }, { tag }) {
  const platform = stats?.pc ? 'pc' : stats?.console ? 'console' : null;
  if (!platform) throw new OwError('hidden'); // 비공개면 이름만 나오고 통계가 없다
  const ranked = summary.competitive?.[platform];
  const quick = blizzardMode(stats[platform].quickplay), comp = blizzardMode(stats[platform].competitive); // 경쟁전은 이번 시즌 것만 온다
  const ranks = {};
  for (const role of ['tank', 'damage', 'support', 'open']) if (ranked?.[role]) ranks[role] = { tier: tierKey(ranked[role].division), div: ranked[role].tier || 0 };
  return {
    source: 'blizzard', name: summary.username, tag, avatar: summary.avatar ?? null, card: summary.namecard ?? null, endorsement: summary.endorsement?.level ?? 0,
    at: summary.last_updated_at ? summary.last_updated_at * 1000 : null, rankSeason: ranked?.season ?? null, ranks,
    all: together(quick, comp, comp && (ranked?.season ?? null)), quick, comp: comp && { season: ranked?.season ?? null, ...comp }, seasons: null,
  };
}

// 응답 모양이 바뀌어 읽지 못하면 서버 오류로 다룬다(다른 쪽 기록이라도 보여 줄 수 있게).
function read(convert, ...args) {
  try {
    return convert(...args);
  } catch (err) {
    if (err instanceof OwError) throw err;
    console.error(`오버워치 전적 응답을 읽지 못함(${convert.name} — 응답 모양이 바뀌었을 수 있음):`, err);
    throw new OwError('unavailable');
  }
}

function createOwClient({ fetchFn = fetch, limiter }) {
  // 404 는 null(그런 사람 없음), 나머지 실패는 OwError
  async function get(url) {
    let res;
    try {
      res = await limiter.schedule(() => fetchFn(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) }));
    } catch (err) {
      throw new OwError(err?.queueFull ? 'rate' : 'unavailable');
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new OwError(res.status === 429 ? 'rate' : 'unavailable', res.status);
    const body = await res.json().catch(() => null);
    if (!body) throw new OwError('unavailable', res.status);
    return body;
  }
  // 넥슨은 실패를 HTTP 200 본문의 status 로도 알린다
  async function getNexon(path) {
    const body = await get(NEXON + path);
    if (body?.status !== 'success') throw new OwError('unavailable');
    return body.data;
  }
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const playerUrl = ({ name, tag }) => `${OVERFAST}/players/${encodeURIComponent(`${name}-${tag}`)}`;

  // 배틀태그가 똑같은 사람(대소문자는 봐준다) → { id, name, tag } | null
  async function findNexon({ name, tag }) {
    const battleTag = `${name}#${tag}`;
    const hit = ((await getNexon(`/Profile/search?q=${encodeURIComponent(battleTag)}`)) ?? []).find(x => same(String(x.battleTag), battleTag));
    if (!hit) return null;
    const [realName, realTag] = hit.battleTag.split('#');
    return { id: hit.bnetAccountId, name: realName, tag: realTag };
  }
  return {
    findNexon,
    async nexon(id) {
      const hit = await findNexon(id);
      return hit && read(fromNexon, await getNexon(`/Profile/${encodeURIComponent(hit.id)}`));
    },
    async findBlizzard({ name, tag }) {
      const summary = await get(`${playerUrl({ name, tag })}/summary`);
      return summary && { name: summary.username ?? name, tag };
    },
    async blizzard(id) {
      const body = await get(playerUrl(id));
      return body && read(fromBlizzard, body, id);
    },
  };
}

module.exports = { createOwClient, parseBattleTag, OwError, owErrorMessage, HEADERS };
