// 이리.js — 이터널 리턴 전적 조회 한 번의 흐름: 공식 API(닉네임 → 랭크·경기) → 탭별 집계 → 실험체 이름·그림(dak.gg) → 그림.
// 롤·발로란트 서비스와 같은 결과 모양을 돌려준다.
// 탭은 두 종류다. 전체·랭크·일반·코발트는 롤·발로란트처럼 그 모드의 최근 20판을 같은 화면으로 보여 주고, 시즌·실험체·듀오·플레이타임은 이터널 리턴만의 화면이다.
// 한 사람의 경기 목록은 5분 동안 한 벌만 두고 모든 탭이 나눠 쓴다. 더 필요한 탭만 다음 쪽(10판)을 이어 받는다.
const { ErError, erErrorMessage } = require('./이리API');
const { tierOf, summarizeEr, seasonOf, characterRows, modeRows, rpSeries, duoRows, playtime, playtimeSince, modeName, NORMAL, RANKED, COBALT } = require('./이리집계');
const { renderEr } = require('./이리그림');

const ER_TABS = [['all', '전체'], ['rank', '랭크'], ['normal', '일반'], ['cobalt', '코발트'], ['season', '시즌'], ['chars', '실험체'], ['duo', '듀오'], ['time', '플레이타임']];
const DAK_API = 'https://er.dakgg.io/api/v1/data';
const TIER_ICON = n => `https://cdn.dak.gg/assets/er/images/rank/full/${n}.png`;
const TABLE_TTL_MS = 12 * 3600 * 1000;
const SEASON_TTL_MS = 3600 * 1000;
const CACHE_MS = 5 * 60 * 1000;
const CACHE_PLAYERS = 100;
const CACHE_ENTRIES = 200; // 완성된 그림(200~450KB)을 둘 최대 개수
const MAX_PAGES = 12;      // 한 사람에게서 받는 최대 쪽수(120판)
const STATS_GAMES = 20, LIST_GAMES = 5, DUO_GAMES = 8;
const CHAR_ROWS = 7, SEASON_CHARS = 3, DUO_ROWS = 8;
const ART_SIZE = 256, ITEM_ICON_SIZE = 64, TIER_ICON_SIZE = 128;
const NO_TABLE = { names: {}, charIcons: {}, charArts: {}, seasons: {}, assets: null };
const LAST_RESORT_MESSAGE = '전적을 불러오지 못했어요. 잠시 후 다시 해 주세요.';
const percent = r => `${Math.round(100 * r)}%`;

