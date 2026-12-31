// 오버.js — 오버워치 전적 조회 한 번의 흐름: 배틀태그 → 넥슨(한국 배틀넷 PC), 없으면 블리자드(스팀·해외) → 영웅 이름·그림(OverFast) → 그림.
// 롤·발로란트 서비스와 같은 결과 모양을 돌려준다. 경기별 기록은 두 곳 모두 없어서 시즌·누적 통계만 보여 준다.
// 한 사람의 기록은 5분 동안 한 벌만 두고 모든 탭이 나눠 쓴다.
const { OwError, owErrorMessage } = require('./오버API');
const { renderOw, seasonText } = require('./오버그림');
const { LADDERS } = require('../매치/티어');

const OW_TABS = [['all', '전체'], ['comp', '경쟁전'], ['quick', '빠른 대전'], ['season', '시즌']];
const HEROES_URL = 'https://overfast-api.tekrop.fr/heroes?locale=ko-kr';
const NEXON_SINCE = Date.parse('2026-08-12T03:00:00+09:00'); // 이때부터 넥슨 계정의 기록은 블리자드 쪽에 쌓이지 않는다
const TABLE_TTL_MS = 12 * 3600 * 1000;
const CACHE_MS = 5 * 60 * 1000;
const CACHE_PLAYERS = 100;
const CACHE_ENTRIES = 200; // 완성된 그림(200~450KB)을 둘 최대 개수
const HERO_ROWS = { all: 5, comp: 5, quick: 7 }, SEASON_ROWS = 8;
const AVATAR_SIZE = 128, CARD_SIZE = 640, HERO_SIZE = 256; // 영웅 초상화는 줄 바탕에도 크게 쓴다
const LAST_RESORT_MESSAGE = '전적을 불러오지 못했어요. 잠시 후 다시 해 주세요.';
const ROLE_NAMES = { tank: '돌격', damage: '공격', support: '지원', open: '자유' };
const TIER_NAMES = Object.fromEntries(LADDERS.overwatch.tiers.map(t => [t.key, t.name]));
const tierText = r => [TIER_NAMES[r.tier] ?? r.tier, r.div || ''].filter(Boolean).join(' ');
// 목록에 가장 여러 번 나온 것(같으면 먼저 나온 것)
const mostSeen = list => [...new Set(list)].sort((a, b) => list.filter(x => x === b).length - list.filter(x => x === a).length)[0];
const record = t => `${t.games}판 ${t.wins}승 ${t.games - t.wins - t.draws}패`;

