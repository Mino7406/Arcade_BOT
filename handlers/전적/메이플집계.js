// 메이플집계.js — 넥슨이 준 캐릭터 정보(메이플API.js 가 줄인 모양)를 화면에 쓸 숫자와 글자로 바꾼다(순수 함수).
const { kstDateString } = require('../공통/시간');

const DAY_MS = 24 * 60 * 60 * 1000, HOUR_MS = 60 * 60 * 1000;
const comma = n => Math.round(n).toLocaleString('en-US');

// ── 큰 수 ── 게임처럼 만 단위로 끊어 앞의 두 단위만: 123456789 → "1억 2,345만"
const UNITS = [[1e16, '경'], [1e12, '조'], [1e8, '억'], [1e4, '만']];
function krNum(n) {
  const i = UNITS.findIndex(([size]) => n >= size);
  if (i < 0) return comma(n);
  const [size, name] = UNITS[i], next = UNITS[i + 1], rest = next ? Math.floor(n % size / next[0]) : 0;
  return `${comma(Math.floor(n / size))}${name}${rest ? ` ${comma(rest)}${next[1]}` : ''}`;
}
// 좁은 칸에: 1억이 넘으면 "1.23억", 아니면 "6,512만"
const shortNum = n => (n >= 1e8 ? `${(Math.floor(n / 1e6) / 100).toFixed(2)}억` : krNum(n));

// ── 날짜 ── 하루치 기록은 다음 날 새벽 2시부터, 오늘 랭킹은 아침 9시 30분쯤부터 나온다
const lastDay = now => kstDateString(now - 2 * HOUR_MS - DAY_MS);
const rankDay = now => kstDateString(now - 10 * HOUR_MS);
const daysBefore = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);

// ── 주스탯 ── 제논은 셋을 함께 쓰고 데몬어벤져는 HP 를 쓴다. 나머지는 가장 높은 것
const STATS = ['STR', 'DEX', 'INT', 'LUK'];
function mainStats(stat, job) {
  if (job === '제논') return ['STR', 'DEX', 'LUK'];
  if (job === '데몬어벤져') return ['HP'];
  return [STATS.reduce((a, b) => ((stat[b] ?? 0) > (stat[a] ?? 0) ? b : a))];
}
const attackOf = main => (main[0] === 'INT' ? '마력' : '공격력');

// ── 잠재능력 ── 세 줄을 종류별로 더해 중요한 것부터: ['마력 24%', '보공 40%']. 이 캐릭터에게 쓸모없는 줄(다른 스탯 등)은 뺀다.
const LINE = /^(.+?)\s*:?\s*[+-](\d+)\s*(%|초)?/; // "STR +12%", "스킬 재사용 대기시간 -2초"
const KINDS = [ // [화면에 쓰는 이름, 줄에 적힌 이름]
  ['보공', /^보스 몬스터/], ['크뎀', /^크리티컬 데미지/], ['쿨감', /재사용 대기시간/], ['드롭', /^아이템 드롭/], ['메소', /^메소 획득/], ['방무', /방어율 무시/],
];
const ORDER = ['공마%', '보공', '크뎀', '쿨감', '주스탯%', '드롭', '메소', '방무', '공마', '주스탯'];
function potential(lines, main) {
  const attack = attackOf(main), sum = {};
  const isMain = name => (main.length > 1 ? name === '올스탯' : main[0] === 'HP' ? name === '최대 HP' : name === main[0] || name === '올스탯');
  for (const line of lines) {
    const m = LINE.exec(line);
    if (!m) continue;
    const [, name, value, unit] = m, key = isMain(name) ? '주스탯' : name === attack ? '공마' : null;
    const kind = key ? key + (unit === '%' ? '%' : '') : KINDS.find(([, re]) => re.test(name))?.[0];
    if (kind) sum[kind] = (sum[kind] ?? 0) + Number(value);
  }
  const stat = main.length > 1 ? '올스탯' : main[0], label = { '공마%': attack, 공마: attack, '주스탯%': stat, 주스탯: stat };
  return ORDER.filter(k => sum[k]).map(k => `${label[k] ?? k} ${k === '쿨감' ? `${sum[k]}초` : k === '공마' || k === '주스탯' ? `+${sum[k]}` : `${sum[k]}%`}`);
}

