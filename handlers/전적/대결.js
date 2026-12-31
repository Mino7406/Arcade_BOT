// 대결.js — 전적 대결의 화면과 흐름: 상대 고르기 → 신청 → 수락 → 움직이는 그림 → 결과와 XP.
// 어디서 열리는지는 계정.js(canCompareHere), XP 규칙은 대결규칙.js, 그림은 비교.js · 비교그림.js · 비교연출.js 에 있다.
//
// customId:
//   record:vs / record:vs_pick                 — 고르는 카드 / 대결할 멤버 고르기
//   record:vs:<게임>:<왼쪽>:<오른쪽>            — 게임을 누름. 나와 상대면 신청을 보내고, XP 를 걸 수 없거나 남의 둘이면 바로 대결
//   record:duel:<ok|no|see>:<게임>:<신청한 사람>:<상대> — 신청 글의 버튼. 이 글자와 글을 올린 때만으로 이어지므로 봇이 다시 켜져도 눌린다
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, UserSelectMenuBuilder, escapeMarkdown } = require('discord.js');
const { card, payload, notice } = require('../공통/카드');
const { prepare, media } = require('../공통/미리올리기');
const { buildCompare, addArt } = require('./비교');
const { compareRows } = require('./비교집계');
const { leader } = require('./비교그림').parts;
const { playMs } = require('./비교연출');
const { WIN_XP, PAIR_DAYS } = require('./대결규칙');

const INVITE_MS = 10 * 60 * 1000; // 신청에 답할 수 있는 시간. 같은 상대를 다시 부를 수 있는 간격이기도 하다
// 움직이는 그림을 선명한 그림으로 바꾸는 때: 받기 시작하는 시간 + 크기에 따른 받는 시간 + 재생 시간. 마지막 장면이 그 그림과 같아서 조금 늦어도 티가 나지 않는다.
const SPIN_LOAD_MS = 1000, SPIN_BYTES_PER_MS = 1500;

