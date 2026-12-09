// 패치노트.js — 롤·발로란트·오버워치(넥슨)·배틀그라운드 공식 홈페이지를 지켜보다가 "새 패치노트"나 "새 점검 공지"가 올라오면
// 지정 채널(PATCHNOTE_CHANNEL_ID)에 컴포넌트 v2 카드로 알린다.
// (점검: 롤·발로란트는 라이엇 서버 상태 JSON, 배그는 공지 중 "점검" 제목. 오버워치 점검은 공식 목록을 못 찾아 아직 없음)
//
// 호스팅(CPU 25% / RAM 256MB)에 맞춘 설계:
//  - 추가 패키지 없음(Node 내장 fetch + JSON/정규식만).
//  - 게임 4개를 동시에 읽지 않고 시작 시각을 엇갈리게 한 뒤 하나씩 차례로 읽는다(10분 간격).
//  - 이미 알린 글은 게임당 최대 300개 키만 DB/patchnote.json에 기록(수 KB).
//  - 읽기에 실패하면 간격을 점점 늘리고(최대 6배) 오류는 로그만 남긴다. 실패해도 공지는 나가지 않는다.
//
// "새 패치노트가 올라왔을 때만" 알리기 위한 안전장치:
//  - 처음 보는 게임은 지금 올라와 있는 글을 전부 '이미 본 것'으로만 기억하고 알리지 않는다(재시작·저장 파일 유실 때 도배 방지).
//  - 목록이 비어 읽히면(사이트 구조 변경) 실패로 취급한다 — 빈 목록을 기억하면 다음에 전부 '새 글'로 보인다.
//  - 한 번에 새 글이 4개 이상이면 구조 변경으로 보고 조용히 기억만 한다. 단 게시 시각이 2일 안인 글(3개까지)은 알린다.
//  - 전송에 성공한 글만 '알림 완료'로 기록한다(실패하면 다음 확인 때 다시 시도).
//  - 게시 시각이 아직 안 된 예약 글은 건너뛴다.

const fs = require('fs');
const path = require('path');
const {
  ContainerBuilder, SectionBuilder, TextDisplayBuilder, ThumbnailBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
} = require('discord.js');
const { PATCHNOTE_CHANNEL_ID, PATCHNOTE_EMOJIS, ALLOWED_CHANNEL_IDS, isTestGuild } = require('../../config');
const { logSystem, logErrorThrottled } = require('../공통/로그');
const { writeJsonIfChanged } = require('../공통/저장');
const { thumbUrlFor } = require('../공통/썸네일');

const STORE_PATH = path.join(__dirname, '..', '..', 'DB', 'patchnote.json');

const POLL_MS = 10 * 60_000;          // 게임마다 이 간격으로 확인(패치는 1~2주에 한 번이라 충분)
const TICK_MS = 60_000;               // 어느 게임이 확인할 차례인지 보는 주기(비교만 해서 거의 공짜)
const STAGGER_MS = 30_000;            // 시작 직후 게임 간 확인 시각 간격
const MAX_BACKOFF = 6;                // 연속 실패 시 간격 최대 배수
// 한 번 실패는 호스팅 쪽 순간 접속 끊김(fetch failed)인 경우가 많아 남기지 않고, 이만큼 연달아 실패해야 로그에 남긴다.
const FAIL_LOG_AFTER = 2;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_BODY_CHARS = 3_000_000;     // 이보다 큰 응답은 읽지 않는다(메모리 보호)
const MAX_SEEN = 300;                 // 게임당 기억할 '이미 알린 글' 키 개수
const MAX_FRESH = 3;                  // 한 번에 이보다 많은 새 글이 보이면 구조 변경으로 본다
const RECENT_MS = 2 * 24 * 60 * 60_000; // 구조 변경으로 봐도 게시 시각이 이 안인 글은 알린다
const KST_MS = 9 * 60 * 60_000;

