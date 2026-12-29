// 이리갤러리.js — 디시인사이드 이터널 리턴 갤러리(id=bser)에서 쿠폰 제보를 읽는다(윤수봇 bot/er/community.py 를 옮긴 것).
// 아무나 글을 쓸 수 있어 가짜 코드일 수 있다. 그래서 여기서 나온 코드는 언제나 "공식 확인 전" 카드로만 알린다(이리소식.js).
// 목록 한 장만 읽고 제목에 쿠폰 말이 든 글과 "쿠폰 모음집" 같은 고정 글만 열어 본다.

const { htmlToText } = require('./이리글');

const BASE = 'https://gall.dcinside.com/mgallery/board';
const LIST_URL = `${BASE}/lists/?id=bser&page=1`;
const viewUrl = no => `${BASE}/view/?id=bser&no=${no}`;
// 디시는 짧은 User-Agent 에 확인 화면을 준다. 윤수봇이 쓰던 헤더 그대로.
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36', Referer: `${BASE}/lists/?id=bser` };

const NOTICE_RECHECK_MS = 5 * 60_000;  // 고정 글(쿠폰 모음집)은 관리자가 고쳐 쓰므로 가끔 다시 읽는다
const READS_PER_ROUND = 6;             // 쿠폰 제목 글이 쏟아져도 한 번에 이만큼만
const MAX_TRIES = 3;                   // 못 읽는 글(삭제됨)은 이만큼만 다시 시도
const BLOCKED_POSTS = 3;               // 한두 개는 삭제된 글이지만, 서로 다른 글을 이만큼 잇달아 못 읽으면 막힌 것으로 본다
const MAX_BODY_CHARS = 40_000;         // 코드는 글 앞쪽에 있다 — 300KB 페이지를 전부 풀지 않는다
const MAX_CODES = 6;

const isCouponTitle = title => /쿠폰|쿠번|쿠뽕|(?<!디스)코드/.test(title);

