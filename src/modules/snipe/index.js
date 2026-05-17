const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const snipeStore = require("../../core/snipeStore");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder().setName("snipe").setDescription("Last deleted message in channel"),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "snipe");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const data = snipeStore.get(interaction.channelId);
        if (!data) return interaction.reply({ content: "Nothing to snipe.", ephemeral: true });
        const embed = new EmbedBuilder()
          .setAuthor({ name: data.author })
          .setDescription(data.content || "*empty*")
          .setTimestamp(data.at);
        return interaction.reply({ embeds: [embed], ephemeral: true });
      },
    },
  ];
}

function registerEvents(client) {
  client.on("messageDelete", (msg) => {
    if (!msg.guild || !msg.author || msg.author.bot) return;
    snipeStore.set(msg.channelId, { author: msg.author.tag, content: msg.content });
  });
}

module.exports = { id: "snipe", getSlashCommands, registerEvents };