const LOL_BASE = 'https://www.leagueoflegends.com';
const VALO_BASE = 'https://playvalorant.com';
// 오버워치는 블리자드 공식 사이트보다 국내 서비스사인 넥슨 쪽 패치노트 게시판에 먼저 올라와서 넥슨 페이지를 읽는다.
const OW_BASE = 'https://overwatch.nexon.com';
// 브라우저로 위장하지 않고 봇이라고 밝히는 User-Agent를 보낸다(블리자드 사이트는 'Mozilla/5.0'에 403을 준 적이 있음).
const OW_HEADERS = { 'User-Agent': 'ArcadeBot/1.0 (Discord bot; patch note watcher)' };
const PUBG_API = 'https://api-foc.krafton.com/content/post/news?lang=ko&displayLocationType=NORMAL&category=patch_notes&size=5&page=1';
const PUBG_NEWS = 'https://www.pubg.com/ko/news';

class EmptyListError extends Error {}

// ── 가져오기 ───────────────────────────────────────────────────
// fetch는 접속 단계 실패를 전부 'fetch failed' 한 마디로 던지고 진짜 이유는 err.cause에 둔다
// (ENOTFOUND=DNS 실패, ECONNRESET=연결 끊김, UND_ERR_CONNECT_TIMEOUT=접속 시간 초과 등). 로그에 이유가 보이게 붙인다.
function describeFetchError(err, url) {
  if (err?.name === 'TimeoutError') return `응답 시간 초과(${REQUEST_TIMEOUT_MS / 1000}초) (${url})`;
  const c = err?.cause;
  const why = c ? (c.code || c.message || String(c)) : null;
  return `${err?.message ?? err}${why ? ` [${why}]` : ''} (${url})`;
}

async function fetchText(url, headers = {}) {
  let res;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'ko-KR,ko;q=0.9', ...headers },
      redirect: 'follow',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new Error(describeFetchError(err, url));
  }
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} (${url})`);
    err.status = res.status;
    throw err;
  }
  if (Number(res.headers.get('content-length')) > MAX_BODY_CHARS) throw new Error(`응답이 너무 큼 (${url})`);
  const text = await res.text();
  if (text.length > MAX_BODY_CHARS) throw new Error(`응답이 너무 큼 (${url})`);
  return text;
}

// ── 파싱(순수 함수 — 테스트 대상) ─────────────────────────────────
// 글 하나: { key, title, url, at(ms 또는 null) }

// 롤·발로란트(라이엇 뉴스 페이지): 페이지에 박힌 __NEXT_DATA__ JSON 안에서 "패치 노트" 제목의 글을 찾는다.
function parseRiotPatches(html, base) {
  const start = html.indexOf('<script id="__NEXT_DATA__"');
  if (start < 0) return [];
  const open = html.indexOf('>', start);
  const end = html.indexOf('</script>', open);
  if (open < 0 || end < 0) return [];
  let data;
  try { data = JSON.parse(html.slice(open + 1, end)); } catch { return []; }
  const found = new Map();
  const stack = [data];
  while (stack.length) {
    const x = stack.pop();
    if (Array.isArray(x)) { for (const v of x) stack.push(v); continue; }
    if (!x || typeof x !== 'object') continue;
    const url = x.action?.payload?.url;
    if (typeof x.title === 'string' && x.title.includes('패치 노트') && typeof url === 'string') {
      const full = url.startsWith('http') ? url : base + url;
      const stamp = Date.parse(x.analytics?.publishDate ?? '');
      const at = Number.isNaN(stamp) ? null : stamp;
      const prev = found.get(full);
      // 같은 글이 목록에 여러 번 나올 수 있다(그중 일부만 게시 시각을 가짐) — 비어 있던 시각을 채운다
      if (!prev) found.set(full, { key: full, title: x.title.trim(), url: full, at });
      else if (prev.at == null && at != null) prev.at = at;
    }
    for (const v of Object.values(x)) if (v && typeof v === 'object') stack.push(v);
  }
  return [...found.values()];
}

// 오버워치(넥슨): 패치노트 게시판 페이지에 박힌 __NUXT_DATA__ JSON에서 글을 찾는다.
// 이 JSON은 Nuxt가 쓰는 납작한 배열이라, 글 객체의 각 값은 실제 값이 아니라 배열 안 위치(번호)다.
// 제목 "오버워치 패치 노트 – YYYY년 M월 D일"(대시는 -, – 둘 다 쓰임)인 글만 고르고, 키는 날짜로 만든다
// (예전 블리자드 사이트를 읽을 때와 같은 키라 바꿔 탈 때 이미 알린 패치를 다시 알리지 않는다).
const OW_TITLE = /패치 노트\s*[-–—]\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/;
function parseOverwatchPatches(html, base = OW_BASE) {
  const start = html.indexOf('id="__NUXT_DATA__"');
  if (start < 0) return [];
  const open = html.indexOf('>', start);
  const end = html.indexOf('</script>', open);
  if (open < 0 || end < 0) return [];
  let arr;
  try { arr = JSON.parse(html.slice(open + 1, end)); } catch { return []; }
  if (!Array.isArray(arr)) return [];
  const at = (i) => (Number.isInteger(i) ? arr[i] : undefined);
  const found = new Map();
  for (const x of arr) {
    if (!x || typeof x !== 'object' || Array.isArray(x) || !('newsNo' in x) || !('title' in x)) continue;
    const newsNo = at(x.newsNo), title = at(x.title);
    if (!Number.isInteger(newsNo) || typeof title !== 'string') continue;
    const m = title.match(OW_TITLE);
    if (!m) continue;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const key = `ow-${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (!found.has(key)) found.set(key, { key, title: title.trim(), url: `${base}/news/patchnotes/${newsNo}`, at: Date.UTC(y, mo - 1, d) - KST_MS });
  }
  return [...found.values()];
}

