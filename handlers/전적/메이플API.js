// 메이플API.js — 메이플 캐릭터 정보를 받는 두 곳: 넥슨 Open API(openapi.nexon.com, 키 필요)와 공식 랭킹 페이지(키 없이).
// 부르는 주소, 오류를 나누는 규칙, 랭킹 페이지를 읽는 방식은 윤수봇(bot/games/maplechar.py, accounts.maple_data)과 같다.
// 넥슨 API 호출은 전부 요청 대기열(limiter)을 거친다.
// 캐릭터 번호(ocid)는 넥슨이 밖에 드러내지 말라고 한 값이고 키는 비밀이라, 둘 다 메시지·로그·파일 이름에 남기지 않는다.
const BASE = 'https://open.api.nexon.com/maplestory/v1';
const RANKING = 'https://maplestory.nexon.com/N23Ranking/World/Total';
const BROWSER = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36', 'Accept-Language': 'ko-KR,ko;q=0.9' };
const TIMEOUT_MS = 15_000;
const RETRIES = 3;            // 429(요청이 몰림)일 때 다시 부르는 횟수
const RETRY_WAIT_MS = 1100;

class MapleError extends Error {
  constructor(kind, status = 0) {
    super(`메이플스토리 조회 오류(${kind}, ${status})`);
    this.kind = kind; // MESSAGES 의 이름
    this.status = status;
  }
}

const MESSAGES = {
  not_found: '그 캐릭터를 찾을 수 없어요.\n캐릭터 닉네임을 다시 확인해 주세요.',
  no_data: '이 캐릭터의 정보가 넥슨에 없어요.\n오래 접속하지 않은 캐릭터는 게임에 한 번 들어가면 나와요.',
  denied: '넥슨 API 키가 만료됐거나 거부됐어요.\n관리자에게 알려 주세요.',
  rate: '요청이 몰려 있어요. 잠시 후 다시 해 주세요.',
  closed: '메이플스토리가 점검 중이에요.\n점검이 끝나면 다시 해 주세요.',
  preparing: '넥슨이 정보를 준비하고 있어요.\n잠시 후 다시 해 주세요.',
  unavailable: '넥슨 서버가 응답하지 않아요.\n잠시 후 다시 해 주세요.',
};
const mapleErrorMessage = err => MESSAGES[err?.kind] ?? MESSAGES.unavailable;

// 오류 본문은 { error: { name: 'OPENAPI00004', message } } 로 온다. 없는 닉네임도, 틀린 키도, 게임 점검도 모두 400 이라 이름으로 가린다.
const CODES = { OPENAPI00002: 'denied', OPENAPI00005: 'denied', OPENAPI00006: 'unavailable', OPENAPI00007: 'rate', OPENAPI00009: 'preparing', OPENAPI00010: 'closed', OPENAPI00011: 'closed' };
const STATUS = { 401: 'denied', 403: 'denied', 429: 'rate' };
const kindOf = (path, status, body) => CODES[body?.error?.name] ?? STATUS[status] ?? (path === 'id' && status === 400 ? 'not_found' : 'unavailable');

// 랭킹 페이지에서 이 이름의 줄: { name, rank, job, level, avatar }. 없으면 null
function readRanking(page, name) {
  for (const [, row] of page.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)) {
    const text = row.replace(/<img[^>]+alt="(\d+)등"[^>]*>/g, ' $1 ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); // 1~3등은 글자 대신 그림이다
    const m = /^(\d[\d,]*)\s+(?:-?[\d,]+|-)\s+(\S+)\s+(.+?)\s+Lv\.\s?(\d+)/.exec(text); // "2938 -44 이름 아델 Lv.298 …" = 순위, 변동(없으면 -), 이름, 직업, 레벨
    if (m?.[2].toLowerCase() !== name.toLowerCase()) continue;
    return { name: m[2], rank: Number(m[1].replace(/,/g, '')), job: m[3], level: Number(m[4]), avatar: /<img[^>]+src="(https:\/\/avatar\.maplestory\.nexon\.com[^"]+)"/.exec(row)?.[1] ?? null };
  }
  return null;
}

function createMapleClient({ key, fetchFn = fetch, limiter }) {
  async function call(path, query) {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await limiter.schedule(() => fetchFn(`${BASE}/${path}?${new URLSearchParams(query)}`, { headers: { 'x-nxopen-api-key': key, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) }));
      } catch (err) {
        throw new MapleError(err?.queueFull ? 'rate' : 'unavailable');
      }
      const body = await res.json().catch(() => null);
      if (res.ok && body && !body.error) return body;
      const kind = kindOf(path, res.status, body);
      if (kind !== 'rate' || attempt >= RETRIES) throw new MapleError(kind, res.status);
      limiter.penalize(RETRY_WAIT_MS * (attempt + 1));
    }
  }

  return {
    ready: !!key, // 키가 없으면 ranking 만 쓸 수 있다
    async id(name) {
      const { ocid } = await call('id', { character_name: name });
      if (!ocid) throw new MapleError('not_found');
      return ocid;
    },
    // 캐릭터 정보 한 가지: basic, stat, item-equipment … 스킬은 HEXA 코어의 그림을 찾으려고 6차만 받는다
    character: (part, ocid) => call(`character/${part}`, { ocid, ...(part === 'skill' && { character_skill_grade: '6' }) }),
    union: ocid => call('user/union', { ocid }),
    // 같은 유니온의 챔피언 캐릭터 이름들(같은 사람의 캐릭터다)
    champions: async ocid => ((await call('user/union-champion', { ocid })).union_champion ?? []).map(c => c.champion_name).filter(Boolean),
    async ranking(name) {
      const page = await fetchFn(`${RANKING}?${new URLSearchParams({ c: name })}`, { headers: BROWSER, signal: AbortSignal.timeout(TIMEOUT_MS) })
        .then(res => (res.ok ? res.text() : null)).catch(() => null);
      if (page === null) throw new MapleError('unavailable');
      return readRanking(page, name);
    },
  };
}

module.exports = { createMapleClient, MapleError, mapleErrorMessage };
