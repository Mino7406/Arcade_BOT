// 이리소식.js — 이터널 리턴 공식 홈페이지의 패치노트·점검 공지·쿠폰을 읽는다(윤수봇 bot/er/news.py·coupons.py 를 옮긴 것).
// 여기서는 읽고 고르기만 하고, 언제 확인할지·무엇을 이미 알렸는지는 패치노트.js 의 감시기가 맡는다.
//
// 쿠폰은 글 번호가 아니라 "코드"로 구분한다. 쿠폰 글이 먼저 올라오고 코드가 나중에 추가되거나, 다른 제목의
// 이벤트 글 안에 코드가 들어 있는 경우가 있어서다. 그래서 새 글은 본문까지 읽고, 쿠폰 글은 12시간 동안 다시 읽는다.

const { MediaGalleryBuilder, MediaGalleryItemBuilder } = require('discord.js');
const { PATCHNOTE_EMOJIS } = require('../../config');
const { newsCard, kstDayText, text: textLine } = require('./소식카드');
const { htmlToText, decode } = require('./이리글');
const { createGalleryReader } = require('./이리갤러리');

const BASE = 'https://playeternalreturn.com';
const HEADERS = { Cookie: 'locale=ko_KR' };
const NAME = '이터널 리턴';
const COLOR = 0x2ea6e0, TIP_COLOR = 0x868e96;

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const COUPON_POLL_MS = 2 * MINUTE;
const TIP_POLL_MS = MINUTE;
const RECHECK_MS = 12 * HOUR;          // 쿠폰 글은 이 동안 다시 읽는다(코드가 나중에 추가되는 경우)
const DONE_RECHECK_MS = 20 * MINUTE;   // 코드가 이미 나온 글은 가끔만
const BODY_WINDOW_MS = 3 * 24 * HOUR;  // 제목에 쿠폰이 없는 글은 이 안에 올라온 것만 본문을 읽는다
const MAX_TRIES = 3;                  // 못 읽은 글은 이만큼 바로 다시 읽고, 그 뒤로는 가끔만
const MAX_AGE_MS = 7 * 24 * HOUR;     // 이보다 오래된 글이 새로 보이면 목록이 밀려 올라온 옛 글이다
const PATCH_MAX_FRESH = 6;            // 시즌이 바뀔 때는 패치노트가 여러 편으로 나뉘어 올라온다
const COUPON_MAX_FRESH = 10;           // 한 글에 코드가 여러 개 든 이벤트도 있어 패치노트(3개)보다 넉넉히

// ── 읽기(순수 함수) ─────────────────────────────────────────────
function parseErPosts(jsonText) {
  let list;
  try { list = JSON.parse(jsonText)?.articles; } catch { return []; }
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const a of list) {
    const ko = a?.i18ns?.ko_KR;
    const title = typeof ko?.title === 'string' ? ko.title.trim() : '';
    if (a?.id == null || !title || ko.is_hidden) continue; // 제목이 아직 비어 있는 글은 채워진 뒤에 새 글로 본다
    const at = Date.parse(a.created_at ?? '');
    out.push({ id: a.id, title, summary: ko.summary ?? '', at: Number.isNaN(at) ? null : at, url: `${BASE}/posts/news/${a.id}?hl=ko-KR` });
  }
  return out;
}

const BODY_CLASS = 'er-article-detail__content';
function parseErArticle(html) {
  const start = html.indexOf(BODY_CLASS);
  if (start < 0) return { text: '', images: [] };
  const open = html.indexOf('>', start) + 1;
  const ends = ['er-article-detail__recent', '최근 게시글'].map(m => html.indexOf(m, open)).filter(i => i >= 0);
  const cut = ends.length ? Math.min(...ends) : html.length;
  const body = html.slice(open, cut).replace(/<[^>]*$/, ''); // 잘린 자리의 반쪽 태그
  const images = [...body.matchAll(/<img\b[^>]*?\bsrc="(https:\/\/[^"]+)"/gi)].map(m => decode(m[1]));
  return { text: htmlToText(body), images };
}

