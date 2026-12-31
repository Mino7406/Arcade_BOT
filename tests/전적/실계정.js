// 실제 Riot API·HenrikDev·넥슨 Open API(메이플)·넥슨/OverFast(오버워치) 로 한 번 조회해 보는 수동 스크립트(기본 테스트에 포함 안 됨).
//   node tests/전적/실계정.js lol Mino#KR1       → tests/전적/out/real-lol.png
//   node tests/전적/실계정.js val Mino#KR1       → tests/전적/out/real-val.png
//   node tests/전적/실계정.js maple 닉네임       → tests/전적/out/real-maple.png (키가 없으면 공식 랭킹 카드)
//   node tests/전적/실계정.js ow Mino#31234 quick → tests/전적/out/real-ow.png (탭: all · comp · quick · season, 키 필요 없음)
// env 파일의 RIOT_API_KEY / HENRIK_API_KEY / NEXON_API_KEY 를 쓴다. 키 값은 출력하지 않는다.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..');
require('dotenv').config({ path: path.join(root, 'env') });
const { createLimiter } = require(path.join(root, 'handlers', '전적', '요청대기열.js'));
const { createRiotClient } = require(path.join(root, 'handlers', '전적', '리오트.js'));
const { createMatchStore } = require(path.join(root, 'handlers', '전적', '경기저장.js'));
const { createStatic } = require(path.join(root, 'handlers', '전적', '정적데이터.js'));
const { createLolService } = require(path.join(root, 'handlers', '전적', '롤.js'));
const { createValorantService } = require(path.join(root, 'handlers', '전적', '발로.js'));
const { createOwService } = require(path.join(root, 'handlers', '전적', '오버.js'));
const { createOwClient, parseBattleTag } = require(path.join(root, 'handlers', '전적', '오버API.js'));
const { createMapleService } = require(path.join(root, 'handlers', '전적', '메이플.js'));
const { createMapleClient } = require(path.join(root, 'handlers', '전적', '메이플API.js'));
const { parseRiotId } = require(path.join(root, 'handlers', '전적', '계정.js'));

(async () => {
  const [game, riotId, tab] = process.argv.slice(2);
  const id = game === 'maple' ? riotId && { name: riotId } : game === 'ow' ? parseBattleTag(riotId) : parseRiotId(riotId ?? '');
  if (!['lol', 'val', 'ow', 'maple'].includes(game) || !id) return console.log('사용법: node tests/전적/실계정.js <lol|val|ow> <이름#태그> [오버워치 탭]  또는  maple <닉네임>');
  const key = game === 'lol' ? process.env.RIOT_API_KEY : process.env.HENRIK_API_KEY;
  if (['lol', 'val'].includes(game) && !key) return console.log(`env 파일에 ${game === 'lol' ? 'RIOT_API_KEY' : 'HENRIK_API_KEY'} 가 없어서 건너뜁니다.`);
  const statics = createStatic({
    fetchJson: async u => (await fetch(u)).json(),
    fetchBuffer: async u => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return Buffer.from(await r.arrayBuffer()); },
    dir: path.join(root, 'assets', '전적'),
  });
  fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
  const t0 = Date.now();
  let res, calls = 0;
  if (game === 'lol') {
    const limiter = createLimiter();
    const counting = { schedule: f => limiter.schedule(() => { calls++; return f(); }), penalize: ms => limiter.penalize(ms) };
    const riot = createRiotClient({ key, limiter: counting });
    const store = createMatchStore({ file: path.join(__dirname, 'out', 'real-matches.json') });
    store.load();
    const svc = createLolService({ riot, store, statics });
    for (let round = 1; round <= 2; round++) { // 두 번째 조회는 경기 호출이 없어야 한다
      calls = 0;
      res = await svc.lookup(id, 'all');
      console.log(`${round}번째 조회: ${res.ok ? '성공' : '실패 — ' + res.message} · Riot 호출 ${calls}번 · ${Date.now() - t0}ms · RSS ${Math.round(process.memoryUsage().rss / 1048576)}MB`);
      if (!res.ok) break;
    }
  } else if (game === 'maple') {
    const svc = createMapleService({ client: createMapleClient({ key: process.env.NEXON_API_KEY ?? '', limiter: createLimiter({ perSecond: 5, perWindow: 600 }) }), statics });
    res = await svc.lookup(id);
    console.log(`${res.ok ? `성공(${res.view.kind === 'card' ? '넥슨 API' : '공식 랭킹'})` : '실패 — ' + res.message} · ${Date.now() - t0}ms`);
  } else if (game === 'ow') {
    res = await createOwService({ client: createOwClient({ limiter: createLimiter() }), statics }).lookup(id, tab);
    console.log(`${res.ok ? '성공' : '실패 — ' + res.message} · ${Date.now() - t0}ms · RSS ${Math.round(process.memoryUsage().rss / 1048576)}MB`);
  } else {
    res = await createValorantService({ key, statics }).lookup(id);
    console.log(res.ok ? `성공 · ${Date.now() - t0}ms` : '실패 — ' + res.message);
  }
  if (res.ok && res.png) {
    const out = path.join(__dirname, 'out', `real-${game}.png`);
    fs.writeFileSync(out, res.png);
    console.log('저장:', out);
  } else if (res.ok) console.log(res.text);
})();