// 배틀그라운드: 공식 사이트가 쓰는 JSON 목록(category로 분류가 나뉘어 온다). 예약 글(displayStartTime 미래)은 뺀다.
// 패치노트는 category=patch_notes 그대로, 점검은 category=notice(공지) 중 제목에 "점검"이 든 글만 쓴다.
const PUBG_LABELS = { label_pc: 'PC', label_console: '콘솔' };
function parsePubgPatches(jsonText, now = Date.now(), { category = 'patch_notes', titleHas = null } = {}) {
  let posts;
  try { posts = JSON.parse(jsonText)?._embedded?.post; } catch { return []; }
  if (!Array.isArray(posts)) return [];
  const out = [];
  for (const p of posts) {
    if (!p || p.postId == null || typeof p.title !== 'string') continue;
    if (p.category && p.category !== category) continue;
    if (titleHas && !p.title.includes(titleHas)) continue;
    const at = Date.parse(String(p.displayStartTime ?? '').replace(' ', 'T') + '+09:00');
    if (!Number.isNaN(at) && at > now) continue; // 아직 공개 전인 예약 글
    const platforms = (p.labels ?? []).map(l => PUBG_LABELS[l]).filter(Boolean);
    out.push({
      key: `pubg-${p.postId}`, title: p.title.trim(), url: `${PUBG_NEWS}/${p.postId}`,
      at: Number.isNaN(at) ? null : at, note: platforms.join(' · ') || null,
    });
  }
  return out;
}

// 롤·발로란트 점검: 라이엇이 공개한 서버 상태 JSON의 maintenances 목록(점검이 없으면 비어 있는 게 정상).
// 글 번호(id)로 새 점검을 구분하고 제목은 한국어 > 영어 > 첫 번째 순으로 고른다. 장애(incidents)는 점검이 아니라 다루지 않는다.
function parseRiotMaintenances(jsonText, statusUrl) {
  let list;
  try { list = JSON.parse(jsonText)?.maintenances; } catch { return []; }
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const m of list) {
    if (!m || m.id == null) continue;
    const titles = Array.isArray(m.titles) ? m.titles : [];
    const t = titles.find(x => x?.locale === 'ko_KR') ?? titles.find(x => x?.locale === 'en_US') ?? titles[0];
    const title = typeof t?.content === 'string' && t.content.trim() ? t.content.trim() : '점검 안내';
    const at = Date.parse(m.created_at ?? '');
    out.push({ key: `maint-${m.id}`, title, url: statusUrl, at: Number.isNaN(at) ? null : at });
  }
  return out;
}

