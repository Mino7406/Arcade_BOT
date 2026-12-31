// 새 서버 점검: node scripts/점검.js
// deploy/install.sh 가 봇을 켜기 전에 돌린다. 옮겨 온 env·DB 파일과 이 서버의 외부 접속을 확인해, 켠 뒤에야 알게 될 문제를 먼저 보여 준다.
// 디스코드에는 읽기 요청만 보내고 로그인(게이트웨이 접속)은 하지 않으므로 다른 서버에서 같은 봇이 켜져 있어도 된다.
// ❌ 가 하나라도 있으면 종료 코드 1. ⚠️ 는 그 기능만 안 되는 것이라 봇은 켤 수 있다. 토큰·키 값은 찍지 않는다.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { GUILD_ID } = require('../config');
const { LABELS, knownName, checkFile } = require('../handlers/공통/DB파일');
const { HEADERS: OW_HEADERS } = require('../handlers/전적/오버API');

const LOG_FILE = /^\d{4}-\d{2}-\d{2}(_\d+)?\.json$/;
const isGzip = (data) => data[0] === 0x1f && data[1] === 0x8b;
const reason = (err) => err?.name === 'TimeoutError' ? '응답 시간 초과' : err?.cause?.code ?? '접속 실패';

// ── env ──
// 키마다: 없을 때 안 되는 기능, 키가 받아들여지는지 볼 주소. bad(본문): HTTP 200 이어도 거부된 응답인지
const KEYS = {
  RIOT_API_KEY: { what: '롤 전적', url: () => 'https://kr.api.riotgames.com/lol/status/v4/platform-data', header: 'X-Riot-Token' },
  HENRIK_API_KEY: { what: '발로란트 전적', url: () => 'https://api.henrikdev.xyz/valorant/v1/status/kr', header: 'Authorization' },
  ER_API_KEY: { what: '이터널 리턴 전적', url: () => 'https://open-api.bser.io/v2/data/Season', header: 'x-api-key', bad: b => /"code":\s*40[13]\b/.test(b) },
  KRDICT_API_KEY: { what: '끝말잇기 · 퀴즈(기초사전)', url: k => `https://krdict.korean.go.kr/api/search?key=${k}&q=${encodeURIComponent('사과')}`, bad: b => !b.includes('<total>') },
  STDICT_API_KEY: { what: '끝말잇기(표준국어대사전)', url: k => `https://stdict.korean.go.kr/api/search.do?key=${k}&q=${encodeURIComponent('사과')}&req_type=xml`, bad: b => !b.includes('<total>') },
};
// 키 없이 읽는 곳. 넥슨은 User-Agent 에 따라 403 을 주므로 봇이 쓰는 헤더와 주소 그대로 부른다
const SITES = [
  { what: '롤 전적 그림', url: 'https://ddragon.leagueoflegends.com/api/versions.json' },
  { what: '발로란트 전적 그림', url: 'https://valorant-api.com/v1/version' },
  { what: '오버워치 전적(넥슨)', url: 'https://overwatch-api.nexon.com/Profile/search?q=test', headers: OW_HEADERS },
  { what: '오버워치 전적(스팀)', url: 'https://overfast-api.tekrop.fr/heroes?locale=ko-kr', headers: OW_HEADERS },
  { what: '이터널 리턴 전적 그림', url: 'https://er.dakgg.io/api/v1/data/tiers?hl=ko' },
];

// ── DB: 내려받은 그대로 올려도 되게 이름·압축을 정리하고 내용을 확인한다 ──
function checkDb(dbDir, isNew, add) {
  const names = fs.existsSync(dbDir) ? fs.readdirSync(dbDir, { withFileTypes: true }) : [];
  if (names.some(e => e.isDirectory() && e.name === 'DB')) return add('fail', 'DB/DB 폴더가 있어요. 한 겹 더 들어갔으니 안의 파일을 DB/ 로 옮겨 주세요');
  const unknown = [];
  let good = 0;
  for (const { name } of names.filter(e => e.isFile() && !e.name.startsWith('.'))) {
    const file = path.join(dbDir, name);
    const plain = name.replace(/\.gz$/, '');
    if (LOG_FILE.test(plain)) { // 로그를 데이터 파일과 같은 폴더에 받아 둔 경우
      try {
        const data = fs.readFileSync(file);
        const text = isGzip(data) ? zlib.gunzipSync(data) : data;
        fs.mkdirSync(path.join(dbDir, 'log'), { recursive: true });
        fs.writeFileSync(path.join(dbDir, 'log', plain), text);
        fs.rmSync(file);
      } catch (err) { add('warn', `로그 ${name} 을 정리하지 못했어요(${err.code ?? err.message})`); }
      continue;
    }
    const known = knownName(name);
    if (!known) { if (/\.(json|gz)$/.test(name) && name !== 'heartbeat.json') unknown.push(name); continue; }
    if (known !== name && names.some(e => e.name === known)) { add('fail', `DB/${known} 과 ${name} 이 둘 다 있어요. 맞는 것 하나만 남겨 주세요`); continue; }
    const raw = fs.readFileSync(file);
    const { data, error } = checkFile(known, raw);
    if (error) { add('fail', `DB/${name}: ${error}`); continue; }
    if (known !== name || data !== raw) {
      fs.writeFileSync(path.join(dbDir, known), data);
      if (known !== name) { fs.rmSync(file); add('ok', `DB/${name} → ${known} 으로 정리함`); }
    }
    good++;
  }
  const has = (name) => names.some(e => knownName(e.name) === name);
  if (!has('levels.json')) {
    if (!isNew) return add('fail', 'DB/levels.json 이 없어요. 이대로 켜면 레벨이 0부터 시작해요(데이터 없이 새로 시작하려면 NEW=1)');
  } else if (good) {
    let people = 0;
    try { people = Object.keys(JSON.parse(fs.readFileSync(path.join(dbDir, 'levels.json'), 'utf8'))[GUILD_ID] ?? {}).length; } catch { /* 위에서 알림 */ }
    add(people ? 'ok' : 'warn', `DB 파일 ${good}개 정상 · 본서버 레벨 기록 ${people}명`);
  }
  if (unknown.length) add('warn', `모르는 파일(봇이 쓰지 않음): ${unknown.join(', ')}`);
  const missing = Object.keys(LABELS).filter(n => !has(n));
  if (missing.length && !isNew) add('warn', `DB에 없는 파일: ${missing.join(', ')} — 옛 서버에도 없었다면 괜찮아요`);
}

