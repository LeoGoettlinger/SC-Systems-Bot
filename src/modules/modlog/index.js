const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { getDb } = require("../../core/database");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("modlog")
        .setDescription("Mod log channel (Red modlog / discord-js-bot)")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((s) => s.setName("setup").addChannelOption((o) => o.setName("channel").setRequired(true)))
        .addSubcommand((s) => s.setName("history").addIntegerOption((o) => o.setName("limit").setMinValue(1).setMaxValue(25))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "modlog");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sub = interaction.options.getSubcommand();
        if (sub === "setup") {
          const sc = configManager.getServerConfig(interaction.guildId);
          sc.modules = sc.modules || {};
          sc.modules.modlog = sc.modules.modlog || { config: {} };
          sc.modules.modlog.config.channel_id = interaction.options.getChannel("channel").id;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "Modlog channel set.", ephemeral: true });
        }
        const limit = interaction.options.getInteger("limit") || 10;
        const rows = getDb()
          .prepare("SELECT action, detail, created_at FROM modlog_entries WHERE guild_id=? ORDER BY id DESC LIMIT ?")
          .all(interaction.guildId, limit);
        const lines = rows.map((r) => `**${r.action}** – ${r.detail} (<t:${Math.floor(r.created_at / 1000)}:R>)`);
        return interaction.reply({ content: lines.length ? lines.join("\n") : "No entries.", ephemeral: true });
      },
    },
  ];
}

module.exports = { id: "modlog", getSlashCommands };