// ── 게임별 로더 ────────────────────────────────────────────────
async function loadOverwatch() {
  return parseOverwatchPatches(await fetchText(`${OW_BASE}/news/patchnotes`, OW_HEADERS), OW_BASE);
}

const PATCH = 'patch', MAINTENANCE = 'maintenance';
const PUBG_HEADERS = { 'Service-Namespace': 'PUBG_OFFICIAL', 'Service-Game': 'pubg' };
const LOL_STATUS = 'https://lol.secure.dyn.riotcdn.net/channels/public/x/status/kr1.json';
const VALO_STATUS = 'https://valorant.secure.dyn.riotcdn.net/channels/public/x/status/kr.json';
const PUBG_NOTICE_API = 'https://api-foc.krafton.com/content/post/news?lang=ko&displayLocationType=NORMAL&category=notice&size=10&page=1';

// 확인 대상(게임 × 종류). id는 저장 기록의 키라서 바꾸면 처음부터 다시 기억만 한다.
// allowEmpty: 점검처럼 "비어 있는 게 정상"인 목록은 빈 결과를 오류로 보지 않는다.
const GAMES = [
  { id: 'lol', kind: PATCH, name: '리그 오브 레전드', color: 0xc89b3c, emojiId: PATCHNOTE_EMOJIS.lol,
    load: async () => parseRiotPatches(await fetchText(`${LOL_BASE}/ko-kr/news/tags/patch-notes/`), LOL_BASE) },
  { id: 'lol-maint', kind: MAINTENANCE, allowEmpty: true, name: '리그 오브 레전드', color: 0xc89b3c, emojiId: PATCHNOTE_EMOJIS.lol,
    load: async () => parseRiotMaintenances(await fetchText(LOL_STATUS), 'https://status.riotgames.com/lol?region=kr1&locale=ko_KR') },
  { id: 'valorant', kind: PATCH, name: '발로란트', color: 0xff4655, emojiId: PATCHNOTE_EMOJIS.valorant,
    load: async () => parseRiotPatches(await fetchText(`${VALO_BASE}/ko-kr/news/tags/patch-notes/`), VALO_BASE) },
  { id: 'valorant-maint', kind: MAINTENANCE, allowEmpty: true, name: '발로란트', color: 0xff4655, emojiId: PATCHNOTE_EMOJIS.valorant,
    load: async () => parseRiotMaintenances(await fetchText(VALO_STATUS), 'https://status.riotgames.com/valorant?region=kr&locale=ko_KR') },
  { id: 'overwatch', kind: PATCH, name: '오버워치', color: 0xf99e1a, emojiId: PATCHNOTE_EMOJIS.overwatch, load: () => loadOverwatch() },
  { id: 'pubg', kind: PATCH, name: '배틀그라운드', color: 0xf2a900, emojiId: PATCHNOTE_EMOJIS.pubg,
    load: async () => parsePubgPatches(await fetchText(PUBG_API, PUBG_HEADERS)) },
  { id: 'pubg-maint', kind: MAINTENANCE, allowEmpty: true, name: '배틀그라운드', color: 0xf2a900, emojiId: PATCHNOTE_EMOJIS.pubg,
    load: async () => parsePubgPatches(await fetchText(PUBG_NOTICE_API, PUBG_HEADERS), Date.now(), { category: 'notice', titleHas: '점검' }) },
];

