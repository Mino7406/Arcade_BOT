// 이리집계.js — 이터널 리턴 경기 목록(이리API.js 가 줄인 모양)을 티어·요약·실험체·듀오·플레이타임 숫자로 바꾼다(순수 함수).
// 규칙은 윤수봇 bot/er/stats.py 를 옮긴 것. 다른 점: 코발트는 등수가 없는 모드라 TOP3·평균 순위에서 뺀다.
const MODES = { 2: '일반', 3: '랭크', 6: '코발트', 8: '유니온', 11: '특별전', 13: '럼블 아웃' };
const NORMAL = 2, RANKED = 3, COBALT = 6;
const modeName = mode => MODES[mode] ?? `모드 ${mode}`;

// 티어가 시작하는 RP 와 dak.gg 티어 그림 번호. API 는 티어 이름을 주지 않는다. 다이아몬드까지는 4단계로 똑같이 나뉜다.
const TIERS = [
  { name: '아이언', from: 0, emblem: 1 }, { name: '브론즈', from: 600, emblem: 2 }, { name: '실버', from: 1400, emblem: 3 }, { name: '골드', from: 2400, emblem: 4 },
  { name: '플래티넘', from: 3600, emblem: 5 }, { name: '다이아몬드', from: 5000, emblem: 6 }, { name: '메테오라이트', from: 6400, emblem: 63 }, { name: '미스릴', from: 6800, emblem: 66 },
];
const DIVIDED = 6;
const ETERNITY = { name: '이터니티', upTo: 300, emblem: 8 }, DEMIGOD = { name: '데미갓', upTo: 1000, emblem: 7 };
const num = n => Math.round(n).toLocaleString('en-US');

// { text: '플래티넘 2 · 312 RP' | '이터니티 · 123위', emblem }
function tierOf(rp, rank) {
  if (!rp) return { text: '랭크 기록 없음', emblem: null };
  if (rp >= TIERS.at(-1).from && rank > 0) {
    const top = [ETERNITY, DEMIGOD].find(t => rank <= t.upTo);
    if (top) return { text: `${top.name} · ${num(rank)}위`, emblem: top.emblem };
  }
  const i = TIERS.findLastIndex(t => rp >= t.from);
  const { name, from, emblem } = TIERS[i];
  if (i >= DIVIDED) return { text: `${name} · ${num(rp - from)} RP`, emblem };
  const step = (TIERS[i + 1].from - from) / 4;
  const div = Math.floor((rp - from) / step);
  return { text: `${name} ${4 - div} · ${num(rp - from - div * step)} RP`, emblem };
}

const sum = (list, pick) => list.reduce((n, x) => n + pick(x), 0);
const kdaOf = games => (sum(games, g => g.k) + sum(games, g => g.a)) / Math.max(1, sum(games, g => g.d));

function summarizeEr(games) {
  const n = games.length, wins = games.filter(g => g.win).length;
  const placed = games.filter(g => g.mode !== COBALT);
  return {
    games: n, wins, losses: n - wins, winRate: n ? wins / n : 0,
    top3: placed.length ? placed.filter(g => g.rank <= 3).length / placed.length : null,
    avgRank: placed.length ? sum(placed, g => g.rank) / placed.length : null,
    kda: kdaOf(games), avgDmg: n ? sum(games, g => g.dmg) / n : 0, avgTk: n ? sum(games, g => g.tk) / n : 0,
    avgK: n ? sum(games, g => g.k) / n : 0, avgA: n ? sum(games, g => g.a) / n : 0, sec: sum(games, g => g.sec),
  };
}

// 이번 시즌 경기만. 랭크가 아닌 판은 시즌 번호가 0으로 와서, 시즌 시작 뒤에 한 판이면 넣는다.
function seasonOf(games, season) {
  return games.filter(g => g.seasonId === season.id || (g.seasonId === 0 && g.at !== null && (season.startAt === null || g.at >= season.startAt)));
}

function groupBy(games, pick) {
  const groups = new Map();
  for (const g of games) { const k = pick(g); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(g); }
  return groups;
}
const characterRows = games => [...groupBy(games, g => g.char)].map(([char, list]) => ({ char, ...summarizeEr(list) })).sort((a, b) => b.games - a.games || b.wins - a.wins);
const modeRows = games => [...groupBy(games, g => g.mode)].map(([mode, list]) => ({ mode, name: modeName(mode), ...summarizeEr(list) })).sort((a, b) => b.games - a.games);
const rpSeries = games => games.filter(g => g.mode === RANKED && g.rpAfter > 0).map(g => g.rpAfter).reverse();

// 나와 같은 팀이었던 사람. rosters: 경기 번호 → 참가자(못 받은 경기는 없음)
function duoRows(games, rosters, me) {
  const byName = new Map();
  for (const g of games) {
    for (const { nickname, team } of rosters.get(g.id) ?? []) {
      if (!nickname || team !== g.team || nickname.toLowerCase() === me.toLowerCase()) continue;
      if (!byName.has(nickname)) byName.set(nickname, []);
      byName.get(nickname).push(g);
    }
  }
  return [...byName].map(([nickname, list]) => ({ nickname, ...summarizeEr(list) })).sort((a, b) => b.games - a.games || b.wins - a.wins);
}

// ── 플레이타임(한국 시각, 분 단위) ──
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, KST_MS = 9 * HOUR;
const PLAY_DAYS = 7;
const SESSION_GAP_MS = 10 * MIN; // 이 안에 이어진 판은 한 자리에서 한 것으로 본다
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const kstDay = at => Math.floor((at + KST_MS) / DAY);
// 플레이타임 탭이 보는 가장 이른 시각(이번 7일 + 비교할 지난 7일)
const playtimeSince = now => (kstDay(now) - 2 * PLAY_DAYS + 1) * DAY - KST_MS;

function playtime(games, now) {
  const first = kstDay(now) - PLAY_DAYS + 1;
  const days = Array.from({ length: PLAY_DAYS }, (_, i) => {
    const d = new Date((first + i) * DAY);
    return { date: `${d.getUTCMonth() + 1}/${d.getUTCDate()}`, dow: DOW[d.getUTCDay()], hours: new Array(24).fill(0), total: 0 };
  });
  const timed = games.filter(g => g.at !== null).sort((a, b) => a.at - b.at);
  const inWindow = timed.filter(g => kstDay(g.at) >= first);
  let longest = 0, from = 0, until = -Infinity;
  for (const g of inWindow) {
    const end = g.at + g.sec * 1000;
    for (let t = g.at; t < end;) { // 한 판이 걸친 시간 칸마다 나눠 담는다
      const next = Math.min(end, (Math.floor(t / HOUR) + 1) * HOUR);
      const day = days[kstDay(t) - first];
      if (day) { const min = (next - t) / MIN; day.hours[Math.floor(((t + KST_MS) % DAY) / HOUR)] += min; day.total += min; }
      t = next;
    }
    if (g.at > until + SESSION_GAP_MS) from = g.at;
    until = Math.max(until, end);
    longest = Math.max(longest, (until - from) / MIN);
  }
  const total = sum(days, d => d.total);
  const prevTotal = sum(timed.filter(g => kstDay(g.at) < first && kstDay(g.at) >= first - PLAY_DAYS), g => g.sec / 60);
  return { days, total, prevTotal, games: inWindow.length, perDay: total / PLAY_DAYS, perGame: inWindow.length ? total / inWindow.length : 0, longest };
}

module.exports = { tierOf, summarizeEr, seasonOf, characterRows, modeRows, rpSeries, duoRows, playtime, playtimeSince, modeName, NORMAL, RANKED, COBALT };