async function checkDiscord(token, get, add) {
  const ask = async (url) => { const res = await get(`https://discord.com/api/v10${url}`, { Authorization: `Bot ${token}` }); return { res, body: res.ok ? await res.json() : null }; };
  try {
    const me = await ask('/users/@me');
    if (!me.res.ok) return add('fail', me.res.status === 401 ? '디스코드가 토큰을 거부했어요. env 의 TOKEN 을 확인해 주세요' : `디스코드 응답 오류(HTTP ${me.res.status})`);
    const guilds = await ask('/users/@me/guilds');
    if (!guilds.body?.some(g => g.id === GUILD_ID)) return add('fail', `${me.body.username} 봇이 본서버(${GUILD_ID})에 없어요. 다른 봇의 토큰인지 확인해 주세요`);
    add('ok', `디스코드 접속 정상 · 봇 ${me.body.username}`);
  } catch (err) {
    add('fail', `디스코드에 접속할 수 없어요(${reason(err)}). 서버의 인터넷 연결을 확인해 주세요`);
  }
}

// dir: env 와 DB/ 가 있는 폴더 · sources: 소식 출처(패치노트.js 의 GAMES) · 결과: [{ level: 'ok'|'warn'|'fail', text }]
async function check({ dir, fetch, sources, isNew = false }) {
  const out = [];
  const add = (level, text) => { out.push({ level, text }); };
  const get = (url, headers = {}) => fetch(url, { headers: { 'User-Agent': 'ArcadeBot/1.0', ...headers }, signal: AbortSignal.timeout(15_000) });
  const env = require('dotenv').parse(fs.readFileSync(path.join(dir, 'env'), 'utf8').replace(/^\uFEFF/, ''));

  checkDb(path.join(dir, 'DB'), isNew, add);
  if (!env.TOKEN) add('fail', 'env 에 TOKEN 이 없어요');
  await Promise.all([
    env.TOKEN && checkDiscord(env.TOKEN, get, add),
    ...Object.entries(KEYS).map(async ([key, { what, url, header, bad }]) => {
      if (!env[key]) return add('warn', `env 에 ${key} 가 없어요 — 안 되는 기능: ${what}`);
      try {
        const res = await get(url(encodeURIComponent(env[key])), header ? { [header]: env[key] } : {});
        const no = [401, 403].includes(res.status) || res.status >= 500 ? `HTTP ${res.status}` : bad?.(await res.text()) ? '거부됨' : null;
        add(no ? 'warn' : 'ok', no ? `${key} 확인 실패(${no}) — 안 될 수 있는 기능: ${what}` : `${what} 키 정상`);
      } catch (err) { add('warn', `${key} 확인 실패(${reason(err)}) — 안 될 수 있는 기능: ${what}`); }
    }),
    ...SITES.map(async ({ what, url, headers }) => {
      try {
        const res = await get(url, headers);
        add(res.ok ? 'ok' : 'warn', res.ok ? `${what} 접속 정상` : `${what} 접속 실패(HTTP ${res.status})`);
      } catch (err) { add('warn', `${what} 접속 실패(${reason(err)})`); }
    }),
    ...sources.map(async (s) => {
      const name = `소식 ${s.statusName ?? s.name} ${{ patch: '패치노트', maintenance: '점검 공지', coupon: '쿠폰', tip: '제보' }[s.kind] ?? ''}`.trim();
      try {
        const list = await s.load({ seeded: false }); // 처음 읽는 것처럼: 하나라도 못 읽으면 오류로 알려 준다
        if (!list.length && !s.allowEmpty) add('warn', `${name} 읽기 실패(목록이 비어 있음)`); else add('ok', `${name} 정상`);
      } catch (err) { add('warn', `${name} 읽기 실패(${err.message.slice(0, 150)})`); }
    }),
  ]);
  return out;
}

if (require.main === module) {
  const dir = path.join(__dirname, '..');
  check({ dir, fetch, sources: require('../handlers/관리/패치노트').GAMES, isNew: process.env.NEW === '1' }).then(out => {
    const icon = { ok: '✅', warn: '⚠️', fail: '❌' };
    for (const level of ['ok', 'warn', 'fail']) for (const r of out.filter(x => x.level === level)) console.log(`${icon[level]} ${r.text}`);
    process.exit(out.some(r => r.level === 'fail') ? 1 : 0);
  }, err => { console.error('❌ 점검을 끝내지 못함:', err.message); process.exit(1); });
}

module.exports = { check };