// ── 공지 카드(컴포넌트 v2) ──────────────────────────────────────
function kstDayText(at) {
  if (at == null) return null;
  const d = new Date(at + KST_MS);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 게시`;
}

function buildPatchNotePayload(game, entry) {
  const title = entry.title.length > 200 ? `${entry.title.slice(0, 199)}…` : entry.title;
  const head = game.kind === MAINTENANCE ? `🛠️ **${game.name}** · 점검 공지` : `📢 **${game.name}** · 새 패치노트`;
  const lines = [
    new TextDisplayBuilder().setContent(`-# ${head}`),
    new TextDisplayBuilder().setContent(`### ${title}`),
  ];
  const sub = [kstDayText(entry.at), entry.note].filter(Boolean).join(' · ');
  if (sub) lines.push(new TextDisplayBuilder().setContent(`-# ${sub}`));

  const container = new ContainerBuilder().setAccentColor(game.color);
  if (game.emojiId) {
    // 내전/모집과 같은 여백 넣은 썸네일(공통/썸네일.js) — 준비 전이면 원래 이모지 그림
    const thumb = new ThumbnailBuilder().setURL(thumbUrlFor(game.emojiId)).setDescription(game.name);
    container.addSectionComponents(new SectionBuilder().addTextDisplayComponents(...lines).setThumbnailAccessory(thumb));
  } else {
    container.addTextDisplayComponents(...lines);
  }
  container.addActionRowComponents(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('내용 보기').setEmoji('🔗').setURL(entry.url),
  ));
  return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

// ── 감시 ───────────────────────────────────────────────────────
// deps: games(로더 목록), send(game, entry), storePath, now(), logFail(game, err) — 테스트에서 바꿔 끼운다.
// 로그 문구용: "오버워치 패치노트" / "배틀그라운드 점검 공지"
const gameLabel = (game) => `${game.name} ${game.kind === MAINTENANCE ? '점검 공지' : '패치노트'}`;