function parseGalleryRows(html) {
  const rows = [];
  for (const [, head, body] of html.matchAll(/(<tr class="ub-content[^>]*>)([\s\S]*?)<\/tr>/g)) {
    const no = /data-no="(\d+)"/.exec(head);
    const title = /<td class="gall_tit[^>]*>\s*<a [^>]*>([\s\S]*?)<\/a>/.exec(body);
    if (!no || !title) continue;
    const when = /class="gall_date"[^>]*title="(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)"/.exec(body);
    rows.push({
      no: Number(no[1]), title: htmlToText(title[1]).replace(/\n/g, ' '), notice: head.includes('data-type="icon_notice"'),
      at: when ? Date.parse(`${when[1]}T${when[2]}+09:00`) : null,
    });
  }
  return rows;
}

// 글 본문(write_div 안쪽). 그 자리가 없으면(막힘·삭제) null.
function parseGalleryPost(html) {
  const start = html.search(/<div\b[^>]*class="write_div"/);
  if (start < 0) return null;
  const open = html.indexOf('>', start) + 1;
  const body = html.slice(open, open + MAX_BODY_CHARS);
  let depth = 1, end = body.length;
  for (const m of body.matchAll(/<(\/?)div\b[^>]*>/gi)) {
    depth += m[1] ? -1 : 1;
    if (!depth) { end = m.index; break; }
  }
  return htmlToText(body.slice(0, end).replace(/<[^>]*$/, ''));
}

const TOKEN = '[A-Za-z0-9][A-Za-z0-9-]{5,39}';
// "쿠폰 코드 : ABC123", "쿠번 ABC123", "코드는 ABC123" — 코드가 그 말 바로 뒤에 붙어 있어야 한다
const NEAR_RE = new RegExp(`(?:쿠폰\\s*코드|쿠폰\\s*번호|쿠번|쿠폰|(?<!디스)코드|번호)\\s*(?:는|은|[:：=-])?\\s*[\`'"“‘(\\[]?\\s*(${TOKEN})(?![A-Za-z0-9-])`, 'g');
// 코드만 홀로 적힌 줄은 다음 줄이 보상·기한일 때만("newplayerboost" / "구성품 - 5000 A-COIN")
const BARE_RE = new RegExp(`^(${TOKEN})$`);
const GIVES_RE = /^(?:쿠폰\s*)?(?:구성품|보상|리워드|지급)\s*[:：-]\s*(.+)$/;
const UNTIL_RE = /^(?:쿠폰\s*)?(?:기한|(?:(?:유효|사용)\s*)?기간)\s*[:：-]\s*(.+)$/;
const NOT_CODES = new Set(['youtube', 'discord', 'twitter', 'dcinside']);

function extractGalleryCodes(text) {
  const lines = text.replace(/https?:\/\/\S+/g, ' ').split('\n').map(l => l.replace(/^[\s\-*•·]+/, '').trim());
  const found = new Map();
  const add = (code, from) => {
    const id = code.toUpperCase();
    if (found.has(id) || !/[A-Za-z]/.test(code) || NOT_CODES.has(code.toLowerCase())) return;
    const near = lines.slice(from, from + 4);
    const pick = re => { for (const l of near) { const m = re.exec(l); if (m) return m[1].trim(); } return null; };
    found.set(id, { code, reward: pick(GIVES_RE), expires: pick(UNTIL_RE) });
  };
  lines.forEach((line, i) => {
    const bare = BARE_RE.exec(line), next = lines[i + 1] ?? '';
    if (bare && (GIVES_RE.test(next) || UNTIL_RE.test(next))) { add(bare[1], i + 1); return; }
    for (const m of line.matchAll(NEAR_RE)) add(m[1], i);
  });
  return [...found.values()].slice(0, MAX_CODES);
}

// load({ seeded, warn }) → [{ code, reward, expires, title, url, at }]. seeded 가 false 면 첫 기억 중이라 하나라도 못 읽으면 오류.
function createGalleryReader({ fetchText, now }) {
  const read = new Map(); // 글 번호 → { at: 읽은 시각, tries, tips }
  const unread = new Map(); // 마지막으로 하나라도 읽은 뒤 못 읽은 글 번호 → 오류
  const due = row => {
    const rec = read.get(row.no);
    if (!rec) return true;
    if (row.notice) return now() - rec.at >= NOTICE_RECHECK_MS;
    return !rec.tips && rec.tries < MAX_TRIES;
  };
  async function readTips(row) {
    const text = parseGalleryPost(await fetchText(viewUrl(row.no), HEADERS));
    if (text == null) throw new Error(`갤러리 글 본문을 찾지 못함 (${viewUrl(row.no)})`);
    // 고정 글은 오래전에 쓴 글을 고쳐 쓰는 것이라 게시 날짜를 적지 않는다
    return extractGalleryCodes(`${row.title}\n${text}`).map(c => ({ ...c, title: row.title, url: viewUrl(row.no), at: row.notice ? null : row.at }));
  }
  return async ({ seeded, warn = () => {} }) => {
    const rows = parseGalleryRows(await fetchText(LIST_URL, HEADERS));
    if (!rows.length) throw new Error('갤러리 글 목록을 읽지 못함(접속이 막혔거나 구조가 바뀌었을 수 있음)');
    const todo = rows.filter(r => isCouponTitle(r.title) && due(r));
    let anyRead = false;
    for (const row of seeded ? todo.slice(0, READS_PER_ROUND) : todo) {
      const prev = read.get(row.no);
      try {
        read.set(row.no, { at: now(), tries: 0, tips: await readTips(row) });
        anyRead = true;
      } catch (err) {
        if (!seeded) throw err;
        read.set(row.no, { at: now(), tries: (prev?.tries ?? 0) + 1, tips: prev?.tips ?? null });
        unread.set(row.no, err);
      }
    }
    if (anyRead) unread.clear();
    const listed = new Set(rows.map(r => r.no));
    for (const no of read.keys()) if (!listed.has(no)) { read.delete(no); unread.delete(no); }
    if (unread.size >= BLOCKED_POSTS) warn([...unread.values()].at(-1));
    return [...read.values()].flatMap(r => r.tips ?? []);
  };
}

module.exports = { parseGalleryRows, parseGalleryPost, extractGalleryCodes, createGalleryReader };
