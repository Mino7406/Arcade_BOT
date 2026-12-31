const { SlashCommandBuilder } = require('discord.js');
const { startRecordCommand } = require('../../handlers/전적');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('전적')
    .setDescription('롤·발로란트·오버워치·이터널 리턴·메이플 전적을 이미지로 보여줍니다. 채팅과 놀이터에서는 전적 대결도 합니다.'),

  async execute(interaction) {
    await startRecordCommand(interaction);
  },
};