function createWatcher({ games, send, storePath = STORE_PATH, now = Date.now, logFail = () => {}, logInfo = () => {}, failLogAfter = FAIL_LOG_AFTER }) {
  let state = {};
  try {
    if (fs.existsSync(storePath)) state = JSON.parse(fs.readFileSync(storePath, 'utf8')) || {};
  } catch (err) {
    // 기록이 없어져도 괜찮다 — 게임마다 처음 읽을 때 '이미 본 것'으로만 기억하고 공지하지 않는다.
    logInfo(`패치노트 기록 읽기 실패(다시 기억만 하고 공지는 하지 않음): ${err?.message ?? err}`);
    state = {};
  }
  const save = () => {
    try { writeJsonIfChanged(storePath, state); } catch (err) { logInfo(`패치노트 기록 저장 실패: ${err?.message ?? err}`); }
  };
  // 일회용 보정(2026-12-09): 오버워치 출처를 넥슨으로 바꿀 때 옛 글과 함께 '이미 본 것'으로 묻힌 12월 9일 패치를
  // 기록에서 한 번만 빼서 다음 확인 때 알리게 한다. 실행 표시(_meta.fixes)를 남겨 다시는 돌지 않는다. 지나면 지워도 된다.
  const FIX_ID = 'ow-2026-12-09-resend';
  if (state.overwatch && !(state._meta?.fixes ?? []).includes(FIX_ID)) {
    state.overwatch.seen = (state.overwatch.seen ?? []).filter(k => k !== 'ow-2026-12-09');
    state._meta ??= { paused: false, day: '', count: 0 };
    state._meta.fixes = [...(state._meta.fixes ?? []), FIX_ID];
    save();
    logInfo('일회용 보정: 오버워치 12월 9일 패치노트를 다시 알리도록 기록에서 뺌');
  }

  const runtime = new Map(games.map((g, i) => [g.id, { nextAt: now() + i * STAGGER_MS, fails: 0, lastAt: null, lastOk: null, lastError: null }]));

  // 관리 화면용 메타: 일시정지 여부와 오늘 보낸 알림 수(KST 날짜가 바뀌면 0부터). 게임 키와 겹치지 않게 '_meta'에 둔다.
  const meta = () => (state._meta ??= { paused: false, day: '', count: 0 });
  const kstDay = () => new Date(now() + KST_MS).toISOString().slice(0, 10);
  const countSent = () => {
    const m = meta();
    if (m.day !== kstDay()) { m.day = kstDay(); m.count = 0; }
    m.count++;
  };

  // 한 게임을 한 번 확인한다. 알린 개수를 돌려준다(처음 기억만 한 경우 0).
  async function checkGame(game) {
    const entries = await game.load();
    if (!entries.length && !game.allowEmpty) throw new EmptyListError('패치노트 목록이 비어 있음(사이트 구조가 바뀌었을 수 있음)');
    const st = state[game.id] ??= { seeded: false, seen: [] };
    const seen = new Set(st.seen);
    if (!st.seeded) {
      st.seen = entries.map(e => e.key).slice(-MAX_SEEN);
      st.seeded = true;
      save();
      return 0;
    }
    let fresh = entries.filter(e => !seen.has(e.key)).sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
    if (!fresh.length) return 0;
    if (fresh.length > MAX_FRESH) {
      // 구조 변경·출처 변경으로 옛 글이 한꺼번에 '새 글'로 보이는 경우: 전부 기억하되, 게시 시각이 최근 RECENT_MS 안인 글은
      // 진짜 새 패치일 수 있어 알린다(그것마저 MAX_FRESH 개를 넘으면 이상한 목록이라 하나도 알리지 않는다).
      const recent = fresh.filter(e => e.at != null && now() - e.at <= RECENT_MS);
      const announce = recent.length <= MAX_FRESH ? recent : [];
      const announceKeys = new Set(announce.map(e => e.key));
      for (const e of fresh) if (!announceKeys.has(e.key)) seen.add(e.key);
      st.seen = [...seen].slice(-MAX_SEEN);
      save();
      logInfo(`${game.name}: 새 글이 한꺼번에 ${fresh.length}개 보여 구조 변경으로 판단, 최근 글 ${announce.length}개만 알리고 나머지는 기억만 함`);
      fresh = announce;
    }
    let sent = 0;
    for (const e of fresh) {
      await send(game, e); // 실패하면 여기서 던져 이 글은 '알림 완료'로 기록되지 않는다
      seen.add(e.key);
      st.seen = [...seen].slice(-MAX_SEEN);
      countSent();
      save();
      sent++;
    }
    return sent;
  }

  let running = false;
  // 차례가 된 게임을 하나씩 확인한다(동시에 읽지 않음).
  async function tick() {
    if (running || meta().paused) return;
    running = true;
    try {
      for (const game of games) {
        const rt = runtime.get(game.id);
        if (now() < rt.nextAt) continue;
        try {
          await checkGame(game);
          if (rt.fails >= failLogAfter) logInfo(`${gameLabel(game)} 확인 다시 정상(연속 실패 ${rt.fails}회 뒤)`);
          rt.fails = 0;
          rt.lastAt = now(); rt.lastOk = true; rt.lastError = null;
        } catch (err) {
          rt.fails++;
          rt.lastAt = now(); rt.lastOk = false; rt.lastError = err?.message ?? String(err);
          if (rt.fails >= failLogAfter) logFail(game, err, rt.fails); // 한 번 실패는 남기지 않는다(FAIL_LOG_AFTER 참고)
        }
        // 연속 실패하면 1배 → 2배 → 4배 → 최대 6배까지 간격을 늘린다
        rt.nextAt = now() + (rt.fails ? POLL_MS * Math.min(MAX_BACKOFF, 2 ** (rt.fails - 1)) : POLL_MS);
      }
    } finally {
      running = false;
    }
  }

  // ── 관리 화면용 ──
  function isPaused() { return !!meta().paused; }
  function setPaused(value) {
    meta().paused = !!value;
    if (!value) for (const rt of runtime.values()) rt.nextAt = Math.min(rt.nextAt, now()); // 재개하면 바로 한 번 확인
    save();
  }
  // 게임별 마지막 확인 결과. 같은 게임의 패치노트·점검은 한 줄로 묶어 보여 주려고 name 기준으로 합칠 수도 있게 원본을 그대로 준다.
  function status() {
    const m = meta();
    const today = m.day === kstDay() ? m.count : 0;
    return {
      paused: !!m.paused,
      today,
      games: games.map(g => {
        const rt = runtime.get(g.id);
        return { id: g.id, name: g.name, kind: g.kind, emojiId: g.emojiId, lastAt: rt.lastAt, ok: rt.lastOk, fails: rt.fails, error: rt.lastError, nextAt: rt.nextAt };
      }),
    };
  }
  // 모든 게임을 지금 바로 한 번씩 확인한다(일시정지 중에는 하지 않음).
  async function checkNow() {
    if (meta().paused) return false;
    for (const rt of runtime.values()) rt.nextAt = 0;
    await tick();
    return true;
  }

  return { checkGame, tick, state: () => state, isPaused, setPaused, status, checkNow };
}

