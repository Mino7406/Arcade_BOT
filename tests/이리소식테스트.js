// 이터널 리턴 소식·쿠폰 읽기 테스트: node tests/이리소식테스트.js
// tests/이리자료 의 공식 홈페이지 응답(2026-12-29에 받은 것을 줄인 사본)과 만든 글로 확인한다. 네트워크는 쓰지 않는다.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const {
  parseErPosts, parseErArticle, parseErCoupons, isMaintenanceTitle, createErSources, buildCouponPayload,
} = require('../handlers/관리/이리소식');
const { parseGalleryRows, parseGalleryPost, extractGalleryCodes } = require('../handlers/관리/이리갤러리');

const read = name => fs.readFileSync(path.join(__dirname, '이리자료', name), 'utf8');
const HOUR = 3600_000;
const NOW = Date.parse('2026-12-04T12:00:00Z');
let passed = 0;
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const textOf = p => JSON.stringify(p.components.map(c => c.toJSON()));

// 만든 갤러리: rows = [{ no, title, notice, when, body }] (본문이 null 이면 삭제된 글)
const galleryList = rows => `<table>${rows.map(r => `<tr class="ub-content us-post" data-no="${r.no}" data-type="${r.notice ? 'icon_notice' : 'icon_txt'}"><td class="gall_tit ub-word"><a href="x"><em class="icon"></em><b>${r.title}</b></a></td><td class="gall_date" title="${r.when ?? '2026-12-04 20:00:00'}">12.04</td></tr>`).join('')}</table>`;
const galleryPost = body => `<div class="top">쿠폰 코드 : NOTTHIS1</div><div class="write_div" style="x"><div>${body}</div></div><div class="other">쿠폰 코드 : NOTTHIS9</div>`;
function gallery(rows) {
  const g = { rows, reads: [], blocked: false };
  g.fetchText = async url => {
    if (!url.startsWith('https://gall.dcinside.com/')) throw new Error('다른 주소');
    if (g.blocked) return '<html><title>Just a moment...</title></html>';
    const no = Number(/[?&]no=(\d+)/.exec(url)?.[1]);
    g.reads.push(no || 'list');
    if (!no) return galleryList(g.rows);
    const row = g.rows.find(r => r.no === no);
    return row.body == null ? '<html>삭제된 글</html>' : galleryPost(row.body);
  };
  return g;
}

// 만든 게시판: posts = [{ id, title, summary, at, body }], fail 에 든 글 번호·분류는 읽기에 실패한다.
function board({ event = [], news = [], patchnote = [], fail = new Set() }) {
  const lists = { event, news, patchnote };
  const reads = [];
  const fetchText = async url => {
    const cat = /category=(\w+)/.exec(url)?.[1];
    const id = /posts\/news\/(\d+)/.exec(url)?.[1];
    reads.push(cat ?? Number(id));
    if (fail.has(cat ?? Number(id))) throw new Error('접속 실패');
    if (cat) {
      return JSON.stringify({ articles: lists[cat].map(p => ({ id: p.id, created_at: new Date(p.at).toISOString(), url: `https://playeternalreturn.com/posts/news/${p.id}`, i18ns: { ko_KR: { title: p.title, summary: p.summary ?? null } } })) });
    }
    const post = Object.values(lists).flat().find(p => p.id === Number(id));
    return `<div class="er-article-detail__content fr-view"><p>${post.body ?? '내용'}</p></div>`;
  };
  return { fetchText, reads, fail, lists };
}
const filler = { id: 1, title: '네컷만화', at: NOW - 300 * HOUR }; // 목록이 비면 구조 변경으로 보므로 하나씩 채워 둔다
const sourcesOf = (b, clock) => {
  const list = createErSources({ fetchText: b.fetchText, now: () => clock.t });
  return Object.fromEntries(list.map(s => [s.id, s]));
};

