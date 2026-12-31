// 메이플자료.js — 메이플 전적 테스트가 같이 쓰는 가짜 넥슨 응답. 칸 이름과 모양은 공식 문서(openapi.nexon.com)의 응답 정의를 따랐다.
const LOOK = 'https://open.api.nexon.com/static/maplestory/character/look/TESTLOOK';
const icon = key => `https://open.api.nexon.com/static/maplestory/item/icon/${key}`;

const basic = (over = {}) => ({
  date: null, character_name: '단풍잎수집가', world_name: '스카니아', character_gender: '여', character_class: '아크메이지(불,독)', character_class_level: '6', character_level: 285,
  character_exp: 12345678901234, character_exp_rate: '45.231', character_guild_name: '리본', character_image: LOOK, character_date_create: '2013-05-01T00:00+09:00', access_flag: 'true', liberation_quest_clear: '1', ...over,
});

const STATS = {
  '최소 스탯공격력': '46123456', '최대 스탯공격력': '51234567', 데미지: '72.00', '보스 몬스터 데미지': '412.00', '최종 데미지': '85.40', '방어율 무시': '95.12', '크리티컬 확률': '100', '크리티컬 데미지': '98.35',
  '상태이상 내성': '45', 스탠스: '100', 방어력: '38211', 이동속도: '160', 점프력: '123', 스타포스: '412', 아케인포스: '1350', 어센틱포스: '560', STR: '4123', DEX: '3988', INT: '68123', LUK: '6123', HP: '41234', MP: '52345',
  '아이템 드롭률': '120', '메소 획득량': '100', '버프 지속시간': '55', '공격 속도': '8', '일반 몬스터 데미지': '12.00', '재사용 대기시간 감소 (초)': '4', '재사용 대기시간 감소 (%)': '6', '재사용 대기시간 미적용': '5.00',
  '속성 내성 무시': '10.00', '상태이상 추가 데미지': '14.00', '무기 숙련도': '99', '추가 경험치 획득': '32.50', 공격력: '3210', 마력: '7451', 전투력: '128451236', '소환수 지속시간 증가': '10',
};
const stat = (over = {}) => ({ date: null, character_class: '아크메이지(불,독)', final_stat: Object.entries({ ...STATS, ...over }).map(([stat_name, stat_value]) => ({ stat_name, stat_value })), remain_ap: 0 });

const INT3 = ['INT +12%', 'INT +12%', 'INT +9%'], INT2 = ['INT +7%', '올스탯 +5%', '마력 +11'];
const item = (slot, name, star, grade, options, addGrade, addOptions, more = {}) => ({
  item_equipment_part: slot, item_equipment_slot: slot, item_name: name, item_icon: icon(`ICON${name.length}${star}`), starforce: String(star), special_ring_level: 0,
  potential_option_grade: grade, potential_option_1: options[0] ?? null, potential_option_2: options[1] ?? null, potential_option_3: options[2] ?? null,
  additional_potential_option_grade: addGrade, additional_potential_option_1: addOptions[0] ?? null, additional_potential_option_2: addOptions[1] ?? null, additional_potential_option_3: addOptions[2] ?? null, ...more,
});
const L = '레전드리', U = '유니크', E = '에픽', R = '레어';
const ITEMS = [
  item('반지1', '리스트레인트 링', 0, null, [], null, [], { special_ring_level: 4 }), item('반지2', '고귀한 이피아의 반지', 22, L, INT3, U, INT2), item('반지3', '거대한 공포', 22, L, INT3, E, INT2), item('반지4', '근원의 속삭임', 17, U, ['INT +9%', '올스탯 +6%', 'INT +9%'], E, ['INT +4%', 'INT +12', '마력 +10']),
  item('포켓 아이템', '저주받은 적의 마도서', 0, null, [], null, []), item('펜던트', '도미네이터 펜던트', 22, L, INT3, E, INT2), item('펜던트2', '고통의 근원', 22, L, ['아이템 드롭률 +20%', 'INT +12%', '메소 획득량 +20%'], U, INT2),
  item('무기', '제네시스 스태프', 22, L, ['마력 +12%', '보스 몬스터 데미지 +40%', '마력 +12%'], L, ['마력 +12%', '마력 +9%', 'INT +7%']), item('벨트', '몽환의 벨트', 22, L, INT3, U, INT2), item('모자', '에테르넬 메이지햇', 22, L, ['스킬 재사용 대기시간 -2초(10초 이하는 10%감소, 5초 미만으로 감소 불가)', '스킬 재사용 대기시간 -2초(10초 이하는 10%감소, 5초 미만으로 감소 불가)', 'INT +9%'], U, INT2),
  item('얼굴장식', '루즈 컨트롤 머신 마크', 22, L, INT3, U, INT2), item('눈장식', '마력이 깃든 안대', 22, L, INT3, E, INT2), item('상의', '에테르넬 메이지로브', 22, L, INT3, U, INT2), item('하의', '에테르넬 메이지팬츠', 22, L, INT3, U, INT2), item('신발', '아케인셰이드 메이지슈즈', 22, U, ['INT +9%', 'INT +9%', 'INT +6%'], E, INT2),
  item('귀고리', '커맨더 포스 이어링', 22, L, INT3, E, INT2), item('어깨장식', '아케인셰이드 메이지숄더', 22, U, ['INT +9%', '올스탯 +6%', 'STR +9%'], R, ['캐릭터 기준 9레벨 당 INT +1', 'INT +10', 'DEX +10']), item('장갑', '아케인셰이드 메이지글러브', 22, L, ['크리티컬 데미지 +8%', '크리티컬 데미지 +8%', 'INT +9%'], U, INT2),
  item('훈장', '칠요의 몬스터파커', 0, null, [], null, []), item('보조무기', '페어리 하트', 0, L, ['마력 +12%', '보스 몬스터 데미지 +35%', '몬스터 방어율 무시 +35%'], U, ['마력 +9%', '마력 +6%', 'INT +4%']), item('엠블렘', '골드 메이플리프 엠블렘', 0, L, ['마력 +12%', '마력 +9%', '마력 +9%'], U, ['마력 +9%', '마력 +9%', '마력 +6%']),
  item('망토', '아케인셰이드 메이지케이프', 22, U, ['INT +9%', 'INT +9%', 'INT +9%'], E, INT2), item('기계 심장', '컴플리트 언더컨트롤', 22, L, INT3, U, INT2), item('뱃지', '창세의 뱃지', 0, null, [], null, []),
];
const gear = (items = ITEMS) => ({ date: null, character_gender: '여', character_class: '아크메이지(불,독)', preset_no: 1, item_equipment: items });

