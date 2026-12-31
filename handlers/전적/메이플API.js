// 메이플API.js — 메이플스토리 공식 Open API(openapi.nexon.com) 호출. 호출은 전부 요청 대기열(limiter)을 거친다.
// 응답이 커서(장비만 수백 KB) 받자마자 화면에 쓰는 값만 남긴다. 게임에 반영된 뒤 평균 15분쯤 지나야 여기에 나온다.
// 캐릭터 번호(ocid)는 넥슨이 밖에 드러내지 말라고 한 값이고 키는 비밀이라, 둘 다 메시지·로그·파일 이름에 남기지 않는다.
const BASE = 'https://open.api.nexon.com/maplestory/v1';
const TIMEOUT_MS = 15_000;
const RETRIES = 3;            // 429(요청이 몰림)일 때 다시 부르는 횟수
const RETRY_WAIT_MS = 1100;

class MapleError extends Error {
  constructor(kind, status = 0) {
    super(`메이플스토리 API 오류(${kind}, ${status})`);
    this.kind = kind; // 'not_found' | 'no_data' | 'denied' | 'rate' | 'closed' | 'preparing' | 'unavailable' | 'no_key'
    this.status = status;
  }
}

const MESSAGES = {
  not_found: '그 캐릭터를 찾을 수 없어요.\n게임 안 닉네임을 다시 확인해 주세요.',
  no_data: '이 캐릭터의 정보가 넥슨에 없어요.\n오래 접속하지 않은 캐릭터는 게임에 한 번 들어가면 나와요.',
  denied: '넥슨 API 키가 만료됐거나 거부됐어요.\n관리자에게 알려 주세요.',
  rate: '요청이 몰려 있어요. 잠시 후 다시 해 주세요.',
  closed: '메이플스토리가 점검 중이에요.\n점검이 끝나면 다시 해 주세요.',
  preparing: '넥슨이 정보를 준비하고 있어요.\n잠시 후 다시 해 주세요.',
  unavailable: '넥슨 서버가 응답하지 않아요.\n잠시 후 다시 해 주세요.',
  no_key: '메이플 전적 키가 설정되지 않았어요.\n관리자에게 알려 주세요.',
};
const mapleErrorMessage = err => MESSAGES[err?.kind] ?? MESSAGES.unavailable;

// 오류 본문은 { error: { name: 'OPENAPI00004', message } } 로 온다. 0003·0004 는 값이 틀렸다는 뜻이다.
const CODES = { OPENAPI00002: 'denied', OPENAPI00003: 'invalid', OPENAPI00004: 'invalid', OPENAPI00005: 'denied', OPENAPI00007: 'rate', OPENAPI00009: 'preparing', OPENAPI00010: 'closed', OPENAPI00011: 'closed' };
const kindOf = (status, body) => CODES[body?.error?.name] ?? (status === 401 || status === 403 ? 'denied' : status === 429 ? 'rate' : 'unavailable');

// 숫자가 글자로 온다("45.231", "1,234"). 비었거나 숫자가 아니면 null
function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/[,%]/g, ''));
  return Number.isFinite(n) ? n : null;
}
const list = v => (Array.isArray(v) ? v : []);
const texts = (item, prefix, count = 3) => Array.from({ length: count }, (_, i) => item[`${prefix}_${i + 1}`]).filter(Boolean);

