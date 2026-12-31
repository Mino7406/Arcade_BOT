// 메이플.js — 메이플 캐릭터 조회 한 번의 흐름: 닉네임 → 캐릭터 번호 → 그 탭에 필요한 정보만 → 그림.
// 경기 기록이 없는 게임이라 캐릭터의 지금 모습을 보여 준다. 결과 모양은 다른 게임의 서비스와 같다.
// 한 캐릭터의 정보는 10분 동안 한 벌만 두고, 탭을 바꾸면 모자란 것만 더 받는다(넥슨 개발용 키는 하루 1,000번까지라 아껴 부른다).
const { MapleError, mapleErrorMessage } = require('./메이플API');
const { renderMaple } = require('./메이플그림');
const { createLook } = require('./메이플모습');
const { kstDateString } = require('../공통/시간');
const { krNum, comma, lastDay, rankDay, daysBefore, mainStats, attackOf, gearRows, gearSummary, symbolRows, shorten, setRows, hexaRows, growth } = require('./메이플집계');

const MAPLE_TABS = [['home', '요약'], ['gear', '장비'], ['stat', '능력치'], ['hexa', 'HEXA·심볼'], ['union', '유니온'], ['grow', '성장']];
// 탭마다 받을 정보. must 를 못 받으면 보여 줄 것이 없어 오류로 알리고, more 를 못 받으면 그 칸만 비운다
const NEEDS = {
  home: { must: ['stat'], more: ['union', 'dojang', 'popularity', 'ability', 'sets', 'rank'] },
  gear: { must: ['gear', 'stat'], more: [] },
  stat: { must: ['stat'], more: ['hyper'] },
  hexa: { must: ['hexa', 'symbols'], more: ['hexaStat', 'skills', 'stat'] },
  union: { must: ['union', 'raider'], more: ['champions'] },
  grow: { must: ['days'], more: [] },
};
const DAYS = 7;                  // 성장 탭이 보는 날 수(오늘 포함)
const CACHE_MS = 10 * 60 * 1000; // 넥슨 쪽도 게임보다 15분쯤 늦어서 더 자주 물어볼 까닭이 없다
const CACHE_PLAYERS = 100;
const CACHE_ENTRIES = 200;       // 완성된 그림(100~300KB)을 둘 최대 개수
const CACHE_DAYS = 3000;         // 지난날의 레벨 기록
const LAST_RESORT_MESSAGE = '캐릭터 정보를 불러오지 못했어요. 잠시 후 다시 해 주세요.';
const PARTIAL_NOTE = '일부 정보를 받지 못했어요';

