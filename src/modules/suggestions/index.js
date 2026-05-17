const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("suggest")
        .setDescription("Submit a suggestion")
        .addStringOption((o) => o.setName("idea").setRequired(true)),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "suggestions");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const cfg = configManager.getModuleConfig(interaction.guildId, "suggestions");
        const ch = interaction.guild.channels.cache.get(cfg.channel_id);
        if (!ch?.isTextBased()) {
          return interaction.reply({ content: "Suggestions channel not configured.", ephemeral: true });
        }
        const msg = await ch.send({
          content: `**Suggestion** by ${interaction.user}\n${interaction.options.getString("idea")}`,
        });
        await msg.react("👍");
        await msg.react("👎");
        return interaction.reply({ content: "Suggestion posted!", ephemeral: true });
      },
    },
    {
      data: new SlashCommandBuilder()
        .setName("suggest-setup")
        .setDescription("Set suggestions channel")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addChannelOption((o) => o.setName("channel").setRequired(true)),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "suggestions");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.suggestions = sc.modules.suggestions || { config: {} };
        sc.modules.suggestions.config.channel_id = interaction.options.getChannel("channel").id;
        configManager.saveServerConfig(interaction.guildId, sc);
        return interaction.reply({ content: "Suggestions channel set.", ephemeral: true });
      },
    },
  ];
}

module.exports = { id: "suggestions", getSlashCommands };