let timer = null;
let active = null; // 실행 중인 { watcher, send } — 관리 명령(/관리)이 상태를 보거나 조작할 때 쓴다
function startPatchNoteWatcher(client) {
  if (timer) return;
  const send = async (_game, entry) => {
    const channel = await client.channels.fetch(PATCHNOTE_CHANNEL_ID);
    if (!channel?.isTextBased()) throw new Error(`패치노트 채널을 찾을 수 없음(${PATCHNOTE_CHANNEL_ID})`);
    await channel.send(buildPatchNotePayload(_game, entry));
    logSystem({ 유형: '패치노트', 내용: `${_game.name} 새 패치노트 공지 — ${entry.title}` });
  };
  const watcher = createWatcher({
    games: GAMES,
    send,
    logFail: (game, err, fails) => logErrorThrottled(`patchnote-${game.id}`, '패치노트', `${gameLabel(game)} 확인 실패(연속 ${fails}회)`, err, {}, 60 * 60_000),
    logInfo: msg => logSystem({ 유형: '패치노트', 내용: msg }),
  });
  active = { watcher, send, client };
  timer = setInterval(() => { watcher.tick().catch(err => console.error('패치노트 확인 오류:', err)); }, TICK_MS);
  timer.unref?.();
  watcher.tick().catch(err => console.error('패치노트 확인 오류:', err));
}

// ── 관리 명령에서 쓰는 조작 ────────────────────────────────────
function getPatchNoteStatus() { return active ? active.watcher.status() : null; }
function setPatchNotePaused(value) { if (!active) return false; active.watcher.setPaused(value); return true; }
async function checkPatchNotesNow() { return active ? active.watcher.checkNow() : false; }
// 테스트 서버의 채널에 "테스트" 카드를 한 장 올려 알림 모양과 봇 권한이 정상인지 확인한다.
// 채널은 새 설정 없이, 허용 채널(ALLOWED_CHANNEL_IDS) 중 테스트 서버(TEST_GUILD_IDS)에 속한 첫 채널을 쓴다.
// 진짜 공지 채널에는 올리지 않고, 이미 알린 글로 기록하지도 않는다.
async function findTestChannel(client) {
  for (const id of ALLOWED_CHANNEL_IDS) {
    const channel = await client.channels.fetch(id).catch(() => null);
    if (channel?.isTextBased?.() && isTestGuild(channel.guildId)) return channel;
  }
  return null;
}

async function sendPatchNoteTest() {
  if (!active) throw new Error('패치노트 감시가 아직 시작되지 않았습니다.');
  const channel = await findTestChannel(active.client);
  if (!channel) throw new Error('테스트 서버의 채널을 찾을 수 없음 — 봇이 테스트 서버에 있는지, 허용 채널(ALLOWED_CHANNEL_IDS)에 그 서버 채널이 있는지 확인하세요.');
  const game = GAMES[0];
  await channel.send(buildPatchNotePayload(game, { key: 'test', title: '[테스트] 패치노트 알림이 정상적으로 도착했어요', url: 'https://discord.com', at: Date.now(), note: '관리자가 보낸 테스트 알림입니다' }));
}

module.exports = {
  getPatchNoteStatus, setPatchNotePaused, checkPatchNotesNow, sendPatchNoteTest,
  startPatchNoteWatcher, createWatcher, buildPatchNotePayload,
  parseRiotPatches, parseOverwatchPatches, parsePubgPatches, parseRiotMaintenances, GAMES, POLL_MS, MAX_BACKOFF, describeFetchError,
};