function createMapleService({ client, statics, render = renderMaple, now = Date.now }) {
  const look = createLook({ statics });

  // ── 캐릭터 한 명 ── parts: 정보 이름 → 약속. 실패한 것은 남기지 않아 다음에 다시 받는다
  const people = new Map(); // 소문자 닉네임 → { at, who: 약속({ ocid, basic }), parts }
  function open(name) {
    const key = name.toLowerCase(), old = people.get(key);
    if (old && now() - old.at <= CACHE_MS) return old;
    const mine = { at: now(), parts: new Map() };
    mine.who = (async () => {
      const ocid = await client.id(name), basic = await client.basic(ocid);
      if (!basic) throw new MapleError('no_data');
      return { ocid, basic };
    })();
    mine.who.catch(() => { if (people.get(key) === mine) people.delete(key); });
    people.delete(key);
    people.set(key, mine);
    if (people.size > CACHE_PLAYERS) people.delete(people.keys().next().value);
    return mine;
  }
  function part(person, { ocid, basic }, what) {
    if (!person.parts.has(what)) {
      const job = what === 'rank' ? client.rank(ocid, basic.world, rankDay(now())) : what === 'days' ? days(ocid, basic) : client[what](ocid);
      person.parts.set(what, job);
      job.catch(() => person.parts.delete(what));
    }
    return person.parts.get(what);
  }

  // 지난 며칠의 레벨과 경험치 + 지금. 지난날의 것은 바뀌지 않으므로 한 번 받으면 계속 쓴다
  const past = new Map(); // '캐릭터 번호|날짜' → { date, level, rate } | { date }(그날 기록 없음)
  async function days(ocid, basic) {
    const last = lastDay(now());
    const list = await Promise.all(Array.from({ length: DAYS }, async (_, i) => {
      const date = daysBefore(last, DAYS - 1 - i), key = `${ocid}|${date}`;
      if (!past.has(key)) {
        const b = await client.basic(ocid, date);
        past.set(key, b ? { date, level: b.level, rate: b.rate } : { date });
        if (past.size > CACHE_DAYS) past.delete(past.keys().next().value);
      }
      return past.get(key);
    }));
    return [...list, { date: kstDateString(now()), level: basic.level, rate: basic.rate }];
  }

  // ── 화면에 쓸 모양으로 ──
  const icon = url => statics.urlIcon('maple-icon', url.split('/').at(-1).replace(/\W.*$/, ''), url);
  async function build(tab, { basic }, got) {
    const { image, ...player } = basic, main = mainStats(got.stat ?? {}, player.job);
    const view = { tab, player, main, attack: attackOf(main), stat: got.stat ?? {}, icons: { items: {} }, now: now() };
    if (tab === 'home') Object.assign(view, { union: got.union, dojang: got.dojang, popularity: got.popularity, ability: got.ability?.map(a => ({ grade: a.grade, text: shorten(a.text) })), sets: got.sets && setRows(got.sets), rank: got.rank });
    if (tab === 'gear') { view.gear = gearRows(got.gear, main); view.sum = gearSummary(view.gear); }
    if (tab === 'stat') view.hyper = (got.hyper ?? []).map(x => ({ name: shorten(x.name), level: x.level })).sort((a, b) => b.level - a.level);
    if (tab === 'hexa') Object.assign(view, { cores: hexaRows(got.hexa, got.skills ?? []), hexaStat: (got.hexaStat ?? []).map(c => ({ main: shorten(c.main), level: c.level })), symbols: symbolRows(got.symbols) });
    if (tab === 'union') Object.assign(view, { union: got.union, raider: { ...got.raider, effects: got.raider.effects.map(shorten) }, champions: got.champions ?? [] });
    if (tab === 'grow') view.growth = growth(got.days);
    const urls = [...(view.gear ?? []), ...(view.symbols ?? []), ...(view.cores ?? [])].map(x => x.icon).filter(Boolean);
    await Promise.all([
      look.of(image).then(l => { Object.assign(view.icons, l.files); view.look = l.at; view.art = image; }),
      ...[...new Set(urls)].map(async u => { view.icons.items[u] = await icon(u); }),
    ]);
    return view;
  }

  async function run(name, tab) {
    const person = open(name), who = await person.who, { must, more } = NEEDS[tab], got = {};
    let partial = false;
    await Promise.all([
      ...must.map(async what => { got[what] = await part(person, who, what); }),
      ...more.map(async what => { got[what] = await part(person, who, what).catch(err => { if (!(err instanceof MapleError)) throw err; partial = true; return null; }); }),
    ]);
    const view = await build(tab, who, got);
    if (partial) view.note = PARTIAL_NOTE;
    const png = await render(view), label = who.basic.name;
    return { value: { ok: true, png: png ?? null, view, text: textOf(view), label, id: label, tab }, partial };
  }

  // lookup({ name }, tab) — 같은 조회가 동시에 들어오면 한 번만 만든다. 덜 받은 결과와 실패는 두지 않는다.
  const inflight = new Map(), results = new Map(); // '소문자 닉네임|탭' → 약속 / { at, value }
  setInterval(() => {
    for (const [k, p] of people) if (now() - p.at > CACHE_MS) people.delete(k);
    for (const [k, e] of results) if (now() - e.at >= CACHE_MS) results.delete(k);
  }, 60 * 1000).unref?.();
  function lookup({ name }, tab) {
    if (!NEEDS[tab]) tab = MAPLE_TABS[0][0];
    const id = `${name.toLowerCase()}|${tab}`, done = results.get(id);
    if (done && now() - done.at < CACHE_MS) return Promise.resolve(done.value);
    if (!inflight.has(id)) {
      inflight.set(id, run(name, tab).then(({ value, partial }) => {
        results.delete(id);
        if (!partial) results.set(id, { at: now(), value });
        while (results.size > CACHE_ENTRIES) results.delete(results.keys().next().value);
        return value;
      }).catch(err => {
        if (err instanceof MapleError) return { ok: false, kind: err.kind, message: mapleErrorMessage(err) };
        console.error('메이플 캐릭터 조회 실패:', err);
        return { ok: false, message: LAST_RESORT_MESSAGE };
      }).finally(() => inflight.delete(id)));
    }
    return inflight.get(id);
  }

  return {
    lookup,
    verify: async name => ({ name: (await open(name).who).basic.name }), // 계정 연결할 때: 실제로 적힌 닉네임을 돌려준다(없으면 MapleError)
    warm: look.clean,
    art: look.big, // 전적 대결 카드에 크게 넣는 캐릭터 그림
  };
}

// 그림을 못 그릴 때 대신 보여 주는 글자
function textOf(v) {
  const s = v.stat, me = v.player, lines = {
    home: () => [`전투력 ${s.전투력 ? krNum(s.전투력) : '-'}`, v.union && `유니온 ${comma(v.union.level)}`, v.dojang?.floor && `무릉도장 ${v.dojang.floor}층`, v.rank && `${me.world} ${comma(v.rank)}위`],
    gear: () => v.gear.map(i => [i.name, i.star && `★${i.star}`, i.text.join(' '), i.addText.join(' ')].filter(Boolean).join(' · ')),
    stat: () => ['보스 몬스터 데미지', '방어율 무시', '최종 데미지', '크리티컬 데미지'].map(n => `${n} ${s[n] ?? '-'}%`),
    hexa: () => v.cores.map(c => `${c.name} Lv.${c.level}`),
    union: () => [`유니온 ${comma(v.union.level)} · ${v.union.grade}`, ...v.raider.effects],
    grow: () => v.growth.days.map(d => `${d.date} (${d.dow}) ${d.gain ? `+${(d.gain * 100).toFixed(2)}%` : '0%'}`),
  }[v.tab]().filter(Boolean);
  return [`**${me.name}** (${MAPLE_TABS.find(([k]) => k === v.tab)[1]})`, `${me.world} · ${me.job} · Lv.${me.level} (${me.rate}%)`, v.note, ...lines].filter(Boolean).join('\n').slice(0, 3500);
}

module.exports = { createMapleService, MAPLE_TABS };
