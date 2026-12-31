// 시작·종료 테스트: node tests/시작테스트.js
// 진짜 index.js 를 임시 폴더에서 켜 본다. 네트워크는 전부 막고 로그인만 흉내 내므로 디스코드에 접속하지 않는다.
// 준비를 끝까지 마치는지(.git/ready), 옮겨 온 DB 가 켰다 꺼도 그대로인지, 올려 둔 파일이 읽히기 전에 갈아끼워지는지 본다.
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process'), assert = require('assert');
const repo = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'boottest-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));

const OFFLINE = `
const d = require('discord.js');
const no = () => { throw new Error('오프라인'); };
global.fetch = async () => no();
for (const m of ['http', 'https']) for (const f of ['request', 'get']) require(m)[f] = no;
require('net').Socket.prototype.connect = no;
d.REST.prototype.request = d.REST.prototype.queueRequest = async () => no();
d.Client.prototype.login = async function () {
  this.user = new d.ClientUser(this, { id: '1', username: 'bot', discriminator: '0', avatar: null, bot: true });
  this.application = new d.ClientApplication(this, { id: '1' });
  if (!process.env.STUCK) setTimeout(() => this.emit(d.Events.ClientReady, this), 50);
  return 'x';
};`;

function server(name, db) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  for (const d of ['handlers', 'commands', 'forms', 'Monster', 'scripts']) fs.cpSync(path.join(repo, d), path.join(dir, d), { recursive: true });
  for (const f of ['index.js', 'config.js', 'package.json']) fs.copyFileSync(path.join(repo, f), path.join(dir, f));
  for (const d of ['assets', 'node_modules']) fs.symlinkSync(path.join(repo, d), path.join(dir, d));
  fs.writeFileSync(path.join(dir, 'offline.js'), OFFLINE);
  fs.writeFileSync(path.join(dir, 'env'), 'TOKEN=dummy');
  fs.mkdirSync(path.join(dir, 'DB'));
  for (const [f, v] of Object.entries(db)) fs.writeFileSync(path.join(dir, 'DB', f), JSON.stringify(v));
  return { dir, read: f => JSON.parse(fs.readFileSync(path.join(dir, 'DB', f), 'utf8')) };
}
// 켜고, 준비를 끝내면(stuck 이면 3초 뒤에) 정상 종료 신호를 보낸다
async function boot({ dir }, { stuck = false } = {}) {
  const ready = path.join(dir, '.git', 'ready');
  fs.rmSync(ready, { force: true });
  const p = spawn('sh', ['scripts/start.sh'], { cwd: dir, env: { ...process.env, NODE_OPTIONS: `--require ${path.join(dir, 'offline.js')}`, ...(stuck && { STUCK: '1' }) } });
  let out = '';
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  const closed = new Promise(r => p.on('close', r));
  const until = Date.now() + (stuck ? 3000 : 60_000);
  while (!fs.existsSync(ready) && Date.now() < until && p.exitCode === null) await new Promise(r => setTimeout(r, 100));
  const ok = fs.existsSync(ready);
  p.kill('SIGTERM');
  return { ok, code: await closed, out };
}

const LEVELS = { '1339928155359543306': { 111: 1234, 222: 50 } };
const TIERS = { 111: { lol: { tier: 'gold', div: 2, at: 1766000000000, pos: ['mid'] } } };
const tests = {
  async '옮겨 온 DB 로 켜서 준비를 끝내고, 껐다 켜도 데이터가 그대로다'() {
    const s = server('move', { 'levels.json': LEVELS, 'tier.json': TIERS, 'roulette.json': {}, 'dm-pref.json': { off: ['333'] } });
    for (let i = 0; i < 2; i++) {
      const r = await boot(s);
      assert.ok(r.ok && r.code === 0, `종료 ${r.code}\n${r.out.slice(-1500)}`);
      assert.doesNotMatch(r.out, /ReferenceError|TypeError|SyntaxError|처리되지 않은/);
      assert.deepStrictEqual([s.read('levels.json'), s.read('dm-pref.json')], [LEVELS, { off: ['333'] }]);
      assert.deepStrictEqual(s.read('tier.json')['111'].lol.tier, 'gold');
    }
  },
  async '올려 둔 파일은 켜질 때 읽히기 전에 바뀌고, 준비를 끝내면 확정된다'() {
    const s = server('swap', { 'levels.json': LEVELS, 'dm-pref.json': { off: [] } });
    const swap = require(path.join(s.dir, 'handlers/공통/DB교체.js'));
    const next = { '1339928155359543306': { 111: 9999 } };
    swap.schedule({ files: [{ name: 'levels.json', data: Buffer.from(JSON.stringify(next)) }, { name: 'dm-pref.json', data: Buffer.from('{"off":["444"]}') }], by: '1' });
    const r = await boot(s);
    assert.ok(r.ok && r.code === 0, r.out.slice(-1500));
    assert.deepStrictEqual([s.read('levels.json'), s.read('dm-pref.json'), swap.last().state], [next, { off: ['444'] }, 'done']);
  },
  async '갈아끼운 파일로 준비를 끝내지 못하면 다음에 켤 때 원래대로 돌아간다'() {
    const s = server('stuck', { 'levels.json': LEVELS });
    const swap = require(path.join(s.dir, 'handlers/공통/DB교체.js'));
    swap.schedule({ files: [{ name: 'levels.json', data: Buffer.from('{}') }], by: '1' });
    assert.strictEqual((await boot(s, { stuck: true })).ok, false);
    const r = await boot(s);
    assert.ok(r.ok, r.out.slice(-1500));
    assert.deepStrictEqual([s.read('levels.json'), swap.last().state], [LEVELS, 'restored']);
  },
};

(async () => {
  let bad = 0;
  await Promise.all(Object.entries(tests).map(async ([name, fn]) => {
    try { await fn(); console.log(`✅ ${name}`); } catch (err) { bad++; console.log(`❌ ${name}\n`, err); }
  }));
  process.exit(bad ? 1 : 0);
})();
