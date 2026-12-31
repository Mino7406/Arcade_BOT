// 메이플.js — 메이플 캐릭터 조회: 닉네임 → 넥슨 API 응답 → 카드에 쓸 값 → 그림. 보여 주는 값과 흐름은 윤수봇(maplechar.py, maplepick.py, gameprofiles._maple)과 같다.
// 키가 없거나 넥슨 API 가 막혔으면 공식 랭킹에 나온 것만으로 작은 카드를 만든다. 경기 기록이 없는 게임이라 탭도 전적 대결도 없다.
const { createHash } = require('crypto');
const { MapleError, mapleErrorMessage } = require('./메이플API');
const { renderMaple, LIST_PAGE } = require('./메이플그림');

const PARTS = ['stat', 'popularity', 'dojang', 'ability', 'item-equipment', 'set-effect', 'hexamatrix', 'skill']; // 못 받은 것은 빈칸으로 둔다
const MINUTE_MS = 60_000, HOUR_MS = 60 * MINUTE_MS, DAY_MS = 24 * HOUR_MS;
const PICTURE = 'maple', PICTURE_KEEP_MS = 30 * DAY_MS; // 넥슨에서 받은 것은 30일 안에 새로 받아야 한다

// ── 응답 → 카드에 쓸 값 ──
const num = v => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const int = v => Math.trunc(num(v));
const comma = v => int(v).toLocaleString('en-US');
const percent = v => `${Number(num(v).toPrecision(6))}%`;
const biggest = (stat, names) => names.reduce((a, b) => (num(stat[b]) > num(stat[a]) ? b : a));
// 65122157 → "6,512만", 123456789 → "1억 2,345만"
function krNum(n) {
  if (n < 1e4) return comma(n);
  const eok = Math.floor(n / 1e8), man = Math.floor(n % 1e8 / 1e4);
  return [eok && `${comma(eok)}억`, man && `${comma(man)}만`].filter(Boolean).join(' ');
}
// 어빌리티는 문장이라 칸에 들어가게 줄인다
const ABILITY = [
  [/보스 몬스터 공격 시 데미지/, '보스 데미지'], [/일반 몬스터 공격 시 데미지/, '일반 몹 데미지'], [/상태 이상에 걸린 대상 공격 시 데미지/, '상태이상 데미지'], [/버프 스킬의 지속 시간/, '버프 지속'],
  [/스킬 사용 시 (\S+) 확률로 재사용 대기시간이 미적용/, '재사용 미적용 $1'], [/패시브 스킬(?:의)?(?: 스킬)? 레벨이?/, '패시브 레벨'], [/다수 공격 스킬의 공격 대상이?/, '공격 대상'], [/아이템 드롭률/, '아이템 드롭'], [/\s*(?:증가|상승)$/, ''],
];
const shortAbility = text => ABILITY.reduce((s, [from, to]) => s.trim().replace(from, to), text ?? '');
const shortSet = name => (name ?? '?').replace(/\s*세트.*$/, '').trim(); // "에테르넬 세트(전사)" → "에테르넬"

// got: { basic, union, stat, … } 응답 원본, rank: 공식 랭킹 순위(모르면 빈 값)
function viewOf(got, rank) {
  const b = got.basic, st = Object.fromEntries((got.stat.final_stat ?? []).map(s => [s.stat_name, s.stat_value]));
  const main = biggest(st, ['STR', 'DEX', 'INT', 'LUK']), attack = biggest(st, ['공격력', '마력']);
  const floor = int(got.dojang.dojang_best_floor), union = int(got.union.union_level), power = int(st.전투력);
  const icons = new Map((got.skill.character_skill ?? []).map(s => [s.skill_name, s.skill_icon]));
  return {
    kind: 'card', name: b.character_name, world: b.world_name ?? '', job: b.character_class ?? '?', guild: b.character_guild_name ?? '', level: b.character_level ?? '?', exp: num(b.character_exp_rate), power: power ? krNum(power) : '',
    records: [['월드 랭킹', rank ? `${comma(rank)}위` : '-'], ['유니온', union ? `Lv.${comma(union)}` : '-'], ['무릉도장', floor ? `${floor}층` : '기록 없음'], ['인기도', comma(got.popularity.popularity)]],
    stats: [
      [main, comma(st[main])], [attack, comma(st[attack])], ['보스 데미지', percent(st['보스 몬스터 데미지'])], ['방어율 무시', percent(st['방어율 무시'])], ['최종 데미지', percent(st['최종 데미지'])],
      ['크리티컬 데미지', percent(st['크리티컬 데미지'])], ['스타포스', comma(st.스타포스)], ['아케인 / 어센틱', `${comma(st.아케인포스)} / ${comma(st.어센틱포스)}`],
    ],
    ability: (got.ability.ability_info ?? []).map(a => [shortAbility(a.ability_value), a.ability_grade]),
    gear: Object.fromEntries((got['item-equipment'].item_equipment ?? []).filter(i => i.item_equipment_slot).map(i => [i.item_equipment_slot, {
      icon: i.item_icon, stars: int(i.starforce), grade: i.potential_option_grade, more: i.additional_potential_option_grade,
    }])),
    sets: (got['set-effect'].set_effect ?? []).slice(0, 4).map(s => `${shortSet(s.set_name)} ${s.total_set_count ?? 0}`).join(' · '),
    cores: (got.hexamatrix.character_hexa_core_equipment ?? []).map(k => {
      const name = k.hexa_core_name ?? '?', names = [name, ...(k.linked_skill ?? []).map(s => s.hexa_skill_id), ...name.split('/').map(s => s.trim())]; // 마스터리 코어 하나에 스킬이 여럿일 수 있다
      return { name, type: k.hexa_core_type, level: int(k.hexa_core_level), icon: names.map(n => icons.get(n)).find(Boolean) };
    }),
  };
}