function createErService({ client, statics, fetchJson = async u => (await fetch(u)).json(), render = renderEr, now = Date.now }) {
  // 시간이 지나면 새로 받는 값. 받지 못한 것은 두지 않는다.
  function cached(ttl, load) {
    let value = null, at = 0;
    return () => {
      if (!value || now() - at > ttl) {
        const mine = load();
        value = mine; at = now();
        mine.catch(() => { if (value === mine) value = null; });
      }
      return value;
    };
  }
  const getSeason = cached(SEASON_TTL_MS, () => client.season());
  const loadTable = cached(TABLE_TTL_MS, async () => {
    const [chars, seasons] = await Promise.all([fetchJson(`${DAK_API}/characters?hl=ko`), fetchJson(`${DAK_API}/seasons?hl=ko`)]);
    const table = { names: {}, charIcons: {}, charArts: {}, seasons: {}, assets: null };
    for (const c of chars.characters) {
      table.names[c.id] = c.name;
      // 상반신 그림(336×266): 실험체 번호로는 기본 스킨, 스킨 번호로는 그 스킨
      for (const [i, s] of (c.skins ?? []).entries()) {
        if (!s.imageUrl) continue;
        const url = new URL(s.imageUrl, 'https://cdn.dak.gg').href;
        table.charArts[s.id] = url;
        if (i === 0) table.charArts[c.id] = url;
      }
      if (!c.communityImageUrl) continue;
      table.charIcons[c.id] = new URL(c.communityImageUrl, 'https://cdn.dak.gg').href;
      table.assets ??= new URL('.', table.charIcons[c.id]).href; // 장비 그림도 같은 (게임 버전) 폴더에 있다
    }
    for (const s of seasons.seasons) table.seasons[s.id] = s.name;
    return table;
  });
  // 한 번이라도 받았으면 그 표를 바로 쓰고 새 표는 뒤에서 받는다. 한 번도 못 받았으면 null(이름·그림 없이 표시).
  let lastTable = null;
  async function getTable() {
    const fresh = loadTable().then(t => (lastTable = t), err => {
      console.error(`dak.gg 표를 불러오지 못했어요(${lastTable ? '받아 둔 표를 계속 사용' : '실험체 이름·그림 없이 표시'}):`, err?.message ?? err);
      return null;
    });
    return lastTable ?? fresh;
  }

  // ── 한 사람의 자료 ──
  const players = new Map(); // 소문자 닉네임 → { at, user, rank, games, pages, next, done, chain, rosters }
  function open(name) {
    const id = name.toLowerCase();
    let p = players.get(id);
    if (p && now() - p.at <= CACHE_MS) return p;
    p = { at: now(), user: client.user(name), rank: null, games: [], pages: 0, next: null, done: false, chain: Promise.resolve(), rosters: new Map() };
    p.user.catch(() => { if (players.get(id) === p) players.delete(id); });
    players.delete(id);
    players.set(id, p);
    if (players.size > CACHE_PLAYERS) players.delete(players.keys().next().value);
    return p;
  }
  // enough(받은 경기) 가 참이 될 때까지 다음 쪽을 이어 받는다. 다른 탭이 받는 중이면 끝난 뒤 이어 간다.
  // 첫 쪽도 못 받으면 오류, 그 뒤가 실패하면 받은 만큼만 쓰고 false(덜 받음)를 돌려준다.
  function fill(p, enough) {
    const run = p.chain.then(async () => {
      const { uid } = await p.user;
      while (!p.done && p.pages < MAX_PAGES && !(p.pages && enough(p.games))) {
        let page;
        try {
          page = await client.games(uid, p.next);
        } catch (err) {
          if (!p.pages) throw err;
          return false;
        }
        p.games.push(...page.games);
        p.pages++;
        p.next = page.next;
        p.done = !page.next || !page.games.length;
      }
      return true;
    });
    p.chain = run.catch(() => {});
    return run;
  }
  const reached = at => games => { const last = games.at(-1)?.at; return last != null && last < at; };
  // 랭크는 곁들이는 정보라, 못 받아도 null 로 두고 나머지를 보여 준다.
  async function getRank(p) {
    p.rank ??= (async () => client.rank((await p.user).uid, (await getSeason()).id))();
    const mine = p.rank;
    try { return await mine; } catch { if (p.rank === mine) p.rank = null; return null; }
  }

  // ── 탭별 자료: { view, chars: 얼굴이 필요한 실험체, arts: 큰 그림이 필요한 실험체, items: 장비, lines: 글자로 보여 줄 때, partial } ──
  const nameOf = (t, id) => t.names[id] ?? `실험체 ${id}`;
  const gameLine = (t, g) => `${g.win ? '승' : '패'} ${modeName(g.mode)} ${g.mode === COBALT ? '' : `${g.rank}등 `}${nameOf(t, g.char)} TK ${g.tk} · K ${g.k} · A ${g.a}`;
  async function seasonGames(p) {
    const season = await getSeason();
    const whole = await fill(p, reached(season.startAt ?? 0));
    return { games: seasonOf(p.games, season), partial: !whole };
  }
  // 모드 하나(null = 전체)의 최근 20판. 그 모드가 20판이 될 때까지 다음 쪽을 더 받는다.
  const modeTab = mode => async (p, t) => {
    const pick = all => all.filter(g => mode === null || g.mode === mode);
    const whole = await fill(p, all => pick(all).length >= STATS_GAMES);
    const games = pick(p.games).slice(0, STATS_GAMES), list = games.slice(0, LIST_GAMES);
    const summary = summarizeEr(games), chars = characterRows(games).slice(0, SEASON_CHARS);
    return {
      view: { summary, chars, games: list, form: games.map(g => g.win), searched: p.games.length }, partial: !whole, chars: [...list, ...chars].map(g => g.char), arts: [...list, ...chars].map(g => g.char), items: list.flatMap(g => g.items.map(i => i.id)),
      lines: [`최근 ${summary.games}판: ${summary.wins}승 ${summary.losses}패`, ...list.map(g => gameLine(t, g))],
    };
  };
  const TABS = {
    all: modeTab(null), rank: modeTab(RANKED), normal: modeTab(NORMAL), cobalt: modeTab(COBALT),
    async season(p, t) {
      const { games, partial } = await seasonGames(p);
      const summary = summarizeEr(games), chars = characterRows(games).slice(0, SEASON_CHARS);
      return {
        view: { summary, chars, modes: modeRows(games), series: rpSeries(games) }, chars: chars.map(c => c.char), arts: chars.map(c => c.char), partial,
        lines: [`이번 시즌 최근 ${summary.games}판: ${summary.wins}승 ${summary.losses}패`, ...chars.map(c => `${nameOf(t, c.char)} ${c.games}판 승률 ${percent(c.winRate)}`)],
      };
    },
    async chars(p, t) {
      const { games, partial } = await seasonGames(p);
      const chars = characterRows(games);
      return {
        view: { summary: summarizeEr(games), chars: chars.slice(0, CHAR_ROWS), charCount: chars.length }, chars: chars.slice(0, CHAR_ROWS).map(c => c.char), arts: chars.slice(0, CHAR_ROWS).map(c => c.char), partial,
        lines: [`이번 시즌 최근 ${games.length}판`, ...chars.slice(0, CHAR_ROWS).map(c => `${nameOf(t, c.char)} ${c.games}판 승률 ${percent(c.winRate)}`)],
      };
    },
    async duo(p) {
      await fill(p, () => true);
      const games = p.games.slice(0, DUO_GAMES);
      const failed = [];
      await Promise.all(games.filter(g => !p.rosters.has(g.id)).map(g => client.roster(g.id).then(r => { p.rosters.set(g.id, r); }, err => { failed.push(err); })));
      const checked = games.filter(g => p.rosters.get(g.id)?.length);
      if (games.length && !checked.length) throw failed[0] ?? new ErError('no_roster');
      const duos = duoRows(checked, p.rosters, (await p.user).name);
      return {
        view: { checked: checked.length, duos: duos.slice(0, DUO_ROWS) }, partial: failed.length > 0,
        lines: [`최근 ${checked.length}판에서 같은 팀`, ...duos.slice(0, DUO_ROWS).map(d => `${d.nickname} ${d.games}판 ${d.wins}승`)],
      };
    },
    async time(p) {
      const since = playtimeSince(now());
      const whole = await fill(p, reached(since));
      const play = playtime(p.games, now());
      if (!p.done && !reached(since)(p.games)) play.prevTotal = null; // 지난주까지 다 받지 못했으면 비교하지 않는다
      return { view: { play }, partial: !whole, lines: [`최근 7일 ${play.games}판 · ${Math.round(play.total)}분`] };
    },
  };

  async function run(name, tab) {
    const p = open(name);
    const user = await p.user; // 없는 닉네임이면 다른 것을 부르지 않는다
    const [table, rank] = await Promise.all([getTable(), getRank(p)]);
    const t = table ?? NO_TABLE;
    const data = await TABS[tab](p, t);
    const season = await getSeason().catch(() => null);
    const tier = rank ? tierOf(rank.rp, rank.rank) : { text: '랭크 확인 실패', emblem: null };

    const hero = (data.view.chars ?? characterRows(p.games))[0]?.char; // 머리 판에 크게 넣는, 가장 많이 한 실험체
    const icons = { tier: null, chars: {}, arts: {}, items: {} };
    let heroArt = null; // hero 가 입은 스킨
    const jobs = [];
    if (tier.emblem) jobs.push(statics.urlIcon('er-tier', tier.emblem, TIER_ICON(tier.emblem), { size: TIER_ICON_SIZE }).then(f => { icons.tier = f; }));
    for (const id of new Set(data.chars)) if (t.charIcons[id]) jobs.push(statics.urlIcon('er-char', id, t.charIcons[id]).then(f => { icons.chars[id] = f; }));
    for (const id of new Set([hero, ...data.arts ?? []])) {
      const art = p.games.find(g => g.char === id && t.charArts[g.skin])?.skin ?? id; // 그 실험체로 가장 최근에 입은 스킨
      if (id === hero) heroArt = art;
      if (t.charArts[art]) jobs.push(statics.urlIcon('er-art', art, t.charArts[art], { size: ART_SIZE }).then(f => { icons.arts[id] = f; }));
    }
    for (const id of new Set(data.items)) if (t.assets) jobs.push(statics.urlIcon('er-item', id, `${t.assets}ItemIcon_${id}.png`, { size: ITEM_ICON_SIZE }).then(f => { icons.items[id] = f; }));
    await Promise.all(jobs);

    const view = {
      ...data.view, tab, hero, heroArt, player: { name: user.name, level: p.games[0]?.level ?? 0 }, rank, tier,
      season: season ? t.seasons[season.id] ?? season.name : '', names: t.names, icons, now: now(),
    };
    const png = await render(view);
    const text = [`**${user.name}** (${ER_TABS.find(([k]) => k === tab)[1]})`, `랭크: ${tier.text}`, ...data.lines].join('\n');
    return { value: { ok: true, png: png ?? null, view, text, label: user.name, id: user.name, tab }, partial: !!data.partial || !rank || !table };
  }

  // lookup({ name }, tab) — 같은 조회가 동시에 들어오면 한 번만 만든다. 덜 받은 결과와 실패는 두지 않는다.
  const inflight = new Map();
  const results = new Map(); // '소문자 닉네임|탭' → { at, value }
  setInterval(() => {
    for (const [k, p] of players) if (now() - p.at > CACHE_MS) players.delete(k);
    for (const [k, e] of results) if (now() - e.at >= CACHE_MS) results.delete(k);
  }, 60 * 1000).unref?.();
  function lookup({ name }, tab = 'all') {
    if (!TABS[tab]) tab = 'all';
    const id = `${name.toLowerCase()}|${tab}`;
    const done = results.get(id);
    if (done && now() - done.at < CACHE_MS) return Promise.resolve(done.value);
    if (!inflight.has(id)) {
      inflight.set(id, run(name, tab).then(({ value, partial }) => {
        results.delete(id);
        if (!partial) results.set(id, { at: now(), value });
        while (results.size > CACHE_ENTRIES) results.delete(results.keys().next().value);
        return value;
      }).catch(err => {
        if (err instanceof ErError) return { ok: false, kind: err.kind, message: erErrorMessage(err) };
        console.error('이터널 리턴 전적 조회 실패:', err);
        return { ok: false, message: LAST_RESORT_MESSAGE };
      }).finally(() => inflight.delete(id)));
    }
    return inflight.get(id);
  }

  // 계정 연결할 때 닉네임이 실제로 있는지 확인하고, 게임에 적힌 그대로의 닉네임을 돌려준다(없으면 ErError).
  const verify = async name => ({ name: (await client.user(name)).name });

  // 전적 비교 카드의 실험체 그림(id: 스킨 또는 실험체 번호). big: 머리 판에 크게 까는 것
  async function art(id, big) {
    const url = (await getTable())?.charArts[id];
    return url ? statics.urlIcon(big ? 'er-art-big' : 'er-art', id, url, { size: big ? 640 : ART_SIZE }) : null;
  }

  return { lookup, verify, warm: getTable, art };
}

module.exports = { createErService, ER_TABS };
