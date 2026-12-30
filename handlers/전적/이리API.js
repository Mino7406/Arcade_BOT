// 이리API.js — 이터널 리턴 공식 Open API(open-api.bser.io) 호출. 호출은 전부 요청 대기열(limiter)을 거친다.
// 응답 한 판이 수백 칸짜리라 받자마자 전적에 쓰는 값만 남긴다. 키는 헤더에만 쓰고 메시지·로그에 남기지 않는다.
const BASE = 'https://open-api.bser.io';
const TIMEOUT_MS = 15_000;
const RETRIES = 3;            // 429(요청이 몰림)일 때 다시 부르는 횟수
const RETRY_WAIT_MS = 1100;
const SQUAD = 3;              // 랭크 순위표 종류(3 = 스쿼드)

class ErError extends Error {
  constructor(kind, status = 0) {
    super(`이터널 리턴 API 오류(${kind}, ${status})`);
    this.kind = kind; // 'not_found' | 'denied' | 'rate' | 'unavailable' | 'no_key' | 'no_roster'
    this.status = status;
  }
}

const MESSAGES = {
  not_found: '그 닉네임을 찾을 수 없어요.\n게임 안 닉네임을 다시 확인해 주세요.',
  denied: '이터널 리턴 API 키가 만료됐거나 거부됐어요.\n관리자에게 알려 주세요.',
  rate: '요청이 몰려 있어요. 잠시 후 다시 해 주세요.',
  unavailable: '이터널 리턴 서버가 응답하지 않아요.\n잠시 후 다시 해 주세요.',
  no_roster: '최근 경기의 참가자 정보를 받지 못했어요.\n잠시 후 다시 해 주세요.',
  no_key: '이터널 리턴 전적 키가 설정되지 않았어요.\n관리자에게 알려 주세요.',
};
const erErrorMessage = err => MESSAGES[err?.kind] ?? MESSAGES.unavailable;

function kindOf(code) {
  if (code === 404) return 'not_found';
  if (code === 401 || code === 403) return 'denied';
  if (code === 429) return 'rate';
  return 'unavailable';
}

// "2026-12-28T21:30:00.000+0900" → ms. 읽을 수 없으면 null.
function parseTime(s) {
  const at = Date.parse(String(s ?? '').replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
  return Number.isNaN(at) ? null : at;
}

// 장비는 { "0": 번호, "1": 번호 … } 로 온다. 빈 칸(0)은 뺀다.
function gear(equipment, grades) {
  return Object.keys(equipment ?? {}).sort((a, b) => a - b).filter(k => equipment[k]).map(k => ({ id: equipment[k], grade: grades?.[k] ?? 0 }));
}

function slimGame(m) {
  const rank = m.gameRank ?? 0;
  return {
    id: m.gameId, mode: m.matchingMode ?? 0, char: m.characterNum ?? 0, skin: m.skinCode ?? 0, rank, win: 'victory' in m ? !!m.victory : rank === 1,
    tk: m.teamKill ?? 0, k: m.playerKill ?? 0, a: m.playerAssistant ?? 0, d: m.playerDeaths ?? 0, dmg: m.damageToPlayer ?? 0,
    rpGain: m.mmrGain ?? m.mmrGainInGame ?? 0, rpAfter: m.mmrAfter ?? 0, at: parseTime(m.startDtm), sec: m.playTime ?? m.duration ?? 0,
    items: gear(m.equipment, m.equipmentGrade), seasonId: m.seasonId ?? 0, level: m.accountLevel ?? 0, team: m.teamNumber ?? 0,
  };
}

function createErClient({ key, fetchFn = fetch, limiter }) {
  // 오류는 HTTP 상태로 올 때도, HTTP 200 본문의 code 로 올 때도 있다.
  async function get(path) {
    if (!key) throw new ErError('no_key');
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await limiter.schedule(() => fetchFn(BASE + path, { headers: { 'x-api-key': key, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) }));
      } catch (err) {
        throw new ErError(err?.queueFull ? 'rate' : 'unavailable');
      }
      const body = await res.json().catch(() => null);
      const code = res.ok ? body?.code ?? (body ? 200 : 0) : res.status;
      if (code === 200) return body;
      if (code !== 429 || attempt >= RETRIES) throw new ErError(kindOf(code), code);
      limiter.penalize(RETRY_WAIT_MS * (attempt + 1));
    }
  }
  const orEmpty = err => { if (err instanceof ErError && err.kind === 'not_found') return {}; throw err; }; // 기록이 없다는 뜻의 404

  return {
    async user(nickname) {
      const { user } = await get(`/v1/user/nickname?query=${encodeURIComponent(nickname)}`);
      if (!user?.userId) throw new ErError('not_found', 404);
      return { uid: user.userId, name: user.nickname || nickname };
    },
    async season() {
      const list = (await get('/v2/data/Season')).data ?? [];
      const cur = list.find(s => s.isCurrent) ?? list.at(-1);
      if (!cur) throw new ErError('unavailable');
      return { id: cur.seasonID, name: cur.seasonName ?? '', startAt: parseTime(`${String(cur.seasonStart ?? '').replace(' ', 'T')}+0900`) };
    },
    async rank(uid, seasonId) {
      const { userRank } = await get(`/v1/rank/uid/${encodeURIComponent(uid)}/${seasonId}/${SQUAD}`).catch(orEmpty);
      return { rp: userRank?.mmr ?? 0, rank: userRank?.rank ?? 0 };
    },
    // 최신 경기부터 10판씩. next 가 null 이면 끝.
    async games(uid, next) {
      const body = await get(`/v1/user/games/uid/${encodeURIComponent(uid)}${next ? `?next=${next}` : ''}`).catch(orEmpty);
      return { games: (body.userGames ?? []).map(slimGame), next: body.next ?? null };
    },
    // 한 판의 참가자. 아직 없거나 지워진 판이면 빈 목록.
    async roster(gameId) {
      return ((await get(`/v1/games/${gameId}`).catch(orEmpty)).userGames ?? []).map(p => ({ nickname: p.nickname ?? '', team: p.teamNumber ?? 0 }));
    },
  };
}

module.exports = { createErClient, ErError, erErrorMessage };
