// 새 서버 점검 테스트: node tests/점검테스트.js
// 외부 접속은 전부 가짜로 바꾼다. env 의 값(토큰·키)은 어떤 경우에도 화면에 나오면 안 된다.
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), assert = require('assert');
const { check } = require('../scripts/점검');
const { createOwClient } = require('../handlers/전적/오버API');
const { GUILD_ID } = require('../config');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'checktest-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));

const ENV = 'TOKEN=비밀토큰\nRIOT_API_KEY=비밀라\nHENRIK_API_KEY=비밀헨\nER_API_KEY=비밀이\nKRDICT_API_KEY=비밀기\nSTDICT_API_KEY=비밀표\n';
const GOOD = { env: ENV, 'DB/levels.json': `{"${GUILD_ID}":{"1":{"xp":5},"2":{"xp":6}}}`, 'DB/tier.json': '{}', 'DB/N-M.json': '[]' };
// 주소에 글자가 들어 있으면 그 응답을 준다. 없으면 200 빈 응답
const web = (over = {}) => async (url) => {
  const hit = Object.entries({ '/users/@me/guilds': JSON.stringify([{ id: GUILD_ID }]), '/users/@me': '{"username":"아케이드"}', 'krdict': '<total>1</total>', 'stdict': '<total>1</total>', ...over })
    .filter(([k]) => String(url).includes(k)).sort((a, b) => b[0].length - a[0].length)[0]?.[1];
  if (hit instanceof Error) throw hit;
  if (typeof hit === 'number') return new Response('', { status: hit });
  return new Response(hit ?? '');
};
let n = 0;
async function run(files, { fetch = web(), sources = [], isNew = false } = {}) {
  const dir = path.join(tmp, String(n++));
  for (const [f, v] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), v); }
  const out = await check({ dir, fetch, sources, isNew });
  const text = out.map(r => `${r.level} ${r.text}`).join('\n');
  assert.doesNotMatch(text, /비밀/, `비밀값이 나옴: ${text}`);
  return { dir, text, fails: out.filter(r => r.level === 'fail').map(r => r.text), warns: out.filter(r => r.level === 'warn').map(r => r.text), db: () => fs.readdirSync(path.join(dir, 'DB')).sort(), read: f => fs.readFileSync(path.join(dir, 'DB', f), 'utf8') };
}
const only = (list, re) => assert.ok(list.length === 1 && re.test(list[0]), JSON.stringify(list));