test('목록: 실제 응답에서 번호·제목·시각·한국어 주소, 제목이 빈 글은 뺀다', () => {
  const posts = parseErPosts(read('목록-news.json'));
  const maint = posts.find(p => p.id === 4041);
  assert.strictEqual(maint.title, '[완료] 서버 점검 안내');
  assert.strictEqual(maint.url, 'https://playeternalreturn.com/posts/news/4041?hl=ko-KR');
  assert.strictEqual(maint.at, Date.parse('2026-12-23T06:00:00Z'));
  assert.ok(!posts.some(p => p.id === 4061), '제목이 아직 없는 글(4061)은 제목이 채워질 때까지 기다린다');
  assert.deepStrictEqual(parseErPosts('{깨짐'), []);
  assert.deepStrictEqual(parseErPosts('{"articles":[]}'), []);
});

test('목록: 숨긴 글과 한국어가 없는 글은 뺀다', () => {
  const row = (id, i18ns) => ({ id, created_at: '2026-12-01T00:00:00Z', i18ns });
  const posts = parseErPosts(JSON.stringify({ articles: [row(1, { ko_KR: { title: '보임' } }), row(2, { ko_KR: { title: '숨김', is_hidden: true } }), row(3, { en_US: { title: 'EN' } })] }));
  assert.deepStrictEqual(posts.map(p => p.id), [1]);
});

test('점검 제목: 점검 안내만 고르고, 점검 뒤 안내·이미 끝난 점검·보상 안내는 뺀다', () => {
  for (const yes of ['서버 점검 안내', '긴급 점검 안내', '[수정] 12월 23일 정기 점검 시간 연장 안내', '서버 점검 완료 시간 변경 안내']) assert.ok(isMaintenanceTitle(yes), yes);
  for (const no of ['2026.12.23 점검 이후 변경되는 확률 정보 안내', '[완료] 서버 점검 안내', '서버 점검 완료 및 추가 내용 안내', '점검 후 발생한 오류 안내', '점검 보상 지급 안내', '매치메이킹 조정 안내']) assert.ok(!isMaintenanceTitle(no), no);
});

test('본문: 글 내용만 읽고 뒤에 붙는 "최근 게시글"은 뺀다', () => {
  const { text, images } = parseErArticle(read('글-4000.html'));
  assert.ok(text.startsWith('안녕하세요, 루미아 섬의 생존자 여러분.'));
  assert.ok(text.split('\n').includes('- 쿠폰 번호: ER2026END'), '줄바꿈이 살아 있다');
  assert.ok(!text.includes('최근 게시글') && !text.includes('카카오톡'));
  assert.deepStrictEqual(images, [], '최근 게시글의 그림을 글 그림으로 착각하지 않는다');
  assert.strictEqual(parseErArticle('<html>다른 구조</html>').text, '');
});

