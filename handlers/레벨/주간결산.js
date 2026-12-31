// 주간결산.js — 지난주 활동을 카드 한 장으로 월요일 낮(KST)에 놀이터에 올린다. 관리자는 /관리 → 주간 결산에서 이번 주를 미리 보고, 거기나 XP 관리에서 켜고 끈다.
const { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, escapeMarkdown } = require('discord.js');
const { LEVEL_UP_ANNOUNCE_CHANNEL_ID, isExcludedGuild } = require('../../config');
const { card, payload } = require('../공통/카드');
const { faceEmojis } = require('../공통/얼굴이모지');
const { logSystem, logError } = require('../공통/로그');
const { KST_OFFSET_MS } = require('../공통/시간');
const weekly = require('./주간기록');

const { DAY_MS } = weekly;
const POST_FROM_MS = 12 * 60 * 60 * 1000; // 월요일 12시부터
const POST_UNTIL_MS = 2 * DAY_MS;         // 화요일이 끝날 때까지만. 그 뒤에 봇이 켜지면 그 주는 건너뛴다
const CHECK_MS = 10 * 60 * 1000;
const MIN_PEOPLE = 3;                     // 활동한 사람이 이보다 적으면 올리지 않는다
const MAX_TRIES = 3;
const PHOTO_TIMEOUT_MS = 5000;

const signed = n => `${n > 0 ? '+' : ''}${Math.round(n).toLocaleString('en-US')}`;
const day = ms => { const d = new Date(ms + KST_OFFSET_MS); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`; };
// 긴 이름은 끝을 줄인다(한 줄이 휴대폰 폭을 넘지 않게). 한글은 1, 영문·숫자는 0.6칸으로 센다
const NAME_WIDTH = 8, letters = new Intl.Segmenter('ko', { granularity: 'grapheme' });
const widthOf = s => (/[\u1100-\uffff]/.test(s) ? 1 : 0.6);
function shortName(s) {
  const chars = [...letters.segment(String(s).trim())].map(x => x.segment);
  if (chars.reduce((n, c) => n + widthOf(c), 0) <= NAME_WIDTH) return chars.join('') || '이름 없음';
  let used = 1, end = 0; // 줄임표 한 칸
  while ((used += widthOf(chars[end])) <= NAME_WIDTH) end++;
  return `${chars.slice(0, end).join('').trimEnd()}…`;
}

// 부문 1위: [이모지, 이름, 견주는 칸, 값 글자]
const AWARDS = [
  ['🎙️', '통화왕', 'voice', m => (m >= 60 ? `${Math.floor(m / 60)}시간` : `${m}분`)],
  ['⚔️', '내전왕', 'match', n => `${n}번`],
  ['🎮', '게임왕', 'win', n => `${n}승`],
  ['🎰', '룰렛왕', 'roulette', n => `${signed(n)} XP`],
  ['❓', '퀴즈왕', 'quiz', n => `${n}문제`],
  ['🐲', '토벌왕', 'raid', n => `${n}번`],
];
const MEDALS = ['🥇', '🥈', '🥉'];

// 한 주 기록 → 카드에 넣을 자료. names: Map<유저 ID, 이름>(없는 사람은 서버를 나간 것으로 보고 뺀다). 아무도 기록이 없는 부문은 빠진다.
function buildWeeklyView({ week, since, users }, names, { end = weekly.weekStart(week) + 7 * DAY_MS - 1 } = {}) {
  const rows = Object.entries(users).filter(([id]) => names.has(id)).map(([id, u]) => ({ id, name: shortName(names.get(id)), ...u }));
  const best = key => rows.filter(r => r[key] > 0).sort((a, b) => b[key] - a[key]);
  return {
    period: `${day(Math.max(since, weekly.weekStart(week)))} ~ ${day(end)}`,
    people: rows.length,
    top: best('xp').slice(0, MEDALS.length).map(r => ({ id: r.id, name: r.name, text: `${signed(r.xp)} XP` })),
    awards: AWARDS.flatMap(([icon, title, key, text]) => best(key).slice(0, 1).map(r => ({ icon, title, id: r.id, name: r.name, text: text(r[key]) }))),
  };
}

// ── 프로필 사진 ── 이름 앞에는 작은 이모지로, 1위는 오른쪽에 크게. 못 받은 사람은 사진 없이 나온다.
async function download(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}
// → { faces: Map<유저 ID, 이모지 글자>, first: 1위 사진(PNG Buffer | null) }
async function photosOf(guild, view) {
  try {
    const ids = [...new Set([...view.top, ...view.awards].map(p => p.id))];
    if (!ids.length) return {};
    const members = await guild.members.fetch({ user: ids });
    const url = (id, size) => members.get(id)?.displayAvatarURL({ extension: 'png', forceStatic: true, size });
    const [first, ...people] = await Promise.all([
      download(url(ids[0], 256)), // 순위가 앞이라 첫 사람이 1위다
      ...ids.filter(id => members.has(id)).map(async id => ({ id, url: url(id, 128), png: await download(url(id, 128)) })),
    ]);
    return { first: view.top.length ? first : null, faces: await faceEmojis(guild.client, people) };
  } catch (err) {
    logError('주간 결산', '프로필 사진 준비 실패(사진 없이 나감)', err);
    return {};
  }
}

function weeklyPayload(view, { faces, first } = {}, { header = '🏆 주간 결산', note, rows } = {}) {
  const who = (p, bold) => `${faces?.has(p.id) ? `${faces.get(p.id)} ` : ''}${bold ? `**${escapeMarkdown(p.name)}**` : escapeMarkdown(p.name)}`;
  return {
    ...payload(card({
      color: 'gold', header, sub: `${view.period} · ${view.people}명 참여`,
      blocks: [
        note,
        view.top.length
          ? { text: view.top.map((p, i) => `${MEDALS[i]} ${who(p, true)}　${i ? p.text : `**${p.text}**`}`), thumb: first && 'attachment://first.png' }
          : '아직 기록이 없어요. 채팅이나 게임으로 XP를 받으면 여기에 나와요.',
        { text: view.awards.map(a => `${a.icon} **${a.title}**　${who(a)}　\`${a.text}\``) },
        rows ? { rows } : null,
      ],
      footer: rows ? undefined : '매주 월요일, 지난주에 받은 XP로 정해요',
    }), { allowedMentions: { parse: [] } }),
    files: first ? [new AttachmentBuilder(first, { name: 'first.png' })] : [],
  };
}