const rowOf = (...items) => new ActionRowBuilder().addComponents(...items);
const button = (id, label, emoji, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(style);
const versus = pair => `<@${pair[0]}>  vs  <@${pair[1]}>`;

// games: 게임 표, services: 게임별 조회, rules: createDuelRules(), memberNames: (서버, 유저 id 들) → Map<id, 별명>, parts: 전적 검색과 같이 쓰는 글자·이름 함수(index.js)
function createCompareFlow({ games, services, getLinked, memberNames, rules, compare, compareSpin, wait, announce, now, canSearchHere, parts }) {
  const { gameTag, requesterLine, requesterOf, firstTab, renamedMessage, zoomFooter } = parts;
  const waiting = new Map(); // 신청한 사람 → 답을 기다리는 신청 { message, made, links }(한 사람이 한 번에 하나)
  const asked = new Map();   // '신청한 사람:상대' → 신청한 때(같은 사람을 연달아 부르지 못하게)
  const closed = new Set();  // 이미 답한 신청 글(거의 동시에 두 번 누른 것을 거른다)

  // ── 고르는 카드 ── pair: [왼쪽, 오른쪽] 유저 id. undefined 는 아직 안 고름, null 은 나 혼자를 고름
  function pickCard(i, pair, { note, ephemeral } = {}) {
    const linked = g => pair?.every(id => getLinked(id)?.[g.id]);
    const pick = new UserSelectMenuBuilder().setCustomId('record:vs_pick').setPlaceholder('👥 대결할 멤버를 골라 주세요 (최대 2명)').setMinValues(1).setMaxValues(2);
    if (pair) pick.setDefaultUsers(...pair);
    const gameRow = rowOf(...games.map(g => button(`record:vs:${g.code}:${pair ? pair.join(':') : 'none'}`, g.name, g.emoji(), g.style).setDisabled(!linked(g))));
    const last = [button('record:link', '계정 연결', '🔗'), ...(canSearchHere(i) ? [button('record:home', '돌아가기', '↩️')] : [])];
    return payload(card({
      color: note || pair === null ? 'warn' : 'info', header: '⚔️ 전적 대결', sub: games.map(g => g.name).join(' · '),
      blocks: [note ? `### ⚠️ 대결하지 못했어요\n${note}` : null, guide(i, pair, games.some(linked)), { rows: [rowOf(pick), gameRow, rowOf(...last)] }],
      footer: `이기면 ${WIN_XP} XP · 하루 한 번 · 같은 상대는 ${PAIR_DAYS}일에 한 번`,
    }), { ephemeral });
  }
  function guide(i, pair, anyGame) {
    if (pair === null) return '나 말고 다른 멤버를 골라 주세요.';
    if (!pair) return '한 명을 고르면 **나와** 겨루고,\n두 명을 고르면 **그 둘이** 겨뤄요.';
    const lines = [`### ${versus(pair)}`], why = rules.problem(i.guildId, pair);
    if (!anyGame) lines.push('두 사람이 함께 연결해 둔 게임이 없어요.', '각자 **계정 연결**을 먼저 해 주세요.');
    else if (pair[0] !== i.user.id) lines.push('대결할 게임을 눌러 주세요.', '-# XP는 내가 겨룰 때만 걸 수 있어요.');
    else if (why) lines.push('대결할 게임을 눌러 주세요.', `-# ${why}`);
    else {
      lines.push('게임을 누르면 상대에게 신청을 보내요.', `이긴 사람은 **${WIN_XP} XP**를 받아요.`);
      if (rules.usedToday(i.guildId, i.user.id)) lines.push('-# 오늘은 이미 받아서 내가 이기면 XP는 없어요.');
    }
    return lines.join('\n');
  }
  // 한 명을 고르면 나와, 두 명을 고르면 그 둘을 견준다
  const pick = i => i.update(pickCard(i, i.values.length === 2 ? i.values : i.values[0] === i.user.id ? null : [i.user.id, i.values[0]]));

  // ── 그림 ──
  const busyCard = (game, pair) => payload(card({ color: 'info', header: `${gameTag(game)} 전적 대결 준비 중...`, sub: `${game.name} · 잠시만 기다려 주세요`, blocks: [versus(pair)] }));
  const noSpin = err => { console.error('전적 대결 연출을 못 그려 멈춘 그림만 올립니다:', err?.message ?? err); return null; };
  // 두 사람의 기록을 받아 그림까지 만든다 → { view, png, clip(움직이는 그림. 미리올리기.js), names }, 안 되면 { problem: 안내 }
  async function make(i, game, pair) {
    const targets = pair.map(id => getLinked(id)?.[game.id]);
    const missing = pair.find((_, n) => !targets[n]); // 버튼을 띄워 둔 사이에 연결이 풀린 경우
    if (missing) return { problem: `<@${missing}>님의 **${game.name}** 계정이 연결돼 있지 않아요.` };
    const [known, ...found] = await Promise.all([memberNames(i.guild, pair), ...targets.map(t => services[game.id].lookup(game.target(t), firstTab(game)))]);
    const bad = found.findIndex(res => !res.ok);
    if (bad >= 0) return { problem: `<@${pair[bad]}>님: ${found[bad].kind === 'not_found' ? renamedMessage(false) : found[bad].message}` };
    const view = buildCompare(game.id, found[0].view, found[1].view);
    if (view.empty !== undefined) return { problem: `<@${pair[view.empty]}>님은 겨룰 **${game.name}** 기록이 없어요.` };
    await addArt(view, services[game.id].art);
    const clip = prepare(i.client, () => compareSpin(view).catch(noSpin), 'compare.gif'), png = await compare(view);
    const names = pair.map(id => (known.has(id) ? escapeMarkdown(known.get(id)) : `<@${id}>`));
    if (png) return { view, png, clip, names };
    clip.drop();
    return { problem: '그림을 만들지 못했어요. 잠시 후 다시 해 주세요.' };
  }
  // 신청을 보내면 답을 기다리는 동안 미리 만들어 둔다. 그 사이 계정을 바꿨거나 만들지 못했으면 수락한 뒤에 다시 만든다
  const linksOf = (game, pair) => JSON.stringify(pair.map(id => getLinked(id)?.[game.id] ?? null));
  const discard = asking => asking?.made?.then(made => made?.clip?.drop());
  async function makeOrReuse(i, game, pair, asking) {
    const ready = asking?.made && asking.links === linksOf(game, pair) ? await asking.made : null;
    if (ready?.png) return ready;
    discard(asking);
    return make(i, game, pair);
  }
  // 그림을 올리고, 다 재생되면 결과 글과 선명한 그림으로 바꾼다(미리 바꾸면 결과를 먼저 알게 된다). XP 도 그때 준다.
  // post: 처음 올리기, edit: 그 글 고치기, settle: 이긴 사람 번호 → { xp } | { why }
  async function play(i, game, pair, { view, png, clip, names }, { post, edit, settle }) {
    const gif = await clip.take();
    const top = pair.includes(i.user.id) ? undefined : requesterLine(requesterOf(i)), small = s => `-# ${s ?? `${game.name} 전적 대결`}`;
    // 제목 한 줄과 그 아래 한 줄. 재생 중과 결과의 줄 수를 같게 해서 결과로 바뀔 때 그림 자리가 튀지 않는다
    const screen = (file, name, title, line) => {
      const { src, files } = media(file, name);
      return { ...payload(card({ color: game.color, top, header: `${title}\n${line}`, blocks: [{ image: src, divider: true }], footer: zoomFooter })), files };
    };
    const start = [`⚔️ ${names.join(' vs ')}`, small()];
    await post(gif ? screen(gif, 'compare.gif', ...start) : screen(png, 'compare.png', ...start));
    if (gif) await wait(SPIN_LOAD_MS + gif.length / SPIN_BYTES_PER_MS + playMs(view));
    const winner = leader(compareRows(...view.sides).score), got = settle(winner, view.games);
    const end = [winner === null ? '🤝 비겼어요' : `🏆 ${names[winner]} 승리!`, got.xp ? `**+${got.xp} XP** 획득` : small(got.why)];
    await edit(screen(png, 'compare.png', ...end)).catch(err => console.error('전적 대결 결과를 고치지 못해 움직이는 그림의 마지막 장면을 남깁니다:', err?.message ?? err));
    clip.drop();
    if (got.leveledUp) await announce(i.client, i.guildId, pair[winner], got.newLevel);
  }
  const cantPost = err => { console.error('전적 대결 이미지를 올리지 못함:', err); return '이미지를 올리지 못했어요.\n봇이 이 채널에 파일을 올릴 수 있는지 확인해 주세요.'; };

  // ── 신청 없이 바로 대결 ── why: XP 가 없는 까닭(남의 둘이면 없음)
  async function runNow(i, game, pair, why) {
    await i.update(busyCard(game, pair));
    const made = await make(i, game, pair), again = note => i.editReply(pickCard(i, pair, { note }));
    if (made.problem) return again(made.problem);
    let sent;
    const post = async p => { sent = await i.channel.send(p); await i.deleteReply().catch(() => {}); };
    try {
      await play(i, game, pair, made, { post, edit: p => sent.edit(p), settle: () => ({ why }) });
    } catch (err) {
      if (sent) throw err;
      return again(cantPost(err));
    }
  }

  // ── 신청 ──
  const inviteCard = (game, [from, to]) => payload(card({
    color: game.color, header: `${gameTag(game)} ${game.name} 전적 대결 신청`, sub: `<t:${Math.floor((now() + INVITE_MS) / 1000)}:t>까지 답해 주세요`,
    blocks: [`### <@${from}>  →  <@${to}>\n이긴 사람은 **${WIN_XP} XP**를 받아요.\n져도 잃는 것은 없어요.`],
    rows: [rowOf(...[['ok', '수락', '✅', ButtonStyle.Success], ['no', '거절', '❌'], ['see', 'XP 없이 보기', '👀']].map(([action, label, emoji, style]) => button(`record:duel:${action}:${game.code}:${from}:${to}`, label, emoji, style)))],
  }), { allowedMentions: { users: [to] } });
  const expired = pair => notice(`⏰ **시간이 지나 전적 대결 신청을 닫았어요.**\n${versus(pair)}`);

  async function invite(i, game, pair) {
    const [from] = pair, key = pair.join(':'), refuse = note => i.update(pickCard(i, pair, { note }));
    if (waiting.has(from)) return refuse('아직 답을 기다리는 신청이 있어요.\n그 신청을 취소하면 새로 보낼 수 있어요.');
    for (const [k, at] of asked) if (now() - at >= INVITE_MS) asked.delete(k);
    if (asked.has(key)) return refuse('조금 전에 신청한 상대예요.\n10분 뒤에 다시 신청할 수 있어요.');
    const mine = {};
    waiting.set(from, mine);
    await i.deferUpdate();
    try {
      mine.message = await i.channel.send(inviteCard(game, pair));
    } catch (err) {
      waiting.delete(from);
      console.error('전적 대결 신청을 올리지 못함:', err);
      return i.editReply(pickCard(i, pair, { note: '신청을 올리지 못했어요.\n봇이 이 채널에 글을 쓸 수 있는지 확인해 주세요.' }));
    }
    asked.set(key, now());
    mine.links = linksOf(game, pair);
    mine.made = make(i, game, pair).catch(() => null);
    wait(INVITE_MS).then(() => {
      if (waiting.get(from) !== mine) return;
      waiting.delete(from);
      discard(mine);
      close(mine.message.id);
      return mine.message.edit(expired(pair));
    }).catch(() => {}); // 그 사이 지워진 글
    await i.deleteReply().catch(() => {});
  }
  function close(messageId) {
    closed.add(messageId);
    if (closed.size > 200) closed.delete(closed.values().next().value); // 가장 오래된 것부터 잊는다
  }

  // 신청 글의 버튼. 수락은 상대만, 거절은 상대와 신청한 사람(취소), XP 없이 보기는 신청한 사람만
  async function answer(i, action, game, pair) {
    const [from, to] = pair, me = i.user.id, id = i.message.id;
    if (!{ ok: [to], no: [to, from], see: [from] }[action].includes(me)) {
      return i.reply(notice(`🙅 **${action === 'see' ? '신청한 사람만 누를 수 있어요.' : '신청받은 사람만 누를 수 있어요.'}**`, { ephemeral: true, tone: 'warn' }));
    }
    if (closed.has(id)) return i.deferUpdate();
    close(id);
    const asking = waiting.get(from)?.message?.id === id ? waiting.get(from) : null; // 봇이 다시 켜졌으면 없다
    if (asking) waiting.delete(from);
    const late = now() - i.message.createdTimestamp > INVITE_MS;
    if (late || action === 'no') discard(asking);
    if (late) return i.update(expired(pair));
    if (action === 'no') return i.update(notice(me === to ? `❌ **<@${to}>님이 전적 대결을 거절했어요.**` : `❌ **<@${from}>님이 전적 대결 신청을 취소했어요.**`));
    if (action === 'ok') asked.delete(pair.join(':'));
    await i.update(busyCard(game, pair));
    const made = await makeOrReuse(i, game, pair, asking);
    const failed = problem => i.editReply(payload(card({ color: 'warn', header: '⚠️ 대결하지 못했어요', sub: `${game.name} 전적 대결`, blocks: [`${versus(pair)}\n${problem}`] })));
    if (made.problem) return failed(made.problem);
    let posted = false;
    const settle = (winner, counts) => (action === 'ok' ? rules.settle(i.guildId, pair, winner, game, counts) : { why: '상대의 답을 기다리지 않아 XP는 없어요.' });
    try {
      await play(i, game, pair, made, { post: async p => { await i.editReply(p); posted = true; }, edit: p => i.editReply(p), settle });
    } catch (err) {
      if (posted) throw err;
      return failed(cantPost(err));
    }
  }

  // 버튼: record:vs… 와 record:duel…
  function press(i) {
    const [, kind, ...rest] = i.customId.split(':');
    const [action, code, ...pair] = kind === 'duel' ? rest : [null, ...rest];
    const game = games.find(g => g.code === code);
    if (!game) return i.update(pickCard(i));
    if (action) return answer(i, action, game, pair);
    const mine = pair[0] === i.user.id, why = mine ? rules.problem(i.guildId, pair, game.id) : null;
    return mine && !why ? invite(i, game, pair) : runNow(i, game, pair, why);
  }

  return { pickCard, pick, press };
}

module.exports = { createCompareFlow };