function createOwService({ client, statics, fetchJson = async u => (await fetch(u)).json(), render = renderOw, now = Date.now }) {
  // ── 영웅 표: 한국어 이름과 영문 키 어느 쪽으로도 찾는다 ──
  // 한 번이라도 받았으면 그 표를 바로 쓰고 새 표는 뒤에서 받는다. 한 번도 못 받았으면 null(그림 없이 표시).
  let table = null, tableAt = 0, loading = null;
  function getHeroes() {
    if (!loading && (!table || now() - tableAt > TABLE_TTL_MS)) {
      loading = fetchJson(HEROES_URL).then(list => {
        table = new Map(list.flatMap(h => [[h.name, h], [h.key, h]]));
        tableAt = now();
      }).catch(err => {
        console.error(`오버워치 영웅 표를 불러오지 못했어요(${table ? '받아 둔 표를 계속 사용' : '영웅 그림 없이 표시'}):`, err?.message ?? err);
      }).finally(() => { loading = null; });
    }
    return table ? Promise.resolve(table) : loading.then(() => table);
  }

  // 넥슨에서 먼저 찾고 없으면 블리자드에서 찾는다 → { hit, nexonDown }.
  // 넥슨을 확인하지 못했으면 "없는 사람"이라고 말하지 않는다: 블리자드에도 없으면 넥슨 쪽 오류를 알린다.
  async function either(nexon, blizzard) {
    let failed = null;
    const hit = await nexon().catch(err => { if (err?.kind === 'hidden') throw err; failed = err; return null; });
    if (hit) return { hit, nexonDown: false };
    const other = await blizzard().catch(err => { throw failed ?? err; });
    if (!other) throw failed ?? new OwError('hidden');
    return { hit: other, nexonDown: !!failed };
  }

  const players = new Map(); // 소문자 배틀태그 → { at, found }
  function open(id) {
    const key = `${id.name}#${id.tag}`.toLowerCase();
    const cached = players.get(key);
    if (cached && now() - cached.at <= CACHE_MS) return cached.found;
    const mine = { at: now(), found: either(() => client.nexon(id), () => client.blizzard(id)) };
    const drop = () => { if (players.get(key) === mine) players.delete(key); };
    mine.found.then(({ nexonDown }) => { if (nexonDown) drop(); }, drop); // 넥슨이 돌아오면 바로 넥슨 기록을 보여 준다
    players.delete(key);
    players.set(key, mine);
    if (players.size > CACHE_PLAYERS) players.delete(players.keys().next().value);
    return mine.found;
  }

  async function run(id, tab) {
    const [{ hit: p, nexonDown }, heroes] = await Promise.all([open(id), getHeroes()]);
    const label = `${p.name}#${p.tag}`;
    const mode = tab === 'season' ? null : p[tab] && { ...p[tab], heroes: p[tab].heroes.slice(0, HERO_ROWS[tab]) };
    const seasons = p.seasons && p.seasons.slice(0, SEASON_ROWS);
    const ranks = Object.fromEntries(Object.entries(p.ranks).map(([role, r]) => [role, { ...r, text: tierText(r) }]));
    // 어느 쪽 기록인지는 화면에 적지 않고, 옛 기록일 수 있을 때만 알린다
    const note = nexonDown || (p.source === 'blizzard' && p.at && p.at < NEXON_SINCE) ? '최신 기록이 아닐 수 있어요' : '';

    const names = {}, icons = { avatar: null, card: null, heroes: {} };
    const jobs = [];
    const fileName = url => url.split('/').at(-1).replace(/\.\w+$/, '');
    if (p.avatar) jobs.push(statics.urlIcon('ow-avatar', fileName(p.avatar), p.avatar, { size: AVATAR_SIZE }).then(f => { icons.avatar = f; }));
    if (p.card) jobs.push(statics.urlIcon('ow-card', fileName(p.card), p.card, { size: CARD_SIZE }).then(f => { icons.card = f; }));
    const used = tab === 'season' ? (seasons ?? []).flatMap(s => s.heroes) : (mode?.heroes ?? []).map(h => h.hero);
    const favorite = tab === 'season' ? mostSeen(used) : used[0]; // 플레이어 카드가 없을 때 머리 판에 크게 넣는 영웅
    for (const hero of new Set(used)) {
      const h = heroes?.get(hero);
      names[hero] = h?.name ?? hero; // 표에 아직 없는 새 영웅은 받은 이름 그대로
      if (h?.portrait) jobs.push(statics.urlIcon('ow-hero', h.key, h.portrait, { size: HERO_SIZE }).then(f => { icons.heroes[hero] = f; }));
    }
    await Promise.all(jobs);

    const view = { tab, player: { name: p.name, tag: p.tag, endorsement: p.endorsement }, at: p.at, note, ranks, rankSeason: p.rankSeason, mode, seasons, favorite, names, icons, now: now() };
    const png = await render(view);
    const rankLine = Object.entries(ranks).map(([role, r]) => `${ROLE_NAMES[role]} ${r.text}`).join(' · ');
    const lines = tab === 'season'
      ? (seasons ?? []).map(s => `${seasonText(s.season)} ${record(s)}`)
      : mode ? [record(mode.all), ...mode.heroes.map(h => `${names[h.hero]} ${record(h)}`)] : [];
    const text = [`**${label}** (${OW_TABS.find(([k]) => k === tab)[1]})`, note, `티어: ${rankLine || '기록 없음'}`, ...(lines.length ? lines : ['기록이 없어요'])].filter(Boolean).join('\n');
    return { value: { ok: true, png: png ?? null, view, text, label, id: label, tab }, partial: nexonDown || !heroes };
  }

  // lookup({ name, tag }, tab) — 같은 조회가 동시에 들어오면 한 번만 만든다. 덜 받은 결과와 실패는 두지 않는다.
  const inflight = new Map();
  const results = new Map(); // '소문자 배틀태그|탭' → { at, value }
  setInterval(() => {
    for (const [k, p] of players) if (now() - p.at > CACHE_MS) players.delete(k);
    for (const [k, e] of results) if (now() - e.at >= CACHE_MS) results.delete(k);
  }, 60 * 1000).unref?.();
  function lookup({ name, tag }, tab) {
    if (!OW_TABS.some(([k]) => k === tab)) tab = OW_TABS[0][0];
    const id = `${name}#${tag}`.toLowerCase() + `|${tab}`;
    const done = results.get(id);
    if (done && now() - done.at < CACHE_MS) return Promise.resolve(done.value);
    if (!inflight.has(id)) {
      inflight.set(id, run({ name, tag }, tab).then(({ value, partial }) => {
        results.delete(id);
        if (!partial) results.set(id, { at: now(), value });
        while (results.size > CACHE_ENTRIES) results.delete(results.keys().next().value);
        return value;
      }).catch(err => {
        if (err instanceof OwError) return { ok: false, kind: err.kind, message: owErrorMessage(err) };
        console.error('오버워치 전적 조회 실패:', err);
        return { ok: false, message: LAST_RESORT_MESSAGE };
      }).finally(() => inflight.delete(id)));
    }
    return inflight.get(id);
  }

  // 계정 연결할 때 볼 수 있는 계정인지 확인하고, 실제로 적힌 배틀태그를 돌려준다(없거나 비공개면 OwError).
  async function verify(name, tag) {
    const { hit } = await either(() => client.findNexon({ name, tag }), () => client.findBlizzard({ name, tag }));
    return { name: hit.name, tag: hit.tag };
  }

  // 전적 비교 카드의 영웅 그림. big: 머리 판에 크게 까는 것
  async function art(hero, big) {
    const h = (await getHeroes())?.get(hero);
    return h?.portrait ? statics.urlIcon(big ? 'ow-hero-big' : 'ow-hero', h.key, h.portrait, { size: big ? 640 : HERO_SIZE }) : null;
  }

  return { lookup, verify, warm: getHeroes, art };
}

module.exports = { createOwService, OW_TABS };
