// 대결.js — 전적 대결의 화면과 흐름: 상대 고르기 → 신청 → 수락 → 움직이는 그림 → 결과와 XP.
// 게임 계정을 연결하지 않은 사람은 신청하거나 수락할 때 연결 창이 먼저 뜨고, 연결되면 하던 일이 그대로 이어진다.
// 어디서 열리는지는 계정.js(canCompareHere), XP 규칙은 대결규칙.js, 그림은 비교.js · 비교그림.js · 비교연출.js 에 있다.
//
// customId:
//   record:vs / record:vs_pick                 — 고르는 카드 / 대결할 멤버 고르기
//   record:vs:<게임>:<왼쪽>:<오른쪽>            — 게임을 누름. 나와 상대면 신청을 보내고, XP 를 걸 수 없거나 남의 둘이면 바로 대결
//   record:duel:<ok|no|see>:<게임>:<신청한 사람>:<상대> — 신청 글의 버튼. 이 글자와 글을 올린 때만으로 이어지므로 봇이 다시 켜져도 눌린다
//   record:vs_link:<게임>:<나>:<상대> / record:duel_link:<게임>:<신청한 사람>:<상대> — 신청하려던 사람 / 수락하려던 사람의 연결 창
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, UserSelectMenuBuilder, AttachmentBuilder, MessageFlags, escapeMarkdown } = require('discord.js');
const { card, payload, notice } = require('../공통/카드');
const { buildCompare, addArt } = require('./비교');
const { compareRows } = require('./비교집계');
const { leader } = require('./비교그림').parts;
const { playMs } = require('./비교연출');
const { WIN_XP, PAIR_DAYS } = require('./대결규칙');

const INVITE_MS = 10 * 60 * 1000; // 신청에 답할 수 있는 시간. 같은 상대를 다시 부를 수 있는 간격이기도 하다
const LINK_MS = 5 * 60 * 1000;    // 수락을 누르고 연결 창에 적는 동안 더 기다려 주는 시간
// 움직이는 그림을 선명한 그림으로 바꾸는 때: 받기 시작하는 시간 + 크기에 따른 받는 시간 + 재생 시간. 마지막 장면이 그 그림과 같아서 조금 늦어도 티가 나지 않는다.
const SPIN_LOAD_MS = 1000, SPIN_BYTES_PER_MS = 1500;