// 그림을 못 그릴 때 대신 보여 주는 글자
const textOf = v => [`**${v.name}** · ${v.job} · Lv.${v.level}`, v.power && `전투력 ${v.power}`, ...(v.records ?? [['월드 랭킹', v.rank]]).map(r => r.join(' ')), ...(v.stats ?? []).map(r => r.join(' '))].filter(Boolean).join('\n');

// 약속을 ms 동안 기억한다(같은 조회가 겹치면 한 번만 한다). 실패한 것과 덜 받은 것(partial)은 남기지 않는다
function remember(ms, max, now) {
  const kept = new Map(); // 넣은 순서대로: 키 → { at, value }
  return (key, load) => {
    for (const [k, e] of kept) { if (now() - e.at < ms) break; kept.delete(k); }
    if (kept.has(key)) return kept.get(key).value;
    const value = load(), drop = () => { if (kept.get(key)?.value === value) kept.delete(key); };
    kept.set(key, { at: now(), value });
    value.then(v => { if (v?.partial) drop(); }, drop);
    if (kept.size > max) kept.delete(kept.keys().next().value);
    return value;
  };
}

function createMapleService({ client, statics, render = renderMaple, now = Date.now }) {
  const byName = (ms, max, load) => { const kept = remember(ms, max, now); return name => kept(name.toLowerCase(), () => load(name)); };
  const idOf = byName(HOUR_MS, 500, client.id);
  const championsOf = byName(HOUR_MS, 200, async name => client.champions(await idOf(name)));
  const rankingOf = byName(10 * MINUTE_MS, 200, client.ranking);
  const basicOf = byName(5 * MINUTE_MS, 200, async name => {
    const b = await client.character('basic', await idOf(name));
    if (!b.character_name) throw new MapleError('no_data');
    return b;
  });
  const picture = url => (url ? statics.urlIcon(PICTURE, createHash('sha1').update(url).digest('hex'), url) : null); // 그림 파일 경로. 못 받으면 null

  // 넥슨 API 로 먼저 해 보고, 키가 없거나 API 가 막혔으면 공식 랭킹에 나온 것으로 한다. 어디에도 없으면 MapleError
  async function either(name, byKey, byRanking) {
    let failed = null;
    if (client.ready) {
      try { return await byKey(name); } catch (err) {
        if (err.kind === 'not_found') throw err;
        failed = err;
        console.error('넥슨 API 로 메이플 캐릭터를 조회하지 못함(공식 랭킹으로 대신):', err instanceof MapleError ? err.message : err);
      }
    }
    const d = await rankingOf(name).catch(err => { throw failed ?? err; });
    if (!d) throw failed ?? new MapleError('not_found');
    return byRanking(d);
  }

  const result = async (view, more) => ({ ok: true, png: await render(view) ?? null, view, text: textOf(view), label: view.name, id: view.name, ...more });
  async function fullCard(name) {
    const ocid = await idOf(name), got = {};
    let partial = false;
    const fill = async (key, job) => { got[key] = await job.catch(() => { partial = true; return {}; }); };
    const [basic, ranking] = await Promise.all([basicOf(name), rankingOf(name).catch(() => null), fill('union', client.union(ocid)), ...PARTS.map(p => fill(p, client.character(p, ocid)))]);
    const view = viewOf({ basic, ...got }, ranking?.rank);
    view.sprite = await picture(basic.character_image);
    await Promise.all([...Object.values(view.gear), ...view.cores].map(async x => { x.file = await picture(x.icon); }));
    return result(view, { partial });
  }
  const smallCard = async d => result({ kind: 'ranking', name: d.name, job: d.job, level: d.level, rank: `${comma(d.rank)}위`, sprite: await picture(d.avatar) }, { partial: client.ready });
  const cardOf = byName(5 * MINUTE_MS, 50, name => either(name, fullCard, smallCard));

  const lookByKey = async name => { const b = await basicOf(name); return { name: b.character_name, level: b.character_level, job: b.character_class, world: b.world_name, sprite: await picture(b.character_image) }; };
  const lookByRanking = async d => ({ name: d.name, level: d.level, job: d.job, sprite: await picture(d.avatar) });
  const clean = () => statics.prune(PICTURE, PICTURE_KEEP_MS);

  return {
    lookup: ({ name }) => cardOf(name).catch(err => {
      if (!(err instanceof MapleError)) console.error('메이플 캐릭터 조회 실패:', err);
      return { ok: false, kind: err.kind, message: mapleErrorMessage(err) };
    }),
    // 이 사람의 캐릭터들: 연결한 것과 같은 유니온의 챔피언 캐릭터. [{ name, level, job, world, sprite }]. 하나뿐이면 이름만 있다
    async people(name) {
      const champions = client.ready ? await championsOf(name).catch(() => []) : [];
      const names = [...new Map([name, ...champions].map(n => [n.toLowerCase(), n])).values()].slice(0, LIST_PAGE);
      if (names.length < 2) return [{ name }];
      return (await Promise.all(names.map(n => either(n, lookByKey, lookByRanking).catch(() => ({}))))).filter(p => p.job); // 아무것도 모르는 캐릭터는 전적도 없으니 뺀다
    },
    list: (people, owner) => render({ kind: 'list', people, owner }), // 고르기 그림. 못 그리면 null
    verify: async name => ({ name: await either(name, async n => (await basicOf(n)).character_name, d => d.name) }), // 계정 연결할 때: 게임에 적힌 닉네임을 돌려준다(없으면 MapleError)
    async warm() { clean(); setInterval(clean, DAY_MS).unref(); },
  };
}

module.exports = { createMapleService };
