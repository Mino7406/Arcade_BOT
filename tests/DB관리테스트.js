// /관리 → DB 관리 테스트: node tests/DB관리테스트.js
// DB/ 를 handlers 옆 폴더로 잡으므로 임시 폴더에 복사해 그 안에서 돌린다(진짜 DB/ 를 건드리지 않음).
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), assert = require('assert');
const repo = path.join(__dirname, '..');
process.env.NODE_PATH = path.join(repo, 'node_modules');
require('module').Module._initPaths();
const { MessageFlags } = require('discord.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dbtest-'));
for (const d of ['handlers', 'Monster', 'commands', 'forms']) fs.cpSync(path.join(repo, d), path.join(tmp, d), { recursive: true });
fs.mkdirSync(path.join(tmp, 'assets')); fs.symlinkSync(path.join(repo, 'assets', 'fonts'), path.join(tmp, 'assets', 'fonts'));
fs.copyFileSync(path.join(repo, 'config.js'), path.join(tmp, 'config.js'));
const DB = path.join(tmp, 'DB');
fs.mkdirSync(path.join(DB, 'log'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'env'), 'TOKEN=비밀');
const put = (name, value) => fs.writeFileSync(path.join(DB, name), typeof value === 'string' ? value : JSON.stringify(value));

const { OWNER_IDS, ADMIN_IDS } = require(path.join(tmp, 'config.js'));
const OWNER = OWNER_IDS[0];
const ADMIN = ADMIN_IDS.find(id => !OWNER_IDS.includes(id));
const store = require(path.join(tmp, 'handlers/공통/저장.js'));
const db = require(path.join(tmp, 'handlers/관리/DB관리.js'));
const home = require(path.join(tmp, 'handlers/관리/홈.js'));
const swap = require(path.join(tmp, 'handlers/공통/DB교체.js'));

const V2 = MessageFlags.IsComponentsV2, EPH = MessageFlags.Ephemeral;
const json = (p) => JSON.stringify(p.components.map(c => (c.toJSON ? c.toJSON() : c)));
function find(p, re) {
  const out = [];
  const walk = (c) => { if (!c || typeof c !== 'object') return; if (re.test(c.custom_id ?? '')) out.push(c); (c.components ?? []).forEach(walk); if (c.accessory) walk(c.accessory); };
  p.components.map(c => (c.toJSON ? c.toJSON() : c)).forEach(walk);
  return out;
}
function press({ user = OWNER, customId, values, uploads, attachmentSizeLimit = 10 * 1024 * 1024 }) {
  const got = { replies: [], panels: [], files: [], modals: [] };
  const it = {
    user: { id: user, username: 'u' }, member: { displayName: 'u' }, guildId: 'g1', channel: { name: 'c' }, customId, values, attachmentSizeLimit,
    isChatInputCommand: () => false,
    reply: async p => { got.replies.push(p); }, update: async p => { got.panels.push(p); }, deferUpdate: async () => { got.deferred = true; },
    editReply: async p => { got.panels.push(p); }, followUp: async p => { got.files.push(p); },
    showModal: async m => { got.modals.push(m.toJSON()); },
    fields: { getUploadedFiles: () => new Map((uploads ?? []).map((f, i) => [String(i), f])) },
  };
  return { it, got };
}
const names = (got) => got.files.flatMap(p => (p.files ?? []).map(f => f.name));
const body = (got, name) => got.files.flatMap(p => p.files ?? []).find(f => f.name === name).attachment;

// zip 풀기(목차를 따라가며): { 이름: 내용 }
function unzip(buf) {
  const out = {}, end = buf.length - 22;
  let at = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    const len = buf.readUInt16LE(at + 28), start = buf.readUInt32LE(at + 42), name = String(buf.subarray(at + 46, at + 46 + len));
    const from = start + 30 + buf.readUInt16LE(start + 26);
    out[name] = zlib.inflateRawSync(buf.subarray(from, from + buf.readUInt32LE(at + 20)));
    at += 46 + len;
  }
  return out;
}