const rowOf = (...items) => new ActionRowBuilder().addComponents(...items);
const button = (id, label, emoji, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(style);
const change = (i, p) => (i.replied || i.deferred ? i.editReply(p) : i.update(p)); // 누른 글을 고친다(연결 창을 거쳐 왔으면 이미 한 번 고친 뒤다)
const versus = pair => `<@${pair[0]}>  vs  <@${pair[1]}>`;

// games: 게임 표, services: 게임별 조회, rules: createDuelRules(), memberNames: (서버, 유저 id 들) → Map<id, 별명>
// linkWindow: { open(i, 게임, customId, 제목): 그 게임만 적는 연결 창, save(i, 게임): 제출한 계정을 확인해 저장 → 안 되면 까닭, 되면 null }, parts: 전적 검색과 같이 쓰는 글자·이름 함수(index.js)
function createCompareFlow({ games, services, getLinked, memberNames, rules, compare, compareSpin, wait, announce, now, canSearchHere, linkWindow, parts }) {
  const { gameTag, requesterLine, requesterOf, firstTab, renamedMessage, zoomFooter } = parts;
  const waiting = new Map(); // 신청한 사람 → 답을 기다리는 신청 { message, made, links, linkingAt }(한 사람이 한 번에 하나)
  const asked = new Map();   // '신청한 사람:상대' → 신청한 때(같은 사람을 연달아 부르지 못하게)
  const closed = new Set();  // 이미 답한 신청 글(거의 동시에 두 번 누른 것을 거른다)

  const has = (id, game) => !!getLinked(id)?.[game.id];

  // ── 고르는 카드 ── pair: [왼쪽, 오른쪽] 유저 id. undefined 는 아직 안 고름, null 은 나 혼자를 고름
  // 누를 수 있는 게임: 연결은 누른 뒤에 이어서 하면 되니 내가 겨룰 때는 다 된다. 다만 신청 없이 바로 겨루면(XP 를 걸 수 없음) 상대가, 남의 둘이면 둘 다 연결해 두었어야 한다
  const playable = (i, pair, g) => (pair[0] !== i.user.id ? pair.every(id => has(id, g)) : has(pair[1], g) || !rules.problem(i.guildId, pair, g.id));
  function pickCard(i, pair, { note, ephemeral } = {}) {
    const open = g => !!pair && playable(i, pair, g);
    const pick = new UserSelectMenuBuilder().setCustomId('record:vs_pick').setPlaceholder('👥 대결할 멤버를 골라 주세요 (최대 2명)').setMinValues(1).setMaxValues(2);
    if (pair) pick.setDefaultUsers(...pair);
    const gameRow = rowOf(...games.map(g => button(`record:vs:${g.code}:${pair ? pair.join(':') : 'none'}`, g.name, g.emoji(), g.style).setDisabled(!open(g))));
    const last = [button('record:link', '계정 연결', '🔗'), ...(canSearchHere(i) ? [button('record:home', '돌아가기', '↩️')] : [])];
    return payload(card({
      color: note || pair === null ? 'warn' : 'info', header: '⚔️ 전적 대결', sub: games.map(g => g.name).join(' · '),
      blocks: [note ? `### ⚠️ 대결하지 못했어요\n${note}` : null, guide(i, pair, games.filter(open).length), { rows: [rowOf(pick), gameRow, rowOf(...last)] }],
      footer: `이기면 ${WIN_XP} XP · 하루 한 번 · 같은 상대는 ${PAIR_DAYS}일에 한 번`,
    }), { ephemeral });
  }
  function guide(i, pair, count) {
    if (pair === null) return '나 말고 다른 멤버를 골라 주세요.';
    if (!pair) return '한 명을 고르면 **나와** 겨루고,\n두 명을 고르면 **그 둘이** 겨뤄요.';
    const lines = [`### ${versus(pair)}`], why = rules.problem(i.guildId, pair), some = count < games.length;
    if (pair[0] !== i.user.id) {
      if (!count) lines.push('두 사람이 함께 연결해 둔 게임이 없어요.', '각자 **계정 연결**을 먼저 해 주세요.');
      else lines.push('대결할 게임을 눌러 주세요.', '-# XP는 내가 겨룰 때만 걸 수 있어요.', ...(some ? ['-# 둘 다 연결해 둔 게임만 누를 수 있어요.'] : []));
    } else if (why) {
      lines.push(count ? '대결할 게임을 눌러 주세요.' : '상대가 연결해 둔 게임이 없어요.', `-# ${why}`, ...(count && some ? ['-# 상대가 연결해 둔 게임만 누를 수 있어요.'] : []));
    } else {
      lines.push('게임을 누르면 상대에게 신청을 보내요.', `이긴 사람은 **${WIN_XP} XP**를 받아요.`);
      if (rules.usedToday(i.guildId, i.user.id)) lines.push('-# 오늘은 이미 받아서 내가 이기면 XP는 없어요.');
      const rest = [['나', pair[0]], ['상대', pair[1]]].map(([who, id]) => [who, games.filter(g => !has(id, g)).map(g => g.name)]).filter(([, names]) => names.length);
      if (rest.length) lines.push(`-# 🔗 연결 전: ${rest.map(([who, names]) => `${who}(${names.length === games.length ? '전부' : names.join(', ')})`).join(' · ')}`, '-# 그래도 누르면 이어서 연결할 수 있어요.');
    }
    return lines.join('\n');
  }
  // 한 명을 고르면 나와, 두 명을 고르면 그 둘을 견준다
  const pick = i => i.update(i.users?.some(u => u.bot) ? pickCard(i, undefined, { note: '봇과는 겨룰 수 없어요.\n다른 멤버를 골라 주세요.' }) : pickCard(i, i.values.length === 2 ? i.values : i.values[0] === i.user.id ? null : [i.user.id, i.values[0]]));

  // ── 그림 ──
  const busyCard = (game, pair) => payload(card({ color: 'info', header: `${gameTag(game)} 전적 대결 준비 중...`, sub: `${game.name} · 잠시만 기다려 주세요`, blocks: [versus(pair)] }));
  const noSpin = err => { console.error('전적 대결 연출을 못 그려 멈춘 그림만 올립니다:', err?.message ?? err); return null; };
  // 두 사람의 기록을 받아 그림까지 만든다 → { view, png, gif, names }, 안 되면 { problem: 안내 }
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
    const [png, gif] = await Promise.all([compare(view), compareSpin(view).catch(noSpin)]);
    const names = pair.map(id => (known.has(id) ? escapeMarkdown(known.get(id)) : `<@${id}>`));
    return png ? { view, png, gif, names } : { problem: '그림을 만들지 못했어요. 잠시 후 다시 해 주세요.' };
  }
  // 신청을 보내면 답을 기다리는 동안 미리 만들어 둔다. 그 사이 계정을 바꿨거나 만들지 못했으면 수락한 뒤에 다시 만든다
  const linksOf = (game, pair) => JSON.stringify(pair.map(id => getLinked(id)?.[game.id] ?? null));
  async function makeOrReuse(i, game, pair, asking) {
    const ready = asking?.made && asking.links === linksOf(game, pair) ? await asking.made : null;
    return ready?.png ? ready : make(i, game, pair);
  }
  // 그림을 올리고, 다 재생되면 결과 글과 선명한 그림으로 바꾼다(미리 바꾸면 결과를 먼저 알게 된다). XP 도 그때 준다.
  // post: 처음 올리기, edit: 그 글 고치기, settle: 이긴 사람 번호 → { xp } | { why }
  async function play(i, game, pair, { view, png, gif, names }, { post, edit, settle }) {
    const top = pair.includes(i.user.id) ? undefined : requesterLine(requesterOf(i)), small = s => `-# ${s ?? `${game.name} 전적 대결`}`;
    // 제목 한 줄과 그 아래 한 줄. 재생 중과 결과의 줄 수를 같게 해서 결과로 바뀔 때 그림 자리가 튀지 않는다
    const screen = (file, name, title, line) => ({
      ...payload(card({ color: game.color, top, header: `${title}\n${line}`, blocks: [{ image: `attachment://${name}`, divider: true }], footer: zoomFooter })),
      files: [new AttachmentBuilder(file, { name })],
    });
    const start = [`⚔️ ${names.join(' vs ')}`, small()];
    await post(gif ? screen(gif, 'compare.gif', ...start) : screen(png, 'compare.png', ...start));
    if (gif) await wait(SPIN_LOAD_MS + gif.length / SPIN_BYTES_PER_MS + playMs(view));
    const winner = leader(compareRows(...view.sides).score), got = settle(winner, view.games);
    const end = [winner === null ? '🤝 비겼어요' : `🏆 ${names[winner]} 승리!`, got.xp ? `**+${got.xp} XP** 획득` : small(got.why)];
    await edit(screen(png, 'compare.png', ...end)).catch(err => console.error('전적 대결 결과를 고치지 못해 움직이는 그림의 마지막 장면을 남깁니다:', err?.message ?? err));
    if (got.leveledUp) await announce(i.client, i.guildId, pair[winner], got.newLevel);
  }
  const cantPost = err => { console.error('전적 대결 이미지를 올리지 못함:', err); return '이미지를 올리지 못했어요.\n봇이 이 채널에 파일을 올릴 수 있는지 확인해 주세요.'; };

  // ── 신청 없이 바로 대결 ── why: XP 가 없는 까닭(남의 둘이면 없음)
  async function runNow(i, game, pair, why) {
    await change(i, busyCard(game, pair));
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
  // at: 신청한 때, checking: 상대가 적은 계정을 확인하는 중(버튼을 뺀다)
  function inviteCard(game, [from, to], { at = now(), checking = false } = {}) {
    const linked = has(to, game); // 상대가 연결 전이면 볼 기록이 없어 'XP 없이 보기'는 뺀다
    const buttons = [['ok', '수락', '✅', ButtonStyle.Success], ['no', '거절', '❌'], ...(linked ? [['see', 'XP 없이 보기', '👀']] : [])];
    const link = checking ? `\n-# ⏳ <@${to}>님의 ${game.name} 계정을 확인하는 중이에요.` : linked ? '' : `\n-# 🔗 <@${to}>님은 아직 ${game.name} 계정 연결 전이에요.\n-# 수락하면 연결 창이 뜨고, 연결되면 바로 시작해요.`;
    return payload(card({
      color: game.color, header: `${gameTag(game)} ${game.name} 전적 대결 신청`, sub: `<t:${Math.floor((at + INVITE_MS) / 1000)}:t>까지 답해 주세요`,
      blocks: [`### <@${from}>  →  <@${to}>\n이긴 사람은 **${WIN_XP} XP**를 받아요.\n져도 잃는 것은 없어요.${link}`],
      rows: checking ? [] : [rowOf(...buttons.map(([action, label, emoji, style]) => button(`record:duel:${action}:${game.code}:${from}:${to}`, label, emoji, style)))],
    }), { allowedMentions: { users: [to] } });
  }
  const expired = pair => notice(`⏰ **시간이 지나 전적 대결 신청을 닫았어요.**\n${versus(pair)}`);

  // 지금 신청할 수 없는 까닭. 보낼 수 있으면 null
  function refusal(pair) {
    if (waiting.has(pair[0])) return '아직 답을 기다리는 신청이 있어요.\n그 신청을 취소하면 새로 보낼 수 있어요.';
    for (const [k, at] of asked) if (now() - at >= INVITE_MS) asked.delete(k);
    return asked.has(pair.join(':')) ? '조금 전에 신청한 상대예요.\n10분 뒤에 다시 신청할 수 있어요.' : null;
  }
  async function invite(i, game, pair) {
    const [from, to] = pair, mine = {};
    waiting.set(from, mine);
    if (!i.replied) await i.deferUpdate();
    try {
      mine.message = await i.channel.send(inviteCard(game, pair));
    } catch (err) {
      waiting.delete(from);
      console.error('전적 대결 신청을 올리지 못함:', err);
      return i.editReply(pickCard(i, pair, { note: '신청을 올리지 못했어요.\n봇이 이 채널에 글을 쓸 수 있는지 확인해 주세요.' }));
    }
    asked.set(pair.join(':'), now());
    mine.links = linksOf(game, pair);
    mine.made = has(to, game) ? make(i, game, pair).catch(() => null) : null;
    wait(INVITE_MS).then(() => {
      const more = (mine.linkingAt ?? -Infinity) + LINK_MS - now(); // 연결 창에 적는 중이면 더 기다린다
      return more > 0 && waiting.get(from) === mine ? wait(more) : null;
    }).then(() => {
      if (waiting.get(from) !== mine) return;
      waiting.delete(from);
      close(mine.message.id);
      return mine.message.edit(expired(pair));
    }).catch(() => {}); // 그 사이 지워진 글
    await i.deleteReply().catch(() => {});
  }
  function close(messageId) {
    closed.add(messageId);
    if (closed.size > 200) closed.delete(closed.values().next().value); // 가장 오래된 것부터 잊는다
  }

  const askingOf = (id, from) => (waiting.get(from)?.message?.id === id ? waiting.get(from) : null); // 봇이 다시 켜졌으면 없다

  // 신청 글의 버튼. 수락은 상대만, 거절은 상대와 신청한 사람(취소), XP 없이 보기는 신청한 사람만
  async function answer(i, action, game, pair) {
    const [from, to] = pair, me = i.user.id, id = i.message.id;
    if (!{ ok: [to], no: [to, from], see: [from] }[action].includes(me)) {
      return i.reply(notice(`🙅 **${action === 'see' ? '신청한 사람만 누를 수 있어요.' : '신청받은 사람만 누를 수 있어요.'}**`, { ephemeral: true, tone: 'warn' }));
    }
    if (closed.has(id)) return i.deferUpdate();
    const asking = askingOf(id, from), late = now() - i.message.createdTimestamp > INVITE_MS;
    if (action === 'ok' && !late && !has(to, game)) { // 연결부터 한다. 제출하면 linkAndFight 가 이어받는다
      if (asking) asking.linkingAt = now();
      return linkWindow.open(i, game, `record:duel_link:${game.code}:${from}:${to}`, `${game.name} 연결하고 대결 시작`);
    }
    close(id);
    if (asking) waiting.delete(from);
    if (late) return i.update(expired(pair));
    if (action === 'no') return i.update(notice(me === to ? `❌ **<@${to}>님이 전적 대결을 거절했어요.**` : `❌ **<@${from}>님이 전적 대결 신청을 취소했어요.**`));
    return fight(i, action, game, pair, asking);
  }
  // 신청 글을 그 자리에서 대결로 바꾼다. action: 'ok' | 'see'(XP 없음)
  async function fight(i, action, game, pair, asking) {
    if (action === 'ok') asked.delete(pair.join(':'));
    await change(i, busyCard(game, pair));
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

  // ── 연결 창을 제출함 ──
  const aside = (color, header, game, text) => payload(card({ color, header, sub: `${game.name} 전적 대결`, blocks: [text] }), { ephemeral: true });
  // 수락하려던 사람: 연결되면 바로 대결, 안 되면 신청 글을 되돌리고 까닭은 그 사람에게만 알린다
  async function linkAndFight(i, game, pair) {
    const [from] = pair, { id, createdTimestamp: at } = i.message;
    if (closed.has(id) || now() - at > INVITE_MS + LINK_MS) { // 적는 사이 취소됐거나 시간이 지남
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      return i.editReply(aside('muted', '⏰ 그 사이 신청이 끝났어요', game, await linkWindow.save(i, game) ?? '계정은 연결해 뒀어요.\n다음에는 바로 겨룰 수 있어요.'));
    }
    const asking = askingOf(id, from);
    close(id);
    if (asking) waiting.delete(from);
    await i.update(inviteCard(game, pair, { at, checking: true }));
    const problem = await linkWindow.save(i, game);
    if (!problem) return fight(i, 'ok', game, pair, asking);
    const late = now() - at > INVITE_MS;
    if (!late) {
      closed.delete(id);
      if (asking && !waiting.has(from)) waiting.set(from, asking);
    }
    await i.editReply(late ? expired(pair) : inviteCard(game, pair, { at }));
    return i.followUp(aside('err', '❌ 연결하지 못했어요', game, `${problem}\n\n${late ? '신청한 지 10분이 지나 이 신청은 닫았어요.' : '신청 글의 **수락**을 다시 누르면 적은 글자 그대로 열려요.'}`));
  }
  // 신청하려던 사람: 연결되면 하던 대로 신청을 보낸다
  async function linkAndGo(i, game, pair) {
    await i.update(payload(card({ color: 'info', header: `${gameTag(game)} ${game.name} 계정을 확인하는 중이에요`, sub: '잠시만 기다려 주세요', blocks: [versus(pair)] })));
    const problem = await linkWindow.save(i, game);
    return problem ? i.editReply(pickCard(i, pair, { note: `${problem}\n-# 게임을 다시 누르면 적은 글자 그대로 열려요.` })) : go(i, game, pair);
  }
  function submit(i) {
    const [, kind, code, ...pair] = i.customId.split(':'), game = games.find(g => g.code === code);
    return kind === 'duel_link' ? linkAndFight(i, game, pair) : linkAndGo(i, game, pair);
  }

  // 고른 게임으로: 나와 상대면 신청(내가 연결 전이면 연결 창부터), XP 를 걸 수 없거나 남의 둘이면 바로 대결
  function go(i, game, pair) {
    const mine = pair[0] === i.user.id, why = mine ? rules.problem(i.guildId, pair, game.id) : null, asks = mine && !why;
    const no = asks ? refusal(pair) : null;
    if (no) return change(i, pickCard(i, pair, { note: no }));
    if (mine && !has(pair[0], game)) return linkWindow.open(i, game, `record:vs_link:${game.code}:${pair.join(':')}`, `${game.name} 연결하고 ${asks ? '신청 보내기' : '대결 시작'}`);
    return asks ? invite(i, game, pair) : runNow(i, game, pair, why);
  }

  // 버튼: record:vs… 와 record:duel…
  function press(i) {
    const [, kind, ...rest] = i.customId.split(':');
    const [action, code, ...pair] = kind === 'duel' ? rest : [null, ...rest];
    const game = games.find(g => g.code === code);
    if (!game) return i.update(pickCard(i));
    return action ? answer(i, action, game, pair) : go(i, game, pair);
  }

  return { pickCard, pick, press, submit };
}

module.exports = { createCompareFlow };
