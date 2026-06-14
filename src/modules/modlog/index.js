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
        .addSubcommand((s) =>
          s
            .setName("toggle")
            .addStringOption((o) =>
              o
                .setName("type")
                .setRequired(true)
                .addChoices(
                  { name: "bans", value: "log_bans" },
                  { name: "kicks", value: "log_kicks" },
                  { name: "timeouts", value: "log_timeouts" },
                  { name: "warnings", value: "log_warnings" },
                  { name: "messages", value: "log_messages" }
                )
            )
            .addBooleanOption((o) => o.setName("enabled").setRequired(true))
        )
        .addSubcommand((s) => s.setName("history").addIntegerOption((o) => o.setName("limit").setMinValue(1).setMaxValue(25))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "modlog");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sub = interaction.options.getSubcommand();
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.modlog = sc.modules.modlog || { config: {} };
        const c = sc.modules.modlog.config;

        if (sub === "setup") {
          c.channel_id = interaction.options.getChannel("channel").id;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "Modlog channel set.", ephemeral: true });
        }

        if (sub === "toggle") {
          const key = interaction.options.getString("type");
          c[key] = interaction.options.getBoolean("enabled");
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: `${key} → **${c[key] ? "ON" : "OFF"}**`, ephemeral: true });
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