// ── 장비 ── 화면에 놓는 순서(위에서 아래로 여덟 칸씩 세 줄)
const SLOTS = ['무기', '보조무기', '엠블렘', '모자', '상의', '하의', '장갑', '신발', '망토', '어깨장식', '벨트', '얼굴장식', '눈장식', '귀고리', '펜던트', '펜던트2', '반지1', '반지2', '반지3', '반지4', '기계 심장', '포켓 아이템', '뱃지', '훈장'];
const GRADES = ['레전드리', '유니크', '에픽', '레어'];
function gearRows(items, main) {
  return items.filter(i => SLOTS.includes(i.slot)).sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot))
    .map(({ options, addOptions, ...i }) => ({ ...i, text: potential(options, main), addText: potential(addOptions, main) }));
}
function gearSummary(rows) {
  const count = grade => rows.filter(r => r.grade === grade).length;
  return { grades: GRADES.map(g => [g, count(g)]).filter(([, n]) => n), stars: rows.filter(r => r.star).map(r => r.star), over: star => rows.filter(r => r.star >= star).length };
}

// ── 심볼 ── 이름은 "아케인심볼 : 소멸의 여로" 꼴. 다 키우면 아케인 20, 어센틱 11
const symbolRows = list => list.map(({ name, level, icon }) => {
  const [kind, area = kind] = String(name).split(/\s*:\s*/), arcane = kind.startsWith('아케인');
  return { area, arcane, level, icon, max: level >= (arcane ? 20 : 11) };
});

// ── 긴 설명 줄이기 ── "보스 몬스터 공격 시 데미지 20% 증가" → "보스 데미지 20%"
const SHORT = [
  [/보스 몬스터 공격 시 데미지/, '보스 데미지'], [/일반 몬스터 공격 시 데미지/, '일반 몬스터 데미지'], [/상태 이상에 걸린 대상 공격 시 데미지/, '상태이상 추가 데미지'], [/스킬 사용 시 (\d+%) 확률로 재사용 대기시간이 미적용/, '재사용 미적용 $1'],
  [/버프 스킬의 지속 시간/, '버프 지속시간'], [/다수 공격 스킬의 공격 대상/, '다수 공격 대상'], [/ \(액티브 혼합형은 적용 안 됨\)/, ''], [/(\d)\.0+%/, '$1%'], [/ (증가|상승)$/, ''],
];
const shorten = text => SHORT.reduce((s, [re, to]) => s.replace(re, to), String(text));

// 세트 효과: 두 개부터 효과가 있다. 많이 맞춘 것부터, 이름은 "에테르넬 세트(해적)" → "에테르넬"
const setRows = list => list.filter(s => s.count >= 2).sort((a, b) => b.count - a.count).map(s => ({ name: s.name.replace(/\s*세트.*$/, ''), count: s.count }));

// ── HEXA 코어 ── 그림은 6차 스킬에서 이름으로 찾는다. 이름이 다르면(마스터리 코어 등) 코어에 이어진 스킬로 찾는다
const CORE_TYPES = ['스킬 코어', '마스터리 코어', '강화 코어', '공용 코어'];
const CORE_MAX = 30;
const typeOrder = c => (CORE_TYPES.includes(c.type) ? CORE_TYPES.indexOf(c.type) : CORE_TYPES.length);
function hexaRows(cores, skills) {
  const icons = new Map(skills.map(s => [s.name, s.icon]));
  return cores.map(({ skills: linked, ...c }) => ({ ...c, icon: [c.name, ...linked].map(n => icons.get(n)).find(Boolean) ?? null })).sort((a, b) => typeOrder(a) - typeOrder(b));
}

// ── 성장 ── points: 날마다의 { date, level, rate }(기록이 없는 날은 date 만), 오래된 것부터. 마지막은 지금
// 레벨과 경험치 %를 이어 붙인 값의 차이를 하루에 번 경험치로 본다(1 이 한 레벨).
const place = p => p.level + p.rate / 100;
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
function growth(points) {
  const days = [];
  let before = points[0];
  for (const p of points.slice(1)) {
    const date = new Date(`${p.date}T00:00:00Z`), here = p.level ? p : before;
    days.push({ date: `${date.getUTCMonth() + 1}/${date.getUTCDate()}`, dow: DOW[date.getUTCDay()], level: here?.level ?? null, rate: here?.rate ?? null, gain: before?.level && p.level ? Math.max(0, place(p) - place(before)) : 0, up: before?.level && p.level ? Math.max(0, p.level - before.level) : 0 });
    before = here;
  }
  const last = points.at(-1), total = days.reduce((n, d) => n + d.gain, 0), perDay = days.length ? total / days.length : 0;
  return { days, total, perDay, best: days.reduce((a, d) => (d.gain > (a?.gain ?? 0) ? d : a), null), left: perDay > 0 ? Math.ceil((1 - last.rate / 100) / perDay) : null };
}

module.exports = { krNum, shortNum, comma, lastDay, rankDay, daysBefore, mainStats, attackOf, potential, gearRows, gearSummary, symbolRows, shorten, setRows, hexaRows, growth, GRADES, CORE_MAX, SLOTS };