async function viewOf(guild, rec, opts) {
  const { getMemberNames } = require('./랭킹');
  const ids = Object.keys(rec.users);
  const names = ids.length ? await getMemberNames(guild, ids) : new Map();
  if (ids.length && !names.size) throw new Error('멤버 이름을 가져오지 못함');
  return buildWeeklyView(rec, names, opts);
}

const tries = new Map(); // 주 → 실패한 횟수
let posting = false;
// 올릴 때가 됐으면 지난주 결산을 한 번 올린다. 올렸으면 true.
async function postIfDue(client, now = Date.now()) {
  if (posting) return false;
  const since = now - weekly.weekStart(weekly.weekOf(now));
  if (since < POST_FROM_MS || since >= POST_UNTIL_MS) return false;
  posting = true;
  let week = null;
  try {
    const channel = await client.channels.fetch(LEVEL_UP_ANNOUNCE_CHANNEL_ID).catch(() => null);
    if (!channel?.guild || isExcludedGuild(channel.guild.id)) return false;
    const g = weekly.guildWeek(channel.guild.id, now);
    week = weekly.weekOf(now - 7 * DAY_MS);
    if (g.off || g.last?.week !== week || g.posted === week || (tries.get(week) ?? 0) >= MAX_TRIES) return false;
    const view = await viewOf(channel.guild, g.last);
    if (view.people < MIN_PEOPLE || !view.top.length) { g.posted = week; weekly.saveWeekly(); return false; }
    await channel.send(weeklyPayload(view, await photosOf(channel.guild, view)));
    g.posted = week;
    weekly.saveWeekly(); // 바로 저장해 다시 켜져도 두 번 올리지 않게
    logSystem({ 유형: '주간 결산', 내용: `${view.period} 결산을 올림(${view.people}명)` });
    return true;
  } catch (err) {
    if (week) tries.set(week, (tries.get(week) ?? 0) + 1);
    console.error('주간 결산 게시 실패:', err);
    logError('주간 결산', '주간 결산 게시 실패', err);
    return false;
  } finally {
    posting = false;
  }
}
function startWeeklyScheduler(client) {
  postIfDue(client);
  setInterval(() => postIfDue(client), CHECK_MS);
}

// ── /관리 → 주간 결산 ── 이번 주 지금까지의 기록을 미리 본다
async function weeklyPanel(guild, now = Date.now()) {
  const g = weekly.guildWeek(guild.id, now);
  const view = await viewOf(guild, g, { end: now });
  const button = (id, label, emoji, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(style);
  return weeklyPayload(view, await photosOf(guild, view), {
    header: '🏆 주간 결산 미리보기',
    note: `${g.off ? '⏸️ **꺼져 있어요.** 기록은 계속 모아요.' : `▶️ **켜져 있어요.** 매주 월요일 낮 12시쯤 <#${LEVEL_UP_ANNOUNCE_CHANNEL_ID}>에 올려요.`}`,
    rows: [new ActionRowBuilder().addComponents(
      g.off ? button('admin:weekly:toggle', '켜기', '▶️', ButtonStyle.Success) : button('admin:weekly:toggle', '끄기', '⏸️', ButtonStyle.Danger),
      button('admin:home', '메뉴로', '↩️', ButtonStyle.Secondary),
    )],
  });
}
const isWeeklyOn = guildId => !weekly.guildWeek(guildId).off;
function toggleWeekly(guildId) {
  const g = weekly.guildWeek(guildId);
  g.off = !g.off;
  weekly.saveWeekly();
  return !g.off;
}

module.exports = { buildWeeklyView, weeklyPayload, postIfDue, startWeeklyScheduler, weeklyPanel, isWeeklyOn, toggleWeekly };
