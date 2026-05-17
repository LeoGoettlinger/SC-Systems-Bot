const { SlashCommandBuilder } = require("discord.js");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("poll")
        .setDescription("Create a quick poll")
        .addStringOption((o) => o.setName("question").setRequired(true))
        .addStringOption((o) => o.setName("options").setDescription("Comma-separated, max 5").setRequired(true)),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "polls");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const question = interaction.options.getString("question");
        const options = interaction.options
          .getString("options")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 5);
        if (options.length < 2) return interaction.reply({ content: "Need at least 2 options.", ephemeral: true });
        const emojis = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];
        const body = options.map((o, i) => `${emojis[i]} ${o}`).join("\n");
        const msg = await interaction.reply({ content: `**${question}**\n${body}`, fetchReply: true });
        for (let i = 0; i < options.length; i++) await msg.react(emojis[i]);
      },
    },
  ];
}

module.exports = { id: "polls", getSlashCommands };
