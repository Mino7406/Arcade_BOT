// 디시 갤러리 읽기(HTTP/2) 테스트: node tests/디시읽기테스트.js
// 디시처럼 HTTP/1.1 을 403 으로 막는 로컬 서버에 진짜 제보 읽기 코드(GAMES 의 er-tip)를 연결해 본다. 바깥 네트워크는 쓰지 않는다.
const assert = require('assert');
const http2 = require('http2');
const tls = require('tls');
const zlib = require('zlib');
const { GAMES } = require('../handlers/관리/패치노트');

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// 인증서 파일을 저장소에 두지 않으려고 인증서 없는(익명) 암호 방식을 쓴다. 이 테스트의 로컬 연결에만 쓰인다.
const ANON = { ciphers: 'AECDH-AES128-SHA:@SECLEVEL=0', maxVersion: 'TLSv1.2' };
async function withDc(answer, run) {
  const requests = [], sessions = new Set();
  const server = http2.createSecureServer({ ...ANON, allowHTTP1: true }, (req, res) => {
    if (req.httpVersion !== '2.0' || !req.headers['user-agent']) { res.writeHead(403); res.end('Just a moment...'); return; }
    requests.push({ path: req.url, host: req.authority, headers: req.headers });
    answer(req, res);
  });
  server.on('session', s => { sessions.add(s); s.on('close', () => sessions.delete(s)); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const real = tls.connect;
  tls.connect = (...args) => real({ ...args.find(a => a && typeof a === 'object'), ...ANON, host: '127.0.0.1', port: server.address().port, rejectUnauthorized: false });
  const closed = async () => { for (let i = 0; i < 50 && sessions.size; i++) await new Promise(r => setTimeout(r, 10)); return sessions.size === 0; };
  try { await run({ requests, closed }); }
  finally { tls.connect = real; for (const s of sessions) s.destroy(); await new Promise(r => server.close(r)); }
}
const loadTips = () => GAMES.find(g => g.id === 'er-tip').load({ seeded: true });
const LIST = '<table><tr class="ub-content us-post" data-no="101" data-type="icon_txt"><td class="gall_tit ub-word"><a href="x">쿠폰 떴다</a></td><td class="gall_date" title="2026-12-04 20:00:00">12.04</td></tr></table>';
const EMPTY = LIST.replace('101', '102').replace('쿠폰 떴다', '점심 뭐먹음'); // 번호가 다르면 앞에서 읽어 둔 101번 제보도 잊는다
const POST = '<div class="write_div" style="x"><div>쿠폰 코드 : ER2026HOT</div></div>';
const html = (res, body) => { res.writeHead(200, { 'content-type': 'text/html; charset=UTF-8', 'set-cookie': ['a=1', 'b=2'] }); res.end(body); };

test('HTTP/1.1 이 403 으로 막혀도 목록과 글 본문을 읽어 제보를 찾고, 봇 이름을 밝힌다', () => withDc(
  (req, res) => html(res, req.url.includes('/view/') ? POST : LIST),
  async ({ requests, closed }) => {
    assert.deepStrictEqual((await loadTips()).map(t => t.code), ['ER2026HOT']);
    assert.deepStrictEqual(requests.map(r => r.path), ['/mgallery/board/lists/?id=bser&page=1', '/mgallery/board/view/?id=bser&no=101']);
    for (const r of requests) {
      assert.strictEqual(r.host, 'gall.dcinside.com');
      assert.match(r.headers['user-agent'], /ArcadeBot/);
      assert.match(r.headers['accept-language'], /^ko-KR/);
      assert.match(r.headers.referer, /gall\.dcinside\.com/);
    }
    assert.ok(await closed(), '읽고 나면 연결을 닫는다');
  }));

test('압축된 응답을 푼다', () => withDc((req, res) => {
  assert.match(req.headers['accept-encoding'] ?? '', /gzip/);
  res.writeHead(200, { 'content-encoding': 'gzip' }); res.end(zlib.gzipSync(EMPTY));
}, async () => assert.deepStrictEqual(await loadTips(), [])));

test('디시가 오류로 답하면 상태 코드를 알린다', () => withDc((req, res) => { res.writeHead(404); res.end('없음'); },
  () => assert.rejects(loadTips(), err => err.status === 404 && /^HTTP 404 /.test(err.message))));

test('디시 안에서 옮겨진 주소는 따라가고, 바깥 주소는 따라가지 않는다', async () => {
  await withDc((req, res) => { if (req.url === '/moved/') return html(res, EMPTY); res.writeHead(302, { location: '/moved/' }); res.end(); },
    async () => assert.deepStrictEqual(await loadTips(), []));
  await withDc((req, res) => { res.writeHead(302, { location: 'https://example.com/' }); res.end(); },
    async ({ requests }) => { await assert.rejects(loadTips()); assert.strictEqual(requests.length, 1); });
});

test('연결이 도중에 끊기면 실패로 끝나고, 다음 확인은 새 연결로 읽는다', () => {
  let n = 0;
  return withDc((req, res) => { if (n++ === 0) res.stream.session.destroy(); else html(res, EMPTY); },
    async () => { await assert.rejects(loadTips()); assert.deepStrictEqual(await loadTips(), []); });
});

test('본문이 없는 응답(204)이 와도 봇이 죽지 않고 실패로 끝난다', () => withDc((req, res) => { res.writeHead(204); res.end(); }, () => assert.rejects(loadTips())));

test('답이 없거나 본문을 보내다 멈추면 제한 시간에 끊고 연결을 닫는다', async () => {
  const { dcFetch } = require('../handlers/관리/디시');
  const url = 'https://gall.dcinside.com/mgallery/board/lists/?id=bser&page=1';
  await withDc(() => {}, async ({ closed }) => {
    await assert.rejects(dcFetch(url, { signal: AbortSignal.timeout(100) }), err => err.name === 'TimeoutError');
    assert.ok(await closed());
  });
  await withDc((req, res) => { res.writeHead(200); res.write('앞부분'); }, async ({ closed }) => {
    const res = await dcFetch(url, { signal: AbortSignal.timeout(200) });
    await assert.rejects(res.text());
    assert.ok(await closed());
  });
});

(async () => {
  let failed = 0;
  for (const { name, fn } of tests) {
    try { await fn(); console.log(`  ✓ ${name}`); }
    catch (err) { failed++; console.log(`  ✗ ${name}\n      ${err.stack?.split('\n').slice(0, 3).join('\n      ')}`); }
  }
  console.log(`\n${tests.length - failed}/${tests.length} 통과${failed ? `, ${failed} 실패` : ''}`);
  process.exit(failed ? 1 : 0);
})();
