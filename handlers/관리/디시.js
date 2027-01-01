// 디시.js — 디시인사이드(gall.dcinside.com)를 HTTP/2 로 읽는다.
// 디시가 쓰는 Cloudflare 는 HTTP/1.1 요청을 사람 확인 페이지(403)로 돌리는데(2026년 12월 말부터), Node 의 fetch 는 HTTP/1.1 만 쓴다.
// 연결을 남겨 두지 않고 요청마다 열고 닫는다(쉬다 끊긴 연결을 다시 쓰는 일이 없다). 길드봇(Mino7406/Guild)의 news/dc.js 와 같은 방식.

const http2 = require('http2');
const { Readable, pipeline } = require('stream');
const { createGunzip } = require('zlib');

const ORIGIN = 'https://gall.dcinside.com';
const USER_AGENT = 'Mozilla/5.0 (compatible; ArcadeBot/1.0)'; // 디시는 이름을 밝히지 않은 요청도 막는다
const MAX_REDIRECTS = 4;
const isDcUrl = url => { try { return new URL(url).origin === ORIGIN; } catch { return false; } };

// 요청 하나. fetch 처럼 Response 로 돌려주고, 본문을 다 읽거나 그만 읽으면 연결을 닫는다.
function request(url, { headers, signal }) {
  return new Promise((resolve, reject) => {
    const { host, pathname, search } = new URL(url);
    const session = http2.connect(ORIGIN);
    const fail = err => { session.destroy(); reject(signal?.aborted ? signal.reason : err); };
    session.on('error', fail);
    const stream = session.request({
      accept: '*/*', 'accept-encoding': 'gzip',
      ...Object.fromEntries(Object.entries(headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])),
      'user-agent': USER_AGENT, ':authority': host, ':path': pathname + search,
    }, { signal });
    stream.on('error', fail);
    stream.on('close', () => { session.close(); reject(new Error('응답 없이 연결이 끊김')); }); // 이미 응답을 받았으면 reject 는 아무 일도 하지 않는다
    stream.on('response', h => {
      try { // 여기서 던지면 봇 전체가 꺼지므로(이벤트 처리 중) 요청 실패로 돌린다. 예: 본문이 없어야 하는 204 응답
        const received = new Headers();
        for (const [k, v] of Object.entries(h)) if (!k.startsWith(':')) for (const x of [v].flat()) received.append(k, x);
        const body = h['content-encoding'] === 'gzip' ? pipeline(stream, createGunzip(), () => {}) : stream;
        resolve(new Response(Readable.toWeb(body), { status: h[':status'], headers: received }));
      } catch (err) { fail(err); }
    });
  });
}

// fetch 대신 쓴다. 옮겨진 주소는 디시 안에서만 따라간다.
async function dcFetch(url, { headers, signal } = {}) {
  for (let i = 0; ; i++) {
    const res = await request(url, { headers, signal });
    const location = res.headers.get('location');
    if (res.status < 300 || res.status >= 400 || !location) return res;
    await res.body.cancel();
    url = new URL(location, url).href;
    if (i >= MAX_REDIRECTS || !isDcUrl(url)) throw new Error('디시 밖으로 옮겨진 주소이거나 이동이 너무 많음');
  }
}

module.exports = { isDcUrl, dcFetch };