const hyperStat = {
  date: null, use_preset_no: '2', use_available_hyper_stat: 1400, hyper_stat_preset_1: [{ stat_type: 'STR', stat_point: 1, stat_level: 1, stat_increase: 'STR 30 증가' }],
  hyper_stat_preset_2: [['STR', 0], ['DEX', 0], ['INT', 10], ['LUK', 1], ['HP', 0], ['크리티컬 데미지', 14], ['방어율 무시', 11], ['데미지', 12], ['보스 몬스터 공격 시 데미지 증가', 14], ['일반 몬스터 공격 시 데미지 증가', 0], ['공격력/마력', 10], ['획득 경험치', 10], ['아케인포스', 11]]
    .map(([stat_type, stat_level]) => ({ stat_type, stat_level, stat_point: stat_level ? 10 : 0, stat_increase: stat_level ? `${stat_type} 증가` : null })),
};
const ability = { date: null, ability_grade: L, ability_info: [[L, '보스 몬스터 공격 시 데미지 20% 증가'], [U, '크리티컬 확률 20% 증가'], [E, '공격력 12 증가']].map(([ability_grade, ability_value], i) => ({ ability_no: String(i + 1), ability_grade, ability_value })), remain_fame: 100, preset_no: 1 };
const setEffect = { date: null, set_effect: [['아케인셰이드 세트(마법사)', 4], ['에테르넬 세트(마법사)', 3], ['칠흑의 보스 세트', 7], ['여명의 보스 세트', 2]].map(([set_name, total_set_count]) => ({ set_name, total_set_count, set_effect_info: [], set_option_full: [] })) };

const symbol = (name, level, need) => ({ symbol_name: name, symbol_icon: icon(`SYM${name.length}`), symbol_level: level, symbol_growth_count: Math.floor(need / 3), symbol_require_growth_count: need, symbol_force: String(level * 10) });
const symbolEquipment = {
  date: null, symbol: [
    ...['소멸의 여로', '츄츄 아일랜드', '레헬른', '아르카나', '모라스', '에스페라'].map(a => symbol(`아케인심볼 : ${a}`, 20, 411)),
    ...[['세르니움', 11, 1309], ['아르크스', 11, 1309], ['오디움', 11, 1309], ['도원경', 9, 1240], ['아르테리아', 8, 980], ['카르시온', 6, 700]].map(([a, l, n]) => symbol(`어센틱심볼 : ${a}`, l, n)), symbol('그랜드 어센틱심볼 : 탈라하트', 3, 400),
  ],
};
const CORES = [
  ['인페르날 베놈', '스킬 코어', 30, ['인페르날 베놈']], ['HEXA 스킬 둘째', '스킬 코어', 12, ['HEXA 스킬 둘째']], ['플레임 스윕 VI', '마스터리 코어', 27, ['플레임 스윕 VI', '플레임 헤이즈 VI']], ['미스트 이럽션 VI', '마스터리 코어', 20, ['미스트 이럽션 VI']], ['메테오 VI', '마스터리 코어', 15, ['메테오 VI']], ['이그나이트 VI', '마스터리 코어', 9, ['이그나이트 VI']],
  ['도트 퍼니셔 강화', '강화 코어', 20, []], ['포이즌 노바 강화', '강화 코어', 30, []], ['퓨리 오브 이프리트 강화', '강화 코어', 14, []], ['포이즌 체인 강화', '강화 코어', 11, []], ['솔 야누스', '공용 코어', 8, ['솔 야누스 : 황혼']],
];
const hexamatrix = { date: null, character_hexa_core_equipment: CORES.map(([hexa_core_name, hexa_core_type, hexa_core_level, skills]) => ({ hexa_core_name, hexa_core_level, hexa_core_event_level: 0, hexa_core_type, linked_skill: skills.map(hexa_skill_id => ({ hexa_skill_id })) })) };
const statCore = (main, a, b, c, grade = 20) => [{ slot_id: '0', main_stat_name: main, sub_stat_name_1: '보스 데미지 증가', sub_stat_name_2: '마력 증가', main_stat_level: a, sub_stat_level_1: b, sub_stat_level_2: c, stat_grade: grade }];
const hexamatrixStat = { date: null, character_class: '아크메이지(불,독)', character_hexa_stat_core: statCore('크리티컬 데미지 증가', 8, 7, 5), character_hexa_stat_core_2: statCore('보스 데미지 증가', 6, 9, 5), character_hexa_stat_core_3: statCore('방어율 무시 증가', 4, 3, 3, 10), character_hexa_stat_core_4: [], preset_hexa_stat_core: [] };
const skill6 = { date: null, character_class: '아크메이지(불,독)', character_skill_grade: '6', character_skill: ['인페르날 베놈', 'HEXA 스킬 둘째', '플레임 스윕 VI', '플레임 헤이즈 VI', '미스트 이럽션 VI', '메테오 VI', '도트 퍼니셔 강화', '포이즌 노바 강화', '퓨리 오브 이프리트 강화', '포이즌 체인 강화', '솔 야누스 : 황혼'].map(skill_name => ({ skill_name, skill_level: 10, skill_icon: icon(`SK${skill_name.length}`), skill_description: '설명'.repeat(100) })) };

