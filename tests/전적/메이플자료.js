// 메이플자료.js — 메이플 전적 테스트와 카드 화면이 같이 쓰는 가짜 넥슨 응답과 가짜 도트 그림. 칸 이름과 모양은 공식 문서(openapi.nexon.com)를 따랐다.
const fs = require('fs');
const path = require('path');
const { encodePng } = require('../../handlers/전적/아이콘');

const url = name => `https://open.api.nexon.com/static/maplestory/${name}`;
const L = '레전드리', U = '유니크', E = '에픽', R = '레어';
const item = ([slot, stars, grade, more]) => ({ item_equipment_slot: slot, item_name: `${slot} 이름`, item_icon: url(`item/icon/${encodeURIComponent(slot)}`), starforce: String(stars), potential_option_grade: grade, additional_potential_option_grade: more });
const ITEMS = [
  ['반지1', 0, null, null], ['반지2', 22, L, U], ['반지3', 22, L, E], ['반지4', 17, U, E], ['포켓 아이템', 0, null, null], ['펜던트', 22, L, E], ['펜던트2', 22, L, U], ['무기', 22, L, L], ['벨트', 22, L, U], ['모자', 22, L, U],
  ['얼굴장식', 22, L, U], ['눈장식', 22, L, E], ['상의', 22, L, U], ['하의', 22, L, U], ['신발', 22, U, R], ['귀고리', 22, L, E], ['어깨장식', 22, U, R], ['장갑', 22, L, U], ['훈장', 0, null, null], ['보조무기', 0, L, U],
  ['엠블렘', 0, L, U], ['망토', 22, U, E], ['기계 심장', 22, L, U], ['뱃지', 0, null, null],
];
const STATS = { STR: '4123', DEX: '3988', INT: '68123', LUK: '6123', 공격력: '3210', 마력: '7451', 전투력: '128451236', '보스 몬스터 데미지': '412.00', '방어율 무시': '95.12', '최종 데미지': '85.40', '크리티컬 데미지': '98.35', 스타포스: '412', 아케인포스: '1350', 어센틱포스: '560' };
const CORES = [
  ['포이즌 노바 강화', '강화 코어', 30], ['인페르날 베놈', '스킬 코어', 30], ['솔 야누스', '공용 코어', 8, '솔 야누스 : 황혼'], ['플레임 스윕 VI/플레임 헤이즈 VI', '마스터리 코어', 27], ['두 번째 HEXA 스킬', '스킬 코어', 12], ['미스트 이럽션 VI', '마스터리 코어', 20],
  ['메테오 VI', '마스터리 코어', 15], ['이그나이트 VI', '마스터리 코어', 9], ['도트 퍼니셔 강화', '강화 코어', 20], ['퓨리 오브 이프리트 강화', '강화 코어', 14], ['포이즌 체인 강화', '강화 코어', 11],
];
const RESPONSES = {
  id: { ocid: 'OCID-SECRET' },
  'character/basic': { date: null, character_name: '단풍잎수집가', world_name: '스카니아', character_class: '아크메이지(불,독)', character_level: 285, character_exp_rate: '45.231', character_guild_name: '리본', character_image: url('character/look/LOOK') },
  'character/stat': { final_stat: Object.entries(STATS).map(([stat_name, stat_value]) => ({ stat_name, stat_value })) },
  'character/popularity': { popularity: 1234 },
  'character/dojang': { dojang_best_floor: 72 },
  'character/ability': { ability_info: [[L, '보스 몬스터 공격 시 데미지 20% 증가'], [U, '스킬 사용 시 10% 확률로 재사용 대기시간이 미적용'], [E, '패시브 스킬 레벨이 1 증가']].map(([ability_grade, ability_value]) => ({ ability_grade, ability_value })) },
  'character/item-equipment': { item_equipment: ITEMS.map(item) },
  'character/set-effect': { set_effect: [['아케인셰이드 세트(마법사)', 4], ['에테르넬 세트(마법사)', 3], ['칠흑의 보스 세트', 7], ['여명의 보스 세트', 2], ['다섯째 세트', 1]].map(([set_name, total_set_count]) => ({ set_name, total_set_count })) },
  'character/hexamatrix': { character_hexa_core_equipment: CORES.map(([hexa_core_name, hexa_core_type, hexa_core_level, skill]) => ({ hexa_core_name, hexa_core_type, hexa_core_level, linked_skill: skill ? [{ hexa_skill_id: skill }] : [] })) },
  'character/skill': { character_skill: CORES.map(([name, , , skill], i) => ({ skill_name: skill ?? name.split('/').at(-1), skill_icon: url(`skill/icon/SKILL${i}`) })) },
  'user/union': { union_level: 9123 },
  'user/union-champion': { union_champion: ['버섯사냥꾼', '하늘다람쥐', '단풍잎수집가'].map(champion_name => ({ champion_name })) },
};

const AVATAR = 'https://avatar.maplestory.nexon.com/Character/180/LOOK.png';
// 공식 랭킹 페이지의 한 줄. place·change 에는 글자나 그림 태그
const row = (name, place = '2,938', change = '-44') => `<tr class=""><td><p>${place}</p><p class="flu"><img src="https://x/round.png" alt="" />${change}</p></td><td><span><img src="${AVATAR}"></span><dl><dt><a href="#">${name}</a></dt><dd>아크메이지(불,독)</dd></dl></td><td>Lv.285</td><td>1,234</td></tr>`;
const page = (...rows) => `<table><thead><tr><th>순위</th><th>캐릭터 정보</th></tr></thead><tbody>${rows.join('\n')}</tbody></table>`;

// 가짜 도트 그림 파일(dir 에 만든다): sprite 는 버섯 모양 캐릭터, tile(n) 은 색이 다른 아이템
const SHAPE = ['...oooo...', '..oyoooo..', '.ooooyyoo.', 'oyooooyooo', 'oooooooooo', '.wwwwwwww.', '..wkwwkw..', '..wwwwww..', '..wwkkww..', '...wwww...'];
const PAINT = { o: [240, 140, 20], y: [255, 215, 70], w: [252, 236, 214], k: [90, 56, 34] };
function draw(file, dir, w, h, colorAt) {
  const data = Buffer.alloc(w * h * 4), to = path.join(dir, file);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = colorAt(x, y); if (c) data.set([...c, 255], (y * w + x) * 4); }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(to, encodePng(data, w, h));
  return to;
}
const sprite = dir => draw('sprite.png', dir, 180, 180, (x, y) => PAINT[SHAPE[Math.floor((y - 80) / 6)]?.[Math.floor((x - 60) / 6)]]);
const tile = (dir, n) => draw(`tile${n}.png`, dir, 34, 34, (x, y) => (Math.min(x, y, 33 - x, 33 - y) < 3 ? null : [90 + n * 67 % 150, 90 + n * 41 % 150, 90 + n * 97 % 150].map(v => ((x >> 2) + (y >> 2)) % 2 ? v : v * 0.75)));

module.exports = { RESPONSES, AVATAR, row, page, sprite, tile };