const tests = {
  async '모두 정상이면 멈출 것이 없고, 옮겨 온 인원수를 알려 준다'() {
    const r = await run(GOOD);
    assert.deepStrictEqual([r.fails, r.warns.filter(w => !/없는 파일/.test(w))], [[], []], r.text);
    assert.match(r.text, /2명/);
    assert.match(r.text, /아케이드/);
  },
  async '내려받은 그대로 올린 파일을 정리한다(번호·gz·섞인 로그)'() {
    const { 'DB/levels.json': levels, ...rest } = GOOD;
    const r = await run({ ...rest, 'DB/levels (1).json': levels, 'DB/riot-matches.json.gz': zlib.gzipSync('{"p":{}}'), 'DB/2026-12-31.json': '[1]', 'DB/log/2026-12-30.json': '[2]', 'DB/2026-12-29.json.gz': zlib.gzipSync('[3]') });
    assert.deepStrictEqual(r.fails, [], r.text);
    assert.deepStrictEqual(r.db(), ['N-M.json', 'levels.json', 'log', 'riot-matches.json', 'tier.json']);
    assert.deepStrictEqual([r.read('levels.json'), r.read('riot-matches.json'), r.read('log/2026-12-31.json'), r.read('log/2026-12-30.json'), r.read('log/2026-12-29.json')], [levels, '{"p":{}}', '[1]', '[2]', '[3]']);
  },
  async '어느 것이 맞는지 알 수 없는 파일은 건드리지 않고 멈춘다'() {
    const r = await run({ ...GOOD, 'DB/levels (1).json': '{}' });
    only(r.fails, /levels\.json.*levels \(1\)\.json/);
    assert.deepStrictEqual(r.db(), ['N-M.json', 'levels (1).json', 'levels.json', 'tier.json']);
  },
  async '깨진 파일, 한 겹 더 들어간 폴더, 빠진 레벨 파일이면 멈춘다'() {
    only((await run({ ...GOOD, 'DB/tier.json': '{"a":' })).fails, /tier\.json.*깨졌/);
    only((await run({ ...GOOD, 'DB/DB/levels.json': '{}' })).fails, /DB\/DB/);
    const { 'DB/levels.json': _, ...rest } = GOOD;
    only((await run(rest)).fails, /levels\.json/);
    assert.deepStrictEqual((await run({ env: ENV }, { isNew: true })).fails, []); // 데이터 없이 새로 시작
  },
  async '모르는 파일은 알려만 준다'() {
    const r = await run({ ...GOOD, 'DB/이상한것.json': '{}' });
    assert.ok(!r.fails.length && r.warns.some(w => /이상한것\.json/.test(w)), r.text);
  },
  async '토큰이 없거나 틀리거나, 서버에 봇이 없거나, 디스코드에 접속할 수 없으면 멈춘다'() {
    only((await run({ ...GOOD, env: ENV.replace('TOKEN=비밀토큰\n', '') })).fails, /TOKEN/);
    only((await run(GOOD, { fetch: web({ '/users/@me': 401, '/users/@me/guilds': 401 }) })).fails, /토큰/);
    only((await run(GOOD, { fetch: web({ '/users/@me/guilds': '[]' }) })).fails, /서버/);
    only((await run(GOOD, { fetch: web({ 'discord.com': Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }), '/users/@me': new Error('x'), '/users/@me/guilds': new Error('x') }) })).fails, /디스코드/);
  },
  async '키가 없거나 거부되거나, 소식 사이트를 못 읽으면 어떤 기능이 안 되는지 알려 준다(멈추지는 않는다)'() {
    let r = await run({ ...GOOD, env: 'TOKEN=비밀토큰\n' });
    assert.ok(!r.fails.length && ['RIOT_API_KEY', 'HENRIK_API_KEY', 'ER_API_KEY', 'KRDICT_API_KEY', 'STDICT_API_KEY'].every(k => r.warns.some(w => w.includes(k))), r.text);
    r = await run(GOOD, { fetch: web({ 'kr.api.riotgames.com': 403, 'stdict': '<error_code>020</error_code>' }) });
    assert.ok(!r.fails.length && r.warns.some(w => /RIOT_API_KEY.*403/.test(w)) && r.warns.some(w => /STDICT_API_KEY/.test(w)), r.text);
    r = await run(GOOD, { fetch: web({ 'henrikdev': Object.assign(new Error('fetch failed https://x?key=비밀헨'), { cause: { code: 'ECONNRESET' } }) }) });
    assert.ok(r.warns.some(w => /ECONNRESET/.test(w)), r.text);
    r = await run(GOOD, { sources: [{ name: '오버워치', kind: 'patch', load: async () => { throw new Error('HTTP 403 (https://overwatch.nexon.com/news)'); } }, { name: '배틀그라운드', kind: 'patch', load: async () => [] }, { name: '발로란트', kind: 'maintenance', allowEmpty: true, load: async ({ seeded }) => (seeded ? null : []) }] });
    assert.ok(!r.fails.length && r.warns.some(w => /오버워치 패치노트.*403/.test(w)) && r.warns.some(w => /배틀그라운드/.test(w)) && !r.warns.some(w => /발로란트/.test(w)), r.text);
  },
  async '응답은 왔지만 막힌 전적 사이트를 정상이라고 하지 않는다'() {
    const r = await run(GOOD, { fetch: web({ 'overfast-api': 403, 'er.dakgg.io': 503 }) });
    assert.ok(!r.fails.length && r.warns.some(w => /오버워치 전적\(스팀\).*403/.test(w)) && r.warns.some(w => /이터널 리턴 전적 그림.*503/.test(w)), r.text);
    assert.doesNotMatch(r.text, /ok (오버워치 전적\(스팀\)|이터널 리턴 전적 그림)/);
  },
  // 넥슨은 User-Agent 에 따라 막거나 통과시킨다: 점검이 봇과 다른 요청을 보내면 결과가 실제와 달라진다
  async '넥슨 전적은 봇이 보내는 것과 같은 요청으로 확인한다'() {
    const record = (list, reply) => async (url, opt) => { if (String(url).includes('overwatch-api.nexon.com')) list.push({ path: new URL(url).pathname, headers: opt.headers }); return reply(url); };
    const bot = [], checked = [];
    await createOwClient({ limiter: { schedule: fn => fn() }, fetchFn: record(bot, async () => new Response('{"status":"success","data":[]}')) }).findNexon({ name: 'test', tag: '1234' });
    await run(GOOD, { fetch: record(checked, web()) });
    assert.strictEqual(bot.length, 1);
    assert.deepStrictEqual(checked, bot);
  },
};

(async () => {
  let bad = 0;
  for (const [name, fn] of Object.entries(tests)) {
    try { await fn(); console.log(`✅ ${name}`); } catch (err) { bad++; console.log(`❌ ${name}\n`, err); }
  }
  process.exit(bad ? 1 : 0);
})();