// 유니온: 판 22×20 을 다섯 칸 블록으로 채운 모양(가운데에서 바깥으로)
const TYPES = [['전사', '히어로'], ['마법사', '비숍'], ['궁수', '보우마스터'], ['도적', '나이트로드'], ['해적', '캡틴'], ['메이플 M 캐릭터', '메이플 M'], ['하이브리드', '제논']];
const blocks = Array.from({ length: 40 }, (_, i) => {
  const [block_type, block_class] = TYPES[i % TYPES.length], row = Math.floor(i / 4), col = i % 4;
  return { block_type, block_class, block_level: String(200 + i), block_control_point: { x: 0, y: 0 }, block_position: Array.from({ length: 5 }, (__, n) => ({ x: -10 + col * 5 + n, y: 5 - row })) };
});
const union = { date: null, union_level: 9123, union_grade: '그랜드 마스터 유니온 5', union_artifact_level: 58, union_artifact_exp: 100, union_artifact_point: null };
const unionRaider = {
  date: null, union_raider_stat: ['INT 100 증가'], union_state_stat: [], union_max_point: 200, use_preset_no: 1,
  union_occupied_stat: ['보스 몬스터 공격 시 데미지 40% 증가', '크리티컬 데미지 20.00% 증가', '방어율 무시 40% 증가', '버프 지속시간 40% 증가', '획득 경험치 10.00% 증가', 'INT 75 증가', '마력 15 증가'],
  union_inner_stat: ['유니온 INT', '유니온 마력', '유니온 LUK', '유니온 STR', '유니온 DEX', '유니온 HP', '유니온 MP', '유니온 공격력'].map((stat_field_effect, i) => ({ stat_field_id: String(i), stat_field_effect })), union_block: blocks,
};
const unionChampion = { date: null, union_champion: [['SSS', '비숍'], ['SS', '나이트로드'], ['S', '보우마스터'], ['A', '캡틴']].map(([champion_grade, champion_class], i) => ({ champion_name: `부캐${i}`, champion_slot: i + 1, champion_grade, champion_class, champion_badge_info: [] })), champion_badge_total_info: [] };
const ranking = { ranking: [{ date: '2026-12-31', ranking: 1234, character_name: '단풍잎수집가', world_name: '스카니아', class_name: '마법사', sub_class_name: '아크메이지(불,독)', character_level: 285 }] };

const RESPONSES = {
  id: { ocid: 'OCID-SECRET' }, 'character/basic': basic(), 'character/stat': stat(), 'character/popularity': { date: null, popularity: 1234 },
  'character/dojang': { date: null, character_class: '아크메이지(불,독)', world_name: '스카니아', dojang_best_floor: 72, date_dojang_record: '2026-12-21T00:00+09:00', dojang_best_time: 754 },
  'character/hyper-stat': hyperStat, 'character/ability': ability, 'character/item-equipment': gear(), 'character/set-effect': setEffect, 'character/symbol-equipment': symbolEquipment, 'character/hexamatrix': hexamatrix,
  'character/hexamatrix-stat': hexamatrixStat, 'character/skill': skill6, 'user/union': union, 'user/union-raider': unionRaider, 'user/union-champion': unionChampion, 'ranking/overall': ranking,
};

module.exports = { RESPONSES, LOOK, icon, basic, stat, gear, item, ITEMS };
