// 소식카드.js — 소식 알림 카드(패치노트·점검·쿠폰)가 함께 쓰는 모양. 글줄 + 오른쪽 게임 썸네일 + "내용 보기" 버튼.

const {
  ContainerBuilder, SectionBuilder, TextDisplayBuilder, ThumbnailBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
} = require('discord.js');
const { thumbUrlFor } = require('../공통/썸네일');

const KST_MS = 9 * 60 * 60_000;
const TITLE_MAX = 200;

function kstDayText(at) {
  if (at == null) return null;
  const d = new Date(at + KST_MS);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 게시`;
}

const text = content => new TextDisplayBuilder().setContent(content);
const cutTitle = title => (title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1)}…` : title);

// head: 첫 줄(작은 글씨), title: 제목, sub: 제목 아래 작은 글씨(없으면 뺌), extend(container): 버튼 위에 더 넣을 것
function newsCard({ game, color = game.color, head, title, sub, url, extend }) {
  const lines = [text(`-# ${head}`), text(`### ${cutTitle(title)}`)];
  if (sub) lines.push(text(`-# ${sub}`));
  const container = new ContainerBuilder().setAccentColor(color);
  // 내전/모집과 같은 여백 넣은 썸네일(공통/썸네일.js) — 준비 전이면 원래 이모지 그림, 원래 이모지도 없는 게임이면 썸네일 없이
  const thumb = thumbUrlFor(game.emojiId);
  if (thumb) {
    container.addSectionComponents(new SectionBuilder().addTextDisplayComponents(...lines)
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb).setDescription(game.name)));
  } else {
    container.addTextDisplayComponents(...lines);
  }
  extend?.(container);
  container.addActionRowComponents(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('내용 보기').setEmoji('🔗').setURL(url),
  ));
  return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

module.exports = { newsCard, kstDayText, text };