const URL_RE = /https?:\/\/\S+/g;
// "코드"는 홀로 있거나 "쿠폰"에 붙어 있어야 한다("디스코드 : …", "전화번호 : …"는 쿠폰 코드가 아니다). 숫자뿐인 것은 전화·신고 번호로 본다
const CODE_RE = /(?:쿠폰\s*|(?<![가-힣A-Za-z]))(?:코드|번호)\s*(?:는|은|:|：)\s*[`'"“‘]?\s*(?=[0-9-]*[A-Za-z])([A-Za-z0-9][A-Za-z0-9-]{3,39})(?![A-Za-z0-9-])/;
const REWARD_RE = /(?:리워드|보상)\s*(?:은|는|:|：)\s*(.+)/;
const EXPIRY_RE = /(?:유효\s*기간|사용\s*기간|기간)\s*(?:은|는|:|：)\s*(.+)/;
const isHeading = l => l.endsWith('쿠폰') && l.length <= 60 && !/[:：]/.test(l); // "…의 선물 쿠폰"처럼 쿠폰 이름만 적힌 줄
const firstMatch = (lines, re) => { for (const l of lines) { const m = re.exec(l); if (m) return m[1].trim(); } return null; };

function parseErCoupons(text, post, images = []) {
  if (!`${post.title}\n${post.summary ?? ''}\n${text}`.includes('쿠폰')) return [];
  const lines = text.replace(URL_RE, ' ').split('\n').map(l => l.trim());
  const hits = [];
  lines.forEach((l, i) => { const m = CODE_RE.exec(l); if (m) hits.push({ i, code: m[1] }); });
  // 쿠폰 하나의 구역: 이름 줄(코드 위 3줄 안)부터 다음 쿠폰 구역 앞까지
  const starts = hits.map(({ i }, n) => {
    const floor = Math.max(n ? hits[n - 1].i + 1 : 0, i - 4);
    for (let j = i - 1; j >= floor; j--) if (isHeading(lines[j])) return j;
    return i;
  });
  const seen = new Set();
  const out = [];
  hits.forEach(({ i, code }, n) => {
    if (seen.has(code.toUpperCase())) return;
    seen.add(code.toUpperCase());
    const block = lines.slice(starts[n], starts[n + 1] ?? lines.length);
    if (n === 0) block.push(...lines.slice(0, starts[0])); // 첫 쿠폰만 위쪽 글에서 보상·기간을 빌린다
    const name = starts[n] !== i ? lines[starts[n]].replace(/^[\s\-*■□●•※▶◆]+/, '') : '';
    out.push({ code, reward: firstMatch(block, REWARD_RE), expires: firstMatch(block, EXPIRY_RE), name: name || post.title, image: images[0] ?? null });
  });
  return out;
}

// 점검을 알리는 제목인가. "점검 이후 바뀌는 확률 정보", "[완료] 서버 점검", "점검 보상"처럼 점검 자체를 알리는 글이 아닌 것은 뺀다.
function isMaintenanceTitle(title) {
  return title.includes('점검') && !/점검\s*(?:이후|후)|완료(?!\s*(?:시간|시각|예정))|보상|쿠폰/.test(title);
}

const codeKey = code => `er-code-${code.toUpperCase()}`; // 대소문자만 다른 코드는 같은 쿠폰

// ── 확인 대상 ───────────────────────────────────────────────────
// load({ seeded, warn }): seeded 가 false 면 첫 기억 중이라, 일부라도 못 읽으면 오류를 던진다(빠뜨린 옛 글이 나중에 새 소식으로 나가지 않게).
// 그 뒤에는 읽은 만큼 돌려주고 warn(오류) 으로 알린다(조용히 멈춘 것을 관리 화면·로그에서 볼 수 있게).
function createErSources({ fetchText, now = Date.now }) {
  const base = { name: NAME, color: COLOR, emojiId: PATCHNOTE_EMOJIS.eternalreturn };
  const loadBoard = async category => {
    const posts = parseErPosts(await fetchText(`${BASE}/api/v1/posts/news?category=${category}&page=1&hl=ko-KR`, HEADERS));
    if (!posts.length) throw new Error(`이터널 리턴 ${category} 목록이 비어 있음(사이트 구조가 바뀌었을 수 있음)`);
    return posts;
  };
  // 새소식·이벤트 두 게시판. 기억이 끝난 뒤에는 한쪽이 막혀도 나머지로 계속한다.
  async function loadBoards({ seeded, warn = () => {} }) {
    const results = await Promise.allSettled(['event', 'news'].map(loadBoard));
    const failed = results.filter(r => r.status === 'rejected');
    if (failed.length && (!seeded || failed.length === results.length)) throw failed[0].reason;
    if (failed.length) warn(failed[0].reason);
    return { posts: results.flatMap(r => r.value ?? []), complete: !failed.length };
  }
  const entryOf = p => ({ key: `er-${p.id}`, title: p.title, url: p.url, at: p.at });

  const read = new Map(); // 본문을 읽은 글 번호 → { at: 읽은 시각, coupons: 알림 목록, error: 마지막에 못 읽었으면 그 오류, tries: 연달아 못 읽은 횟수 }
  const mentions = p => `${p.title}${p.summary}`.includes('쿠폰');
  const ageOf = p => (p.at == null ? 0 : now() - p.at);
  function shouldRead(p) {
    const rec = read.get(p.id);
    if (!rec) return mentions(p) || ageOf(p) < BODY_WINDOW_MS;
    if (rec.error) return rec.tries < MAX_TRIES || now() - rec.at >= DONE_RECHECK_MS;
    if (!mentions(p) || ageOf(p) >= RECHECK_MS) return false;
    return !rec.coupons.length || now() - rec.at >= DONE_RECHECK_MS;
  }
  async function readCoupons(p) {
    const html = await fetchText(p.url, HEADERS);
    if (!html.includes(BODY_CLASS)) throw new Error(`이터널 리턴 글 본문을 찾지 못함 (${p.url})`);
    const { text, images } = parseErArticle(html);
    return parseErCoupons(text, p, images).map(c => ({
      key: codeKey(c.code), title: c.name, url: p.url, at: p.at, code: c.code, reward: c.reward, expires: c.expires, image: c.image,
    }));
  }
  async function loadCoupons({ seeded, warn = () => {} }) {
    const { posts, complete } = await loadBoards({ seeded, warn });
    for (const p of posts) {
      if (!shouldRead(p)) continue;
      try {
        read.set(p.id, { coupons: await readCoupons(p), at: now() });
      } catch (err) {
        if (!seeded) throw err;
        const prev = read.get(p.id); // 기억이 끝난 뒤라면 이 글만 다음 차례에 다시 읽는다
        read.set(p.id, { coupons: prev?.coupons ?? [], at: now(), error: err, tries: (prev?.tries ?? 0) + 1 });
      }
    }
    if (complete) { const ids = new Set(posts.map(p => p.id)); for (const id of read.keys()) if (!ids.has(id)) read.delete(id); }
    const broken = [...read.values()].find(r => r.error);
    if (broken) warn(broken.error);
    const byKey = new Map();
    for (const { coupons } of read.values()) for (const c of coupons) if (!byKey.has(c.key)) byKey.set(c.key, c);
    return [...byKey.values()];
  }

  const loadTips = createGalleryReader({ fetchText, now });

  return [
    { ...base, id: 'er', kind: 'patch', maxAgeMs: MAX_AGE_MS, maxFresh: PATCH_MAX_FRESH, load: async () => (await loadBoard('patchnote')).map(entryOf) },
    { ...base, id: 'er-maint', kind: 'maintenance', allowEmpty: true, maxAgeMs: MAX_AGE_MS,
      load: async opts => (await loadBoards(opts)).posts.filter(p => isMaintenanceTitle(p.title)).map(entryOf) },
    { ...base, id: 'er-coupon', kind: 'coupon', allowEmpty: true, pollMs: COUPON_POLL_MS, maxAgeMs: MAX_AGE_MS, maxFresh: COUPON_MAX_FRESH,
      buildCard: buildCouponPayload, load: loadCoupons },
    // 공식 쿠폰과 키(코드)가 같아, 공식이 이미 알린 코드는 제보로 나가지 않는다. 제보로 먼저 나간 코드는 공식 카드로 한 번 더 나간다.
    { ...base, id: 'er-tip', kind: 'tip', allowEmpty: true, pollMs: TIP_POLL_MS, skipSeenOf: 'er-coupon', statusName: `${NAME} 갤러리`,
      buildCard: buildTipPayload, load: async opts => (await loadTips(opts)).map(t => ({ ...t, key: codeKey(t.code) })) },
  ];
}

// ── 쿠폰 카드 ───────────────────────────────────────────────────
const cut = (s, max) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

function codeCard(game, entry, { head, color, title = entry.title, reward = entry.reward, expires = entry.expires, image }) {
  const facts = [reward && `**보상** ${cut(reward, 300)}`, expires && `**기간** ${cut(expires, 100)}`].filter(Boolean);
  return newsCard({
    game, color, head, title, sub: kstDayText(entry.at), url: entry.url,
    extend: container => {
      container.addTextDisplayComponents(textLine(`\`\`\`\n${entry.code}\n\`\`\``)); // 코드만 든 블록이라 바로 복사된다
      if (facts.length) container.addTextDisplayComponents(textLine(facts.join('\n')));
      if (image) container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(image)));
      container.addTextDisplayComponents(textLine('-# 입력: 게임 안 옵션 → 서비스 → 쿠폰'));
    },
  });
}

function buildCouponPayload(game, entry) {
  return codeCard(game, entry, { head: `🎁 **${game.name}** · 새 쿠폰`, image: entry.image });
}

// 갤러리 글은 아무나 쓰므로 링크는 지우고 디스코드 서식 글자는 그대로 보이게 한다.
const plain = s => s && s.replace(/https?:\/\/[^\s)]+/g, '').replace(/[\\*_~`|<>[\]#]/g, '\\$&').trim();
function buildTipPayload(game, entry) {
  return codeCard(game, entry, {
    head: `👀 **${game.name}** · 갤러리 쿠폰 제보 (공식 확인 전)`, color: TIP_COLOR,
    title: plain(cut(entry.title, 60)) || '쿠폰 제보', reward: plain(entry.reward), expires: plain(entry.expires),
  });
}

module.exports = { parseErPosts, parseErArticle, parseErCoupons, isMaintenanceTitle, createErSources, buildCouponPayload };