function createMapleClient({ key, fetchFn = fetch, limiter }) {
  async function get(path, query) {
    if (!key) throw new MapleError('no_key');
    const url = `${BASE}/${path}?${new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined))}`;
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await limiter.schedule(() => fetchFn(url, { headers: { 'x-nxopen-api-key': key, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) }));
      } catch (err) {
        throw new MapleError(err?.queueFull ? 'rate' : 'unavailable');
      }
      const body = await res.json().catch(() => null);
      if (res.ok && body && !body.error) return body;
      const kind = kindOf(res.status, body);
      if (kind !== 'rate' || attempt >= RETRIES) throw new MapleError(kind, res.status);
      limiter.penalize(RETRY_WAIT_MS * (attempt + 1));
    }
  }
  const character = (part, ocid, more) => get(`character/${part}`, { ocid, ...more });
  const user = (part, ocid) => get(`user/${part}`, { ocid });

  return {
    async id(name) {
      const { ocid } = await get('id', { character_name: name }).catch(err => { throw err.kind === 'invalid' ? new MapleError('not_found', err.status) : err; });
      if (!ocid) throw new MapleError('not_found', 404);
      return ocid;
    },
    // date(YYYY-MM-DD)를 주면 그날 마지막 모습. 넥슨에 기록이 없으면 null
    async basic(ocid, date) {
      const b = await character('basic', ocid, { date }).catch(err => { if (err.kind === 'invalid') return {}; throw err; });
      if (!b.character_name || !num(b.character_level)) return null;
      return {
        name: b.character_name, world: b.world_name ?? '', job: b.character_class ?? '', level: num(b.character_level), exp: num(b.character_exp) ?? 0, rate: num(b.character_exp_rate) ?? 0,
        guild: b.character_guild_name || '', image: b.character_image || null, freed: num(b.liberation_quest_clear) ?? 0,
      };
    },
    // { 전투력: 123456789, '보스 몬스터 데미지': 320, … }
    async stat(ocid) {
      return Object.fromEntries(list((await character('stat', ocid)).final_stat).map(s => [s.stat_name, num(s.stat_value)]).filter(([, v]) => v !== null));
    },
    async popularity(ocid) { return num((await character('popularity', ocid)).popularity); },
    async dojang(ocid) {
      const d = await character('dojang', ocid);
      return { floor: num(d.dojang_best_floor) ?? 0, sec: num(d.dojang_best_time) ?? 0 };
    },
    async ability(ocid) { return list((await character('ability', ocid)).ability_info).map(a => ({ grade: a.ability_grade, text: a.ability_value })).filter(a => a.text); },
    async hyper(ocid) {
      const h = await character('hyper-stat', ocid);
      return list(h[`hyper_stat_preset_${num(h.use_preset_no) ?? 1}`]).map(s => ({ name: s.stat_type, level: num(s.stat_level) ?? 0 })).filter(s => s.level);
    },
    async sets(ocid) { return list((await character('set-effect', ocid)).set_effect).map(s => ({ name: s.set_name, count: num(s.total_set_count) ?? 0 })).filter(s => s.count); },
    async gear(ocid) {
      return list((await character('item-equipment', ocid)).item_equipment).map(i => ({
        slot: i.item_equipment_slot, name: i.item_name, icon: i.item_icon || null, star: num(i.starforce) ?? 0, ring: num(i.special_ring_level) ?? 0,
        grade: i.potential_option_grade || null, options: texts(i, 'potential_option'), addGrade: i.additional_potential_option_grade || null, addOptions: texts(i, 'additional_potential_option'),
      }));
    },
    async symbols(ocid) { return list((await character('symbol-equipment', ocid)).symbol).map(s => ({ name: s.symbol_name, icon: s.symbol_icon || null, level: num(s.symbol_level) ?? 0 })); },
    async hexa(ocid) {
      return list((await character('hexamatrix', ocid)).character_hexa_core_equipment).map(c => ({ name: c.hexa_core_name, type: c.hexa_core_type, level: num(c.hexa_core_level) ?? 0, skills: list(c.linked_skill).map(s => s.hexa_skill_id).filter(Boolean) }));
    },
    async hexaStat(ocid) {
      const h = await character('hexamatrix-stat', ocid);
      return ['', '_2', '_3', '_4'].flatMap(n => list(h[`character_hexa_stat_core${n}`]).slice(0, 1)).filter(c => c.main_stat_name)
        .map(c => ({ main: c.main_stat_name, level: num(c.main_stat_level) ?? 0 }));
    },
    // 6차 스킬(HEXA 코어의 그림을 여기서 찾는다)
    async skills(ocid) { return list((await character('skill', ocid, { character_skill_grade: '6' })).character_skill).map(s => ({ name: s.skill_name, icon: s.skill_icon || null })); },
    async union(ocid) {
      const u = await user('union', ocid);
      return { level: num(u.union_level) ?? 0, grade: u.union_grade || '', artifact: num(u.union_artifact_level) ?? 0 };
    },
    // cells: 블록이 놓인 칸 [x, y]. 가운데 네 칸 중 오른쪽 아래가 [0, 0] 이고 위로 갈수록 y 가 커진다
    async raider(ocid) {
      const r = await user('union-raider', ocid);
      return {
        effects: list(r.union_occupied_stat), inner: list(r.union_inner_stat).map(s => s.stat_field_effect).filter(Boolean),
        blocks: list(r.union_block).map(b => ({ type: b.block_type, job: b.block_class, level: num(b.block_level) ?? 0, cells: list(b.block_position).filter(c => c && num(c.x) !== null && num(c.y) !== null).map(c => [num(c.x), num(c.y)]) })).filter(b => b.cells.length),
      };
    },
    async champions(ocid) { return list((await user('union-champion', ocid)).union_champion).map(c => ({ slot: num(c.champion_slot) ?? 0, grade: c.champion_grade || '', job: c.champion_class || '' })).sort((a, b) => a.slot - b.slot); },
    // 그 월드의 종합 랭킹 순위. 순위에 없으면 null
    async rank(ocid, world, date) { return num(list((await get('ranking/overall', { date, world_name: world, ocid })).ranking)[0]?.ranking); },
  };
}

module.exports = { createMapleClient, MapleError, mapleErrorMessage };
