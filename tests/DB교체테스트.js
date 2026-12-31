// DB 파일 갈아끼우기 테스트: node tests/DB교체테스트.js
// 올린 파일은 봇이 다시 켜질 때 바뀌고, 그 파일로 켜지지 않으면 다음에 켤 때 원래 파일로 돌아가야 한다.
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), assert = require('assert');
const repo = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'swaptest-'));
fs.mkdirSync(path.join(tmp, 'handlers'));
fs.cpSync(path.join(repo, 'handlers', '공통'), path.join(tmp, 'handlers', '공통'), { recursive: true });
const DB = path.join(tmp, 'DB');
const swap = require(path.join(tmp, 'handlers/공통/DB교체.js'));
const files = require(path.join(tmp, 'handlers/공통/DB파일.js'));
const reset = (init) => { fs.rmSync(DB, { recursive: true, force: true }); fs.mkdirSync(DB); for (const [n, v] of Object.entries(init)) fs.writeFileSync(path.join(DB, n), v); };
const read = (n) => { try { return fs.readFileSync(path.join(DB, n), 'utf8'); } catch { return null; } };
const up = (o) => Object.entries(o).map(([name, v]) => ({ name, data: Buffer.from(v) }));

const tests = {
  '다시 켤 때 바뀌고, 끄면서 저장한 마지막 값까지 원래 파일로 남는다'() {
    reset({ 'levels.json': '{"a":1}', 'tier.json': '{"t":1}' });
    swap.schedule({ files: up({ 'levels.json': '{"a":9}' }), by: 'u1' });
    assert.strictEqual(read('levels.json'), '{"a":1}', '켜져 있는 동안 바뀌면 자동 저장이 덮어쓴다');
    fs.writeFileSync(path.join(DB, 'levels.json'), '{"a":2}'); // 봇이 꺼지면서 저장
    swap.applyOnStart();
    assert.deepStrictEqual([read('levels.json'), read('tier.json'), swap.last().state], ['{"a":9}', '{"t":1}', 'trying']);
    swap.markReady();
    assert.strictEqual(swap.last().state, 'done');
    assert.deepStrictEqual(swap.originals().map(f => [f.name, String(f.data)]), [['levels.json', '{"a":2}']]);
    swap.applyOnStart(); // 그 뒤로 다시 켜도 그대로
    assert.deepStrictEqual([read('levels.json'), swap.last().state], ['{"a":9}', 'done']);
  },
  '새 파일로 켜지지 않으면 다음에 켤 때 원래대로 돌아간다(없던 파일은 지운다)'() {
    reset({ 'levels.json': '{"a":1}' });
    swap.schedule({ files: up({ 'levels.json': '{"a":9}', 'quiz.json': '{}' }), by: 'u1' });
    swap.applyOnStart(); // 준비를 끝내지 못하고 다시 켜짐
    swap.applyOnStart();
    assert.deepStrictEqual([read('levels.json'), read('quiz.json'), swap.last().state], ['{"a":1}', null, 'restored']);
    fs.writeFileSync(path.join(DB, 'levels.json'), '{"a":3}');
    swap.markReady(); swap.applyOnStart();
    assert.deepStrictEqual([read('levels.json'), swap.last().state], ['{"a":3}', 'restored'], '되돌린 뒤 쌓인 값을 또 덮어씀');
  },
  '바꾸는 도중에 꺼져도 이어서 바꾸고 원래 파일을 잃지 않는다'() {
    reset({ 'levels.json': '{"a":1}', 'tier.json': '{"t":1}' });
    swap.schedule({ files: up({ 'levels.json': '{"a":9}', 'tier.json': '{"t":9}' }), by: 'u1' });
    const { rename } = { rename: fs.renameSync };
    let n = 0;
    fs.renameSync = (a, b) => { if (++n === 2) throw new Error('꺼짐'); return rename(a, b); }; // 원래 파일을 치운 직후
    assert.throws(() => swap.applyOnStart(), /꺼짐/);
    fs.renameSync = rename;
    swap.applyOnStart(); swap.markReady();
    assert.deepStrictEqual([read('levels.json'), read('tier.json')], ['{"a":9}', '{"t":9}']);
    assert.deepStrictEqual(swap.originals().map(f => String(f.data)), ['{"a":1}', '{"t":1}']);
  },
  '적용하기 전에 다시 올리면 마지막에 올린 것만 쓴다'() {
    reset({ 'levels.json': '{"a":1}', 'tier.json': '{"t":1}' });
    swap.schedule({ files: up({ 'tier.json': '{"t":9}' }), by: 'u1' });
    swap.schedule({ files: up({ 'levels.json': '{"a":9}' }), by: 'u1' });
    swap.applyOnStart();
    assert.deepStrictEqual([read('levels.json'), read('tier.json')], ['{"a":9}', '{"t":1}']);
  },
  '원래 파일은 최근 10번 것만 남긴다'() {
    reset({ 'levels.json': '{"a":0}' });
    const now = Date.now;
    for (let i = 1; i <= 12; i++) {
      Date.now = () => Date.UTC(2026, 11, 31, 1, i);
      swap.schedule({ files: up({ 'levels.json': `{"a":${i}}` }), by: 'u1' }); swap.applyOnStart(); swap.markReady();
    }
    Date.now = now;
    const kept = fs.readdirSync(path.join(DB, '교체')).filter(n => n !== '기록.json').sort();
    assert.deepStrictEqual([kept.length, kept[0]], [10, '2026-12-31-10-03-00-000']);
    assert.deepStrictEqual(swap.originals().map(f => String(f.data)), ['{"a":11}']);
  },
  '교체한 적이 없으면 아무 일도 하지 않는다'() {
    reset({ 'levels.json': '{"a":1}' });
    swap.applyOnStart(); swap.markReady();
    assert.deepStrictEqual([swap.last(), swap.originals(), fs.readdirSync(DB)], [null, [], ['levels.json']]);
  },
  '파일 이름: 내려받으며 붙은 번호와 .gz 를 떼고, 모르는 이름은 받지 않는다'() {
    for (const [given, want] of [
      ['levels.json', 'levels.json'], ['levels (1).json', 'levels.json'], ['levels_1.json', 'levels.json'], ['levels(12).json', 'levels.json'], ['N-M (2).json', 'N-M.json'],
      ['riot-matches.json.gz', 'riot-matches.json'], ['riot-matches.json (1).gz', 'riot-matches.json'], ['test.tier.json', 'test.tier.json'],
      ['heartbeat.json', null], ['../env', null], ['env', null], ['2026-12-31.json', null], ['아무거나.json', null], ['__proto__.json', null],
    ]) assert.strictEqual(files.knownName(given), want, given);
  },
  '파일 내용: 깨진 JSON·엉뚱한 모양은 받지 않고, .gz 는 풀고, BOM 은 뗀다'() {
    const check = (name, v) => files.checkFile(name, Buffer.isBuffer(v) ? v : Buffer.from(v));
    assert.strictEqual(String(check('levels.json', '{"a":1}').data), '{"a":1}');
    assert.strictEqual(String(check('levels.json', zlib.gzipSync('{"a":1}')).data), '{"a":1}');
    assert.strictEqual(String(check('levels.json', '\uFEFF{"a":1}').data), '{"a":1}');
    assert.strictEqual(String(check('N-M.json', '[]').data), '[]');
    for (const [name, v] of [['levels.json', '{"a":'], ['levels.json', ''], ['levels.json', '[]'], ['levels.json', 'null'], ['levels.json', '3'], ['N-M.json', '{}'], ['levels.json', zlib.gzipSync('{"a":1}').subarray(0, 12)]]) {
      const r = check(name, v);
      assert.ok(r.error && !r.data, `${name} ${v}`);
    }
  },
};

let bad = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log(`✅ ${name}`); } catch (err) { bad++; console.log(`❌ ${name}\n`, err); }
}
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