(async () => {
  put('levels.json', { u1: { xp: 1 } }); put('tier.json', {}); put('N-M.json', []); put('heartbeat.json', {}); put('levels.json.tmp', '{'); put('새기능.json', {});
  for (let d = 1; d <= 30; d++) put(`log/2026-11-${String(d).padStart(2, '0')}.json`, [d]);

  // 홈: 버전 줄은 모두에게, DB 관리 버튼은 소유자에게만
  assert.match(json(home.buildAdminHome({ guildId: 'g1', viewerId: ADMIN })), /버전 /);
  assert.strictEqual(find(home.buildAdminHome({ guildId: 'g1', viewerId: ADMIN }), /^admin:db$/).length, 0);
  assert.strictEqual(find(home.buildAdminHome({ guildId: 'g1', viewerId: OWNER }), /^admin:db$/).length, 1);

  // 화면: 데이터 파일(생존 기록·임시 파일 제외), 모르는 파일도 이름으로 나옴, 로그는 최신부터 25개씩
  let { it, got } = press({ customId: 'admin:db' });
  await home.handleAdminButton(it);
  const panel = got.panels[0];
  assert.ok(panel.flags & V2);
  const [data] = find(panel, /^admin:db:data$/), [log] = find(panel, /^admin:db:log:0$/);
  assert.deepStrictEqual(data.options.map(o => o.value).sort(), ['N-M.json', 'levels.json', 'tier.json', '새기능.json'].sort());
  assert.strictEqual(data.max_values, 4);
  assert.strictEqual(log.options.length, 25);
  assert.strictEqual(log.options[0].value, '2026-11-30.json');
  assert.strictEqual(log.max_values, 10);
  ({ it, got } = press({ customId: 'admin:db:page:1' }));
  await home.handleAdminButton(it);
  assert.deepStrictEqual(find(got.panels[0], /^admin:db:log:1$/)[0].options.map(o => o.value).at(-1), '2026-11-01.json');

  // 받기: 직전에 저장하고, 나만 보이게, 파일 이름·내용 그대로
  let saved = 0;
  store.setSaveNow(() => { saved++; put('levels.json', { u1: { xp: 2 } }); });
  ({ it, got } = press({ customId: 'admin:db:data', values: ['levels.json', 'tier.json'] }));
  await db.handleDbSelect(it);
  assert.strictEqual(saved, 1);
  assert.deepStrictEqual(names(got), ['levels.json', 'tier.json']);
  assert.strictEqual(String(body(got, 'levels.json')), '{"u1":{"xp":2}}');
  assert.ok(got.files.every(p => p.flags & EPH), '나만 보이는 메시지가 아님');
  assert.ok(got.panels.length === 1 && got.panels[0].flags & V2, '메뉴가 새로 그려지지 않음');

  ({ it, got } = press({ customId: 'admin:db:log:0', values: ['2026-11-30.json'] }));
  await db.handleDbSelect(it);
  assert.deepStrictEqual(names(got), ['2026-11-30.json']);

  // 소유자가 아닌 관리자·일반 유저: 버튼도 메뉴도 막힘
  for (const user of [ADMIN, 'u9']) {
    for (const [customId, values] of [['admin:db'], ['admin:db:page:0'], ['admin:db:data', ['levels.json']], ['admin:db:log:0', ['2026-11-30.json']]]) {
      ({ it, got } = press({ user, customId, values }));
      await (values ? db.handleDbSelect(it) : home.handleAdminButton(it));
      assert.ok(got.replies.length === 1 && !got.files.length && !got.panels.length, `${user} ${customId} 가 막히지 않음`);
      assert.ok(got.replies[0].flags & EPH);
    }
  }

  // DB/ 밖의 파일은 읽지 않는다
  ({ it, got } = press({ customId: 'admin:db:data', values: ['../env', 'log/../../env', 'heartbeat.json'] }));
  await db.handleDbSelect(it);
  assert.deepStrictEqual(names(got), []);

  // 그사이 사라진 파일은 빼고 보내고 알려 준다
  fs.unlinkSync(path.join(DB, 'tier.json'));
  ({ it, got } = press({ customId: 'admin:db:data', values: ['levels.json', 'tier.json'] }));
  await db.handleDbSelect(it);
  assert.deepStrictEqual(names(got), ['levels.json']);
  assert.match(json(got.panels[0]), /tier\.json/);

  // 첨부 한도를 넘으면 압축해서, 압축해도 넘으면 못 보냈다고 알린다
  put('riot-matches.json', 'a'.repeat(5000));
  ({ it, got } = press({ customId: 'admin:db:data', values: ['riot-matches.json', 'levels.json'], attachmentSizeLimit: 1000 }));
  await db.handleDbSelect(it);
  assert.deepStrictEqual(names(got).sort(), ['levels.json', 'riot-matches.json.gz']);
  assert.strictEqual(String(zlib.gunzipSync(body(got, 'riot-matches.json.gz'))), 'a'.repeat(5000));
  put('riot-matches.json', require('crypto').randomBytes(5000).toString('hex'));
  ({ it, got } = press({ customId: 'admin:db:data', values: ['riot-matches.json', 'levels.json'], attachmentSizeLimit: 1000 }));
  await db.handleDbSelect(it);
  assert.deepStrictEqual(names(got), ['levels.json']);
  assert.match(json(got.panels[0]), /riot-matches\.json/);

  // 큰 파일은 한꺼번에 읽지 않고 메시지 하나 분량씩 읽어 보낸다(메모리가 튀지 않게)
  put('levels.json', 'a'.repeat(9e6)); put('tier.json', 'b'.repeat(9e6)); put('N-M.json', 'c'.repeat(9e6));
  store.setSaveNow(() => {});
  ({ it, got } = press({ customId: 'admin:db:data', values: ['levels.json', 'tier.json', 'N-M.json'] }));
  const followUp = it.followUp;
  it.followUp = async p => { await followUp(p); fs.rmSync(path.join(DB, 'N-M.json'), { force: true }); }; // 첫 메시지를 보낼 때 마지막 파일은 아직 읽지 않았다
  await db.handleDbSelect(it);
  assert.deepStrictEqual(got.files.map(p => p.files.map(f => f.name)), [['levels.json'], ['tier.json']]);
  assert.match(json(got.panels[0]), /N-M\.json/);
  put('levels.json', 'a'.repeat(3e6)); put('tier.json', 'b'.repeat(3e6)); put('N-M.json', 'c'.repeat(3e6));
  ({ it, got } = press({ customId: 'admin:db:data', values: ['levels.json', 'tier.json', 'N-M.json'] }));
  await db.handleDbSelect(it);
  assert.deepStrictEqual(got.files.map(p => p.files.length), [2, 1]);

  // 전부 받기: 데이터 파일 전부를 zip 하나로 보낸다(서버를 옮길 때). 소유자만.
  for (let i = 0; i < 20; i++) put(`x${String(i).padStart(2, '0')}.json`, [i]);
  for (const f of ['levels.json', 'tier.json', 'N-M.json', 'riot-matches.json']) put(f, {});
  let savedAll = 0;
  store.setSaveNow(() => { savedAll++; });
  ({ it, got } = press({ customId: 'admin:db:all' }));
  await home.handleAdminButton(it);
  const all = fs.readdirSync(DB).filter(f => f.endsWith('.json') && f !== 'heartbeat.json').sort();
  assert.ok(all.length > 20);
  assert.strictEqual(names(got).length, 1);
  assert.match(names(got)[0], /^DB-\d{4}-\d\d-\d\d\.zip$/);
  const unzipped = unzip(body(got, names(got)[0]));
  assert.deepStrictEqual(Object.keys(unzipped).sort(), all);
  for (const f of all) assert.ok(unzipped[f].equals(fs.readFileSync(path.join(DB, f))), `${f} 내용이 다름`);
  assert.ok(got.files[0].flags & EPH && savedAll === 1);
  if (process.env.ZIP_OUT) fs.writeFileSync(process.env.ZIP_OUT, body(got, names(got)[0]));

  // 한도를 넘으면 zip 을 나누고, 혼자서도 넘는 파일은 못 보냈다고 알린다
  for (const f of ['x00.json', 'x01.json']) put(f, require('crypto').randomBytes(2000).toString('hex'));
  put('x02.json', require('crypto').randomBytes(9000).toString('hex'));
  ({ it, got } = press({ customId: 'admin:db:all', attachmentSizeLimit: 4000 }));
  await home.handleAdminButton(it);
  assert.ok(got.files.length > 1 && got.files.every(p => p.files[0].attachment.length <= 4000));
  assert.deepStrictEqual(got.files.flatMap(p => Object.keys(unzip(p.files[0].attachment))).sort(), all.filter(f => f !== 'x02.json'));
  assert.match(json(got.panels[0]), /x02\.json/);
  ({ it, got } = press({ user: ADMIN, customId: 'admin:db:all' }));
  await home.handleAdminButton(it);
  assert.ok(got.replies.length === 1 && !got.files.length);

  // 보내다 실패하면 이유를 알려 준다
  ({ it, got } = press({ customId: 'admin:db:data', values: ['levels.json'] }));
  it.followUp = async () => { throw new Error('업로드 실패'); };
  await db.handleDbSelect(it);
  assert.match(json(got.panels[0]), /업로드 실패/);

  // ── 올려서 갈아끼우기 ──
  const cdn = {}; // 디스코드에 올라간 첨부 흉내
  global.fetch = async (url) => { if (!(url in cdn)) return new Response('없음', { status: 404 }); return new Response(cdn[url]); };
  const attach = (name, data) => { const url = `https://cdn/${Object.keys(cdn).length}/${name}`; cdn[url] = data; return { name, size: Buffer.byteLength(data), url }; };
  let restarted = 0;
  swap.restartSoon = () => { restarted++; };
  swap.supervised = () => true;
  const upload = async (list, user) => { const p = press({ customId: 'admin:db:up_modal', uploads: list, user }); await db.handleDbModal(p.it); return p.got; };
  put('levels.json', { a: 1 }); put('tier.json', { t: 'x'.repeat(4000) });

  ({ it, got } = press({ customId: 'admin:db:up' }));
  await home.handleAdminButton(it);
  assert.strictEqual(got.modals[0].custom_id, 'admin:db:up_modal');
  assert.match(JSON.stringify(got.modals[0]), /"type":19/, '파일 올리기 칸이 없음');

  // 올리기만 해서는 바뀌지 않고, 무엇이 바뀌는지 먼저 보여 준다. 크게 줄거나 못 쓰는 파일은 알린다.
  got = await upload([attach('levels (1).json', '{"a":9}'), attach('tier.json', '{}'), attach('메모.txt', 'x'), attach('quiz.json', '{'), attach('levels.json', '{}')]);
  let text = json(got.panels[0]);
  assert.ok(got.deferred && /levels\.json/.test(text) && /메모\.txt/.test(text) && /quiz\.json/.test(text), text);
  assert.match(text, /절반/);
  assert.strictEqual(find(got.panels[0], /^admin:db:apply$/).length, 1);
  assert.deepStrictEqual([fs.readFileSync(path.join(DB, 'levels.json'), 'utf8'), restarted, swap.last()], ['{"a":1}', 0, null]);

  // 적용: 예약하고 다시 켠다. 두 번 누르면 두 번째는 다시 올리라고 한다
  ({ it, got } = press({ customId: 'admin:db:apply' }));
  await home.handleAdminButton(it);
  assert.deepStrictEqual([restarted, swap.last().state, swap.last().names], [1, 'waiting', ['levels.json', 'tier.json']]);
  ({ it, got } = press({ customId: 'admin:db:apply' }));
  await home.handleAdminButton(it);
  assert.ok(restarted === 1 && /다시 올려/.test(json(got.panels[0])));

  // 다시 켜진 뒤: 결과가 화면에 나오고 되돌리기 버튼이 생긴다. 되돌리기도 같은 확인을 거친다
  swap.applyOnStart(); swap.markReady();
  assert.strictEqual(fs.readFileSync(path.join(DB, 'levels.json'), 'utf8'), '{"a":9}');
  ({ it, got } = press({ customId: 'admin:db' }));
  await home.handleAdminButton(it);
  assert.match(json(got.panels[0]), /✅ [^"]*갈아끼웠어요/);
  assert.strictEqual(find(got.panels[0], /^admin:db:undo$/).length, 1);
  ({ it, got } = press({ customId: 'admin:db:undo' }));
  await home.handleAdminButton(it);
  assert.strictEqual(find(got.panels[0], /^admin:db:apply$/).length, 1);
  ({ it, got } = press({ customId: 'admin:db:apply' }));
  await home.handleAdminButton(it);
  swap.applyOnStart();
  assert.strictEqual(fs.readFileSync(path.join(DB, 'levels.json'), 'utf8'), '{"a":1}');
  swap.applyOnStart(); // 준비를 못 끝냄 → 원래 파일로
  ({ it, got } = press({ customId: 'admin:db' }));
  await home.handleAdminButton(it);
  assert.match(json(got.panels[0]), /켜지지 않아/);

  // 취소하면 올린 것을 잊는다
  await upload([attach('levels.json', '{"a":5}')]);
  await home.handleAdminButton(press({ customId: 'admin:db' }).it);
  ({ it, got } = press({ customId: 'admin:db:apply' }));
  await home.handleAdminButton(it);
  assert.ok(restarted === 2 && /다시 올려/.test(json(got.panels[0])));

  // 쓸 수 있는 파일이 하나도 없으면 적용 버튼이 없다. 내려받지 못한 파일도 이유를 보여 준다
  got = await upload([{ name: 'levels.json', size: 5, url: 'https://cdn/없음' }, { name: 'tier.json', size: 9e8, url: 'https://cdn/큼' }]);
  text = json(got.panels[0]);
  assert.ok(!find(got.panels[0], /^admin:db:apply$/).length && /404/.test(text) && /너무 커/.test(text), text);

  // 저절로 다시 켜지지 않는 곳(systemd 아님)에서는 끄지 않고 직접 다시 켜라고 한다
  swap.supervised = () => false;
  await upload([attach('levels.json', '{"a":7}')]);
  ({ it, got } = press({ customId: 'admin:db:apply' }));
  await home.handleAdminButton(it);
  assert.ok(restarted === 2 && /직접/.test(json(got.panels[0])));

  // 소유자가 아니면 아무것도 할 수 없다
  for (const user of [ADMIN, 'u9']) {
    got = await upload([attach('levels.json', '{}')], user);
    assert.ok(got.replies.length === 1 && !got.panels.length, user);
    for (const customId of ['admin:db:up', 'admin:db:apply', 'admin:db:undo']) {
      ({ it, got } = press({ user, customId }));
      await home.handleAdminButton(it);
      assert.ok(got.replies.length === 1 && !got.panels.length && !got.modals.length, `${user} ${customId}`);
    }
  }
  assert.strictEqual(restarted, 2);

  // DB 가 비어 있어도 화면은 열린다
  for (const f of fs.readdirSync(DB)) fs.rmSync(path.join(DB, f), { recursive: true, force: true });
  ({ it, got } = press({ customId: 'admin:db' }));
  await home.handleAdminButton(it);
  assert.strictEqual(find(got.panels[0], /^admin:db:(data|log|all)/).length, 0);

  console.log('통과');
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
})().catch(err => { console.error(err); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(1); });