const couponsOf = (id, title) => { const { text, images } = parseErArticle(read(`글-${id}.html`)); return parseErCoupons(text, { title, summary: '' }, images); };
test('쿠폰: 실제 글에서 코드·보상·기간', () => {
  assert.deepStrictEqual(couponsOf(4000, '12월의 시작, 연말 기념 쿠폰'), [{
    code: 'ER2026END', reward: '200 이벤트 NP (7일) + 일반 시즌 조각팩 5개 + 2,000 A-Coin + XP 부스트 1일 + ER Point 부스트 1일',
    expires: '12월 7일 05:00 (KST)', name: '12월의 시작, 연말 기념 쿠폰', image: null,
  }]);
  const [kga] = couponsOf(3975, '2026 대한민국 게임대상 ‘이스포츠 발전상’ 수상 기념 쿠폰');
  assert.strictEqual(kga.code, 'KGA26ESPORTS');
  assert.strictEqual(kga.expires, '2026년 11월 27일(금) 23:59 (KST)까지');
  assert.strictEqual(kga.name, '2026 대한민국 게임대상 ‘이스포츠 발전상’ 수상 기념 쿠폰', '글머리 기호는 떼어 낸다');
  assert.strictEqual(couponsOf(4010, '시즌 13 글로리 시즌 스타트 쿠폰 기간 임박!')[0].code, 'S13GLORYSTART');
  const [dev] = couponsOf(3939, '개발팀과의 만남 쿠폰 안내');
  assert.strictEqual(dev.code, 'SEASON13GLORY');
  assert.ok(/^https:\/\//.test(dev.image), '쿠폰 그림 주소');
});

test('쿠폰: 한 글에 두 개면 보상·기간을 각자 것으로', () => {
  const text = ['겨울 선물 쿠폰', '쿠폰 번호 : WINTER2026', '쿠폰 리워드 : NP 100', '쿠폰 유효 기간 : 12월 10일까지', '봄 선물 쿠폰', '쿠폰 번호 : SPRING2027', '쿠폰 리워드 : NP 200'].join('\n');
  const r = parseErCoupons(text, { title: '선물', summary: '' }, []);
  assert.deepStrictEqual(r.map(c => [c.code, c.reward, c.expires, c.name]), [['WINTER2026', 'NP 100', '12월 10일까지', '겨울 선물 쿠폰'], ['SPRING2027', 'NP 200', null, '봄 선물 쿠폰']]);
});

test('쿠폰: 링크·전화번호·쿠폰 말이 없는 글은 코드로 읽지 않는다', () => {
  const p = { title: '쿠폰 안내', summary: '' };
  assert.deepStrictEqual(parseErCoupons('공식 디스코드 : https://discord.gg/eternal', p, []), []);
  assert.deepStrictEqual(parseErCoupons('전화번호 : 02-1234-5678', p, []), []);
  assert.deepStrictEqual(parseErCoupons('참가 코드 : ABCD1234', { title: '대회 안내', summary: '' }, []), []);
});

test('패치노트·점검 대상: 키는 글 번호, 목록이 비면 오류', async () => {
  const b = board({ patchnote: [{ id: 10, title: '13.4 패치노트', at: NOW }], news: [{ id: 11, title: '서버 점검 안내', at: NOW }, { id: 12, title: '점검 이후 변경되는 확률 정보 안내', at: NOW }], event: [filler] });
  const s = sourcesOf(b, { t: NOW });
  assert.deepStrictEqual((await s.er.load({ seeded: true })).map(e => [e.key, e.title]), [['er-10', '13.4 패치노트']]);
  assert.deepStrictEqual((await s['er-maint'].load({ seeded: true })).map(e => e.key), ['er-11']);
  assert.strictEqual(s['er-maint'].allowEmpty, true);
  await assert.rejects(sourcesOf(board({ patchnote: [], news: [], event: [] }), { t: NOW })['er-maint'].load({ seeded: true }), /목록/);
});

test('쿠폰 대상: 코드로 키를 만들고(대소문자 무시) 두 게시판을 함께 읽는다', async () => {
  const b = board({ event: [{ id: 20, title: '새 쿠폰', at: NOW - HOUR, body: '쿠폰 번호: Er2026End<br>쿠폰 리워드: NP' }], news: [filler] });
  const [c, ...rest] = await sourcesOf(b, { t: NOW })['er-coupon'].load({ seeded: true });
  assert.strictEqual(rest.length, 0);
  assert.strictEqual(c.key, 'er-code-ER2026END');
  assert.strictEqual(c.code, 'Er2026End', '카드에는 원래 글자 그대로');
  assert.strictEqual(c.url, 'https://playeternalreturn.com/posts/news/20?hl=ko-KR');
});

test('쿠폰 대상: 제목에 쿠폰이 없는 새 글도 본문을 한 번은 읽고, 다시는 읽지 않는다', async () => {
  const b = board({ event: [{ id: 21, title: '핫타임 이벤트', at: NOW - HOUR, body: '쿠폰 코드 : HOTTIME26' }, { id: 22, title: '스킨 소개', at: NOW - HOUR }], news: [filler] });
  const clock = { t: NOW };
  const src = sourcesOf(b, clock)['er-coupon'];
  assert.deepStrictEqual((await src.load({ seeded: true })).map(e => e.code), ['HOTTIME26']);
  clock.t += 2 * 60_000; b.reads.length = 0;
  assert.deepStrictEqual((await src.load({ seeded: true })).map(e => e.code), ['HOTTIME26'], '이미 읽은 코드는 계속 목록에 있다');
  assert.deepStrictEqual(b.reads.sort(), ['event', 'news'], '글을 다시 받지 않는다');
});

test('쿠폰 대상: 쿠폰 글이 먼저 올라오고 코드가 나중에 추가돼도 찾는다', async () => {
  const post = { id: 23, title: '쿠폰 안내', at: NOW - HOUR, body: '곧 공개됩니다' };
  const clock = { t: NOW };
  const src = sourcesOf(board({ event: [post], news: [filler] }), clock)['er-coupon'];
  assert.deepStrictEqual(await src.load({ seeded: true }), []);
  post.body = '쿠폰 번호 : LATECODE1';
  clock.t += 2 * 60_000;
  assert.deepStrictEqual((await src.load({ seeded: true })).map(e => e.code), ['LATECODE1']);
});

test('쿠폰 대상: 12시간이 지난 쿠폰 글은 다시 읽지 않는다', async () => {
  const clock = { t: NOW };
  const b = board({ event: [{ id: 24, title: '쿠폰 안내', at: NOW - 13 * HOUR, body: '코드 없음' }], news: [filler] });
  const src = sourcesOf(b, clock)['er-coupon'];
  await src.load({ seeded: true });
  clock.t += 2 * 60_000; b.reads.length = 0;
  await src.load({ seeded: true });
  assert.ok(!b.reads.includes(24));
});

test('쿠폰 대상: 첫 기억 때는 오래된 쿠폰 글도 읽고, 하나라도 못 읽으면 오류(불완전하게 기억하지 않는다)', async () => {
  const posts = { event: [{ id: 25, title: '시즌 쿠폰', at: NOW - 400 * HOUR, body: '쿠폰 번호 : OLDCODE99' }], news: [filler] };
  assert.deepStrictEqual((await sourcesOf(board(posts), { t: NOW })['er-coupon'].load({ seeded: false })).map(e => e.code), ['OLDCODE99']);
  await assert.rejects(sourcesOf(board({ ...posts, fail: new Set([25]) }), { t: NOW })['er-coupon'].load({ seeded: false }), /접속 실패/);
  await assert.rejects(sourcesOf(board({ ...posts, fail: new Set(['news']) }), { t: NOW })['er-coupon'].load({ seeded: false }), /접속 실패/);
});

test('쿠폰 대상: 기억이 끝난 뒤에는 글 하나·게시판 하나가 실패해도 나머지를 알리고, 못 읽은 글은 다음에 다시 읽는다', async () => {
  const fail = new Set([26, 'news']);
  const b = board({ event: [{ id: 26, title: '쿠폰 A', at: NOW - HOUR, body: '쿠폰 번호 : AAAA1111' }, { id: 27, title: '쿠폰 B', at: NOW - HOUR, body: '쿠폰 번호 : BBBB2222' }], news: [filler], fail });
  const clock = { t: NOW };
  const src = sourcesOf(b, clock)['er-coupon'];
  assert.deepStrictEqual((await src.load({ seeded: true })).map(e => e.code), ['BBBB2222']);
  fail.clear(); clock.t += 2 * 60_000;
  assert.deepStrictEqual((await src.load({ seeded: true })).map(e => e.code).sort(), ['AAAA1111', 'BBBB2222']);
  fail.add('news').add('event');
  await assert.rejects(src.load({ seeded: true }), /접속 실패/, '두 게시판이 다 막히면 오류로 남긴다');
});

test('쿠폰 대상: 코드가 이미 나온 쿠폰 글은 20분에 한 번만 다시 읽는다', async () => {
  const b = board({ event: [{ id: 28, title: '쿠폰 안내', at: NOW - HOUR, body: '쿠폰 번호 : DONECODE1' }], news: [filler] });
  const clock = { t: NOW };
  const src = sourcesOf(b, clock)['er-coupon'];
  await src.load({ seeded: true });
  clock.t += 2 * 60_000; b.reads.length = 0;
  await src.load({ seeded: true });
  assert.ok(!b.reads.includes(28));
  clock.t += 20 * 60_000;
  await src.load({ seeded: true });
  assert.ok(b.reads.includes(28));
});

test('쿠폰 대상: 글 본문 자리를 못 찾으면 읽지 못한 것으로 본다(첫 기억을 망치지 않는다)', async () => {
  const b = board({ event: [{ id: 29, title: '쿠폰 안내', at: NOW - HOUR }], news: [filler] });
  const inner = b.fetchText;
  b.fetchText = async url => (/news\/29/.test(url) ? '<html>점검 중</html>' : inner(url));
  await assert.rejects(sourcesOf(b, { t: NOW })['er-coupon'].load({ seeded: false }), /본문/);
});

test('쿠폰: 글자가 없는 번호(전화·신고 번호)는 코드가 아니다', () => {
  const post = { title: '쿠폰 입력 오류 안내', summary: '' };
  assert.deepStrictEqual(parseErCoupons('쿠폰이 안 되면\n고객센터 전화 번호 : 1661-1234\n통신판매업 신고 번호 : 2019-경기성남-0001', post), []);
  assert.deepStrictEqual(parseErCoupons('쿠폰 번호 : 2027LUMIA', post).map(c => c.code), ['2027LUMIA']);
});

test('쿠폰 대상: 글을 못 읽으면 나머지는 그대로 돌려주면서 문제를 알리고, 세 번 뒤에는 20분마다만 다시 읽는다', async () => {
  const b = board({ event: [filler, { id: 5, title: '쿠폰 안내', at: NOW - HOUR, body: '쿠폰 코드 : GOOD2026' }], news: [{ ...filler, id: 2 }] });
  const clock = { t: NOW };
  const { 'er-coupon': src } = sourcesOf(b, clock);
  await src.load({ seeded: false });
  b.lists.event.push({ id: 6, title: '새 쿠폰', at: NOW, body: '쿠폰 코드 : LATE2026' });
  b.fail.add(6);
  const round = async () => { const warned = []; b.reads.length = 0; const r = await src.load({ seeded: true, warn: e => warned.push(e.message) }); return { codes: r.map(e => e.code), warned, tried: b.reads.includes(6) }; };
  for (let i = 0; i < 3; i++) { assert.deepStrictEqual(await round(), { codes: ['GOOD2026'], warned: ['접속 실패'], tried: true }, `${i}번째`); clock.t += 120_000; }
  assert.deepStrictEqual(await round(), { codes: ['GOOD2026'], warned: ['접속 실패'], tried: false }, '쉬는 동안에도 문제가 남아 있다고 알린다');
  clock.t += 20 * 60_000;
  b.fail.delete(6);
  assert.deepStrictEqual(await round(), { codes: ['GOOD2026', 'LATE2026'], warned: [], tried: true });
});

test('쿠폰·점검 대상: 게시판 하나가 막히면 나머지로 계속하면서 문제를 알린다', async () => {
  const b = board({ event: [filler], news: [{ id: 7, title: '서버 점검 안내', at: NOW }] });
  const src = sourcesOf(b, { t: NOW });
  for (const id of ['er-coupon', 'er-maint']) await src[id].load({ seeded: false });
  b.fail.add('event');
  for (const id of ['er-coupon', 'er-maint']) {
    const warned = [];
    await src[id].load({ seeded: true, warn: e => warned.push(e.message) });
    assert.deepStrictEqual(warned, ['접속 실패'], id);
  }
});

test('갤러리 대상: 서로 다른 글 3개를 잇달아 못 읽으면 문제를 알리고, 하나라도 읽으면 풀린다', async () => {
  const g = gallery([{ no: 101, title: '쿠폰 A', body: '쿠폰 코드 : AAAA2026' }]);
  const src = tipOf(g, { t: NOW });
  await src.load({ seeded: false });
  const round = async () => { const warned = []; await src.load({ seeded: true, warn: e => warned.push(e.message) }); return warned.length; };
  g.rows.push({ no: 102, title: '쿠폰 B', body: null }, { no: 103, title: '쿠폰 C', body: null });
  assert.strictEqual(await round(), 0, '글 한두 개는 삭제된 것일 수 있다');
  g.rows.push({ no: 104, title: '쿠폰 D', body: null });
  assert.strictEqual(await round(), 1);
  g.rows.push({ no: 105, title: '쿠폰 E', body: '쿠폰 코드 : EEEE2026' });
  assert.strictEqual(await round(), 0);
});

test('쿠폰 카드: 코드 블록·보상·기간·그림·원문 버튼', () => {
  const s = sourcesOf(board({}), { t: NOW })['er-coupon'];
  const p = buildCouponPayload(s, { key: 'k', title: '연말 쿠폰', url: 'https://playeternalreturn.com/posts/news/4000?hl=ko-KR', at: Date.parse('2026-12-04T03:00:00Z'), code: 'ER2026END', reward: 'NP 200', expires: '12월 7일까지', image: 'https://cdn/x.png' });
  const t = textOf(p);
  for (const part of ['🎁 **이터널 리턴** · 새 쿠폰', '```\\nER2026END\\n```', '**보상** NP 200', '**기간** 12월 7일까지', 'https://cdn/x.png', '12월 4일 게시', 'posts/news/4000']) assert.ok(t.includes(part), part);
  assert.deepStrictEqual(p.allowedMentions, { parse: [] });
  const bare = textOf(buildCouponPayload(s, { key: 'k', title: 't', url: 'https://x/', at: null, code: 'ABCD', reward: null, expires: null, image: null }));
  assert.ok(!bare.includes('null') && !bare.includes('보상'), '모르는 값은 줄을 빼고 그린다');
});

// ── 갤러리 제보 ──
test('갤러리 목록·본문: 번호·제목·공지 여부·시각, 본문은 글 자리 안쪽만', () => {
  const rows = parseGalleryRows(galleryList([{ no: 9, title: '쿠폰 모음집', notice: true }, { no: 10, title: '지금 쿠폰 &amp; 떴다', when: '2026-12-04 20:30:00' }]));
  assert.deepStrictEqual(rows.map(r => [r.no, r.title, r.notice]), [[9, '쿠폰 모음집', true], [10, '지금 쿠폰 & 떴다', false]]);
  assert.strictEqual(rows[1].at, Date.parse('2026-12-04T11:30:00Z'), '한국 시각으로 읽는다');
  const text = parseGalleryPost(galleryPost('지금 쿠폰 코드 : <b>ER2026HOT</b> 입력하셈<div>안쪽</div>끝'));
  assert.strictEqual(text, '지금 쿠폰 코드 : ER2026HOT 입력하셈\n안쪽\n끝');
  assert.strictEqual(parseGalleryPost('<html>막힘</html>'), null);
});

test('갤러리 코드: 쿠폰 말 바로 뒤이거나, 보상 줄이 따라오는 홀로 선 줄만', () => {
  const codes = t => extractGalleryCodes(t).map(c => c.code);
  assert.deepStrictEqual(codes('쿠번 FRESH2026 ㄱㄱ'), ['FRESH2026']);
  assert.deepStrictEqual(extractGalleryCodes('newplayerboost\n구성품 - 5000 A-COIN\n기한 : 12월 31일'), [{ code: 'newplayerboost', reward: '5000 A-COIN', expires: '12월 31일' }]);
  assert.deepStrictEqual(extractGalleryCodes('- 쿠폰 번호: ER2026END\n- 쿠폰 리워드: NP 200\n- 쿠폰 유효 기간: 12월 7일'), [{ code: 'ER2026END', reward: 'NP 200', expires: '12월 7일' }]);
  for (const no of ['쿠폰 어디서 받음?\n코드 있음?', '쿠폰 떴음?\n디스코드 abcdef123 들어오셈', '쿠폰 코드 https://youtube.com/abcdef123', '쿠폰 번호 20261229', 'justaword1\n그냥 글']) assert.deepStrictEqual(codes(no), [], no);
});

const tipOf = (g, clock) => createErSources({ fetchText: g.fetchText, now: () => clock.t }).find(s => s.id === 'er-tip');
test('갤러리 대상: 쿠폰 제목 글과 고정 글만 읽고, 읽은 글은 다시 읽지 않는다(고정 글은 5분마다)', async () => {
  const g = gallery([{ no: 5, title: '쿠폰 모음집', notice: true, body: '쿠폰 코드 : KNOWN111' }, { no: 101, title: '쿠폰 떴다', body: '코드: FRESH2026 개꿀' }, { no: 100, title: '점심 뭐먹음', body: '쿠폰 코드 : HIDDEN11' }]);
  const clock = { t: NOW };
  const src = tipOf(g, clock);
  assert.strictEqual(src.pollMs, 60_000);
  const list = await src.load({ seeded: true });
  assert.deepStrictEqual(list.map(e => e.key).sort(), ['er-code-FRESH2026', 'er-code-KNOWN111']);
  const tip = list.find(e => e.code === 'FRESH2026');
  assert.strictEqual(tip.url, 'https://gall.dcinside.com/mgallery/board/view/?id=bser&no=101');
  g.reads.length = 0; clock.t += 60_000;
  await src.load({ seeded: true });
  assert.deepStrictEqual(g.reads, ['list']);
  g.reads.length = 0; clock.t += 5 * 60_000;
  await src.load({ seeded: true });
  assert.deepStrictEqual(g.reads, ['list', 5]);
});

test('갤러리 대상: 제목에 적힌 코드도 읽는다', async () => {
  const g = gallery([{ no: 101, title: '쿠폰 ER2026HOT 떴다', body: 'ㄱㄱ' }]);
  assert.deepStrictEqual((await tipOf(g, { t: NOW }).load({ seeded: true })).map(e => e.code), ['ER2026HOT']);
});

test('갤러리 대상: 막힌 화면이면 오류, 첫 기억 때 글을 못 읽어도 오류, 그 뒤 삭제된 글은 세 번까지만 다시 읽는다', async () => {
  const g = gallery([{ no: 101, title: '쿠폰 떴다', body: null }]);
  const clock = { t: NOW };
  await assert.rejects(tipOf(g, clock).load({ seeded: false }), /본문/);
  const src = tipOf(g, clock);
  for (let i = 0; i < 6; i++) { assert.deepStrictEqual(await src.load({ seeded: true }), []); clock.t += 60_000; }
  assert.strictEqual(g.reads.filter(r => r === 101).length, 1 + 3);
  g.blocked = true;
  await assert.rejects(src.load({ seeded: true }), /갤러리/);
});

test('갤러리 대상: 쿠폰 제목 글이 쏟아져도 한 번에 6개까지만 읽고 나머지는 다음 차례에', async () => {
  const g = gallery(Array.from({ length: 9 }, (_, i) => ({ no: 200 + i, title: '쿠폰', body: `쿠폰 코드 : SPAMCODE${i}` })));
  const clock = { t: NOW };
  const src = tipOf(g, clock);
  assert.strictEqual((await src.load({ seeded: true })).length, 6);
  clock.t += 60_000;
  assert.strictEqual((await src.load({ seeded: true })).length, 9);
});

test('제보 카드: 항상 "공식 확인 전", 회색, 그림 없음, 글쓴이가 넣은 링크·서식은 풀지 않는다', async () => {
  const g = gallery([{ no: 101, title: '**쿠폰** [여기](https://evil.example) 떴다', body: '쿠폰 코드 : FRESH2026<br>보상 : [선물](https://evil.example/x) &lt;@123&gt;' }]);
  const src = tipOf(g, { t: NOW });
  const [tip] = await src.load({ seeded: true });
  const p = src.buildCard(src, tip);
  assert.strictEqual(p.components[0].toJSON().accent_color, 0x868e96);
  const t = textOf(p);
  assert.ok(t.includes('👀 **이터널 리턴** · 갤러리 쿠폰 제보 (공식 확인 전)'));
  assert.ok(t.includes('```\\nFRESH2026\\n```'));
  assert.ok(!t.includes('evil.example') && !t.includes(' <@123>') && !t.includes('새 쿠폰'));
  assert.ok(!p.components[0].toJSON().components.some(c => c.type === 12), '그림 없음');
});

(async () => {
  for (const t of tests) {
    try { await t.fn(); passed++; console.log('  ✅', t.name); } catch (err) { console.error('  ❌', t.name, '\n', err); process.exitCode = 1; }
  }
  console.log(`${passed}/${tests.length} 통과`);
})();
