// DB파일.js — DB/ 에 어떤 저장 파일이 있는지와, 밖에서 가져온 파일을 써도 되는지 보는 곳.
// /관리 → DB 관리(받기·갈아끼우기)와 새 서버 점검(scripts/점검.js)이 같이 쓴다.
// 이 모듈은 다른 핸들러를 require 하지 않는다.

const zlib = require('zlib');

// 메뉴에 보일 이름(보이는 순서)
const LABELS = {
  'levels.json': '레벨 · XP',
  'tier.json': '티어',
  'N-M.json': '진행 중인 내전 · 모집',
  'match-recovery.json': '삭제한 내전 · 모집 기록',
  'riot-accounts.json': '전적 — 연결한 계정',
  'riot-matches.json': '전적 — 받아 둔 경기',
  'riot-owners.json': '전적 — 이미지 띄운 사람',
  'duel.json': '전적 — 대결로 XP를 받은 기록',
  'raid.json': '레이드 일정 · 진행 상태',
  'hacktool.json': '해킹 툴 보유량',
  'gateway.json': '블랙월 게이트웨이 보유량',
  'reroll.json': '역린 보유량',
  'roulette.json': '룰렛 플레이 기록',
  'botmatch-xp.json': '봇전 하루 보상 누적',
  'weekly.json': '주간 결산 기록',
  'xp-state.json': 'XP 스위치 · 지급 정지',
  'quiz.json': '퀴즈(정답 포함)',
  'patchnote.json': '소식 — 이미 알린 글',
  'dm-pref.json': 'DM 알림을 끈 유저',
  'panels.json': '게시한 패널 위치',
  'cobblemon_panels.json': '코블몬 패널 위치',
  'realm_roster.json': '렐름 승인 명단',
  'voiceRooms.json': '임시 음성채널',
  'test.tier.json': '티어(테스트 인원)',
};
const LISTS = new Set(['N-M.json', 'match-recovery.json', 'voiceRooms.json']); // [ ] 로 저장하는 파일. 나머지는 { }
const UNZIP_MAX = 200 * 1024 * 1024;

// 받은 파일 이름 → 원래 이름. 내려받을 때 붙은 번호("levels (1).json", 디스코드에 올리면 "levels_1.json")와 .gz 를 뗀다. 모르는 파일이면 null
function knownName(name) {
  const plain = name.replace(/\s*(\(\d+\))?\.gz$/, '');
  return [plain, plain.replace(/[\s_]*\(?\d+\)?\.json$/, '.json')].find(n => Object.hasOwn(LABELS, n)) ?? null;
}

// 파일 내용이 그 이름의 저장 파일로 쓸 만한지: { data(저장할 내용) } 또는 못 쓰는 이유 { error }
function checkFile(name, raw) {
  try {
    let data = raw[0] === 0x1f && raw[1] === 0x8b ? zlib.gunzipSync(raw, { maxOutputLength: UNZIP_MAX }) : raw;
    if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) data = data.subarray(3); // 메모장이 붙이는 BOM
    const value = JSON.parse(data.toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value) !== LISTS.has(name)) return { error: '이 파일의 모양이 아니에요(다른 파일이거나 잘못 고침)' };
    return { data };
  } catch (err) {
    return { error: err instanceof SyntaxError ? `JSON이 깨졌어요(${err.message.slice(0, 80)})` : `압축을 풀지 못했어요(${err.code ?? err.message})` };
  }
}

module.exports = { LABELS, knownName, checkFile };
