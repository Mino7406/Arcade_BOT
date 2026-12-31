// 주간결산.js — 지난주 활동을 그림 한 장으로 만들어 월요일 낮(KST)에 놀이터에 올린다. 관리자는 /관리 → 주간 결산에서 이번 주를 미리 보고, 거기나 XP 관리에서 켜고 끈다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { LEVEL_UP_ANNOUNCE_CHANNEL_ID, isExcludedGuild } = require('../../config');
const { card, payload } = require('../공통/카드');
const { logSystem, logError } = require('../공통/로그');
const { KST_OFFSET_MS } = require('../공통/시간');
const { paint } = require('../공통/그림일꾼');
const weekly = require('./주간기록');

const { DAY_MS } = weekly;
const POST_FROM_MS = 12 * 60 * 60 * 1000; // 월요일 12시부터
const POST_UNTIL_MS = 2 * DAY_MS;         // 화요일이 끝날 때까지만. 그 뒤에 봇이 켜지면 그 주는 건너뛴다
const CHECK_MS = 10 * 60 * 1000;
const MIN_PEOPLE = 3;                     // 활동한 사람이 이보다 적으면 올리지 않는다
const MAX_TRIES = 3;
const PHOTO_TIMEOUT_MS = 5000;

const comma = n => Math.round(n).toLocaleString('en-US');
const signed = n => `${n > 0 ? '+' : ''}${comma(n)}`;
const hours = m => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`);
const day = ms => { const d = new Date(ms + KST_OFFSET_MS); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`; };
// 폰트에 없는 그림 글자는 네모로 나오므로 뺀다
const NAME_MAX = 12; // 더 길면 줄인다(그대로 두면 칸에 맞추느라 글자가 너무 작아진다)
const plainName = s => {
  const name = [...String(s).replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{1F1E6}-\u{1F1FF}\u200d\ufe0f\u20e3]/gu, '').trim()];
  return name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1).join('')}…` : name.join('') || '이름 없음';
};

// 부문 1위: [이름, 견주는 칸, 값 글자]
const AWARDS = [
  ['통화방', 'voice', hours],
  ['내전 · 모집', 'match', n => `${n}번 참여`],
  ['미니게임', 'win', n => `${n}승`],
  ['룰렛', 'roulette', n => `${signed(n)} XP`],
  ['퀴즈', 'quiz', n => `${n}문제 정답`],
  ['레이드', 'raid', n => `${n}번 토벌`],
];
const TOP = 3;

// 한 주 기록 → 그림에 넣을 자료. names: Map<유저 ID, 이름>(없는 사람은 서버를 나간 것으로 보고 뺀다)
// 사진(photo)은 비워 둔다. 그리기 직전에 draw 가 받아 채운다.
function buildWeeklyView({ week, since, users }, names, { end = weekly.weekStart(week) + 7 * DAY_MS - 1 } = {}) {
  const rows = Object.entries(users).filter(([id]) => names.has(id)).map(([id, u]) => ({ id, name: plainName(names.get(id)), ...u }));
  const top = rows.filter(r => r.xp > 0).sort((a, b) => b.xp - a.xp).slice(0, TOP);
  return {
    period: `${day(Math.max(since, weekly.weekStart(week)))} ~ ${day(end)}`,
    people: rows.length,
    top: top.map(r => ({ id: r.id, name: r.name, photo: null, text: `${signed(r.xp)} XP`, up: r.levels > 0 ? `${r.levels}레벨 상승` : '' })),
    awards: AWARDS.map(([label, key, text]) => {
      const best = rows.filter(r => r[key] > 0).sort((a, b) => b[key] - a[key])[0];
      return { label, id: best?.id ?? null, name: best?.name ?? null, photo: null, text: best ? text(best[key]) : '' };
    }),
  };
}

// ── 프로필 사진 ── 그림을 그리는 동안만 임시 폴더에 둔다. 못 받은 사람은 첫 글자로 나온다.
const photoOpt = big => ({ extension: 'png', forceStatic: true, size: big ? 512 : 128 }); // 1·2·3위는 카드에 크게 들어간다
async function download(url, file) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
    if (!res.ok) return null;
    await fs.promises.writeFile(file, Buffer.from(await res.arrayBuffer()));
    return file;
  } catch {
    return null;
  }
}
// 사진을 채워 그림을 그린다(PNG Buffer | null)
async function draw(guild, view) {
  let dir = null;
  try {
    dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'arcade-weekly-')); // 폴더 이름이 매번 달라 지난번 사진이 캐시에서 나오지 않는다
    const people = [...view.top, ...view.awards.filter(a => a.id)];
    const members = people.length ? await guild.members.fetch({ user: [...new Set(people.map(p => p.id))] }).catch(() => null) : null;
    const photos = new Map(await Promise.all([...(members ?? [])].map(async ([id, m]) => [id, m.displayAvatarURL ? await download(m.displayAvatarURL(photoOpt(view.top.some(t => t.id === id))), path.join(dir, `${id}.png`)) : null])));
    for (const p of people) p.photo = photos.get(p.id) ?? null;
  } catch (err) {
    console.error('주간 결산 사진 준비 실패(사진 없이 그림):', err);
  }
  try {
    return await paint('weekly', view);
  } finally {
    if (dir) await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// 그림을 못 만들었을 때 대신 올릴 글
const textOf = v => [
  v.top.map((r, i) => `**${i + 1}위** ${r.name} · ${r.text}`).join('\n') || '아직 기록이 없어요.',
  v.awards.filter(a => a.name).map(a => `**${a.label}** ${a.name} · ${a.text}`).join('\n') || null,
];
function weeklyPayload(view, png, { header = '🏆 주간 결산', note, rows } = {}) {
  return {
    ...payload(card({
      color: 'gold', header, sub: `${view.period} · ${view.people}명 참여`,
      blocks: [note, ...(png ? [{ image: 'attachment://weekly.png', divider: true }] : textOf(view)), rows ? { rows } : null],
      footer: rows ? undefined : '채팅 · 통화방 · 내전 · 모집 · 미니게임 · 퀴즈 · 레이드로 받은 XP를 모았어요',
    }), { allowedMentions: { parse: [] } }),
    files: png ? [new AttachmentBuilder(png, { name: 'weekly.png' })] : [],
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
    await channel.send(weeklyPayload(view, await draw(channel.guild, view)));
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
  const png = await draw(guild, view);
  const button = (id, label, emoji, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(style);
  return weeklyPayload(view, png, {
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
