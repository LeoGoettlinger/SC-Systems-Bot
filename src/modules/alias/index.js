const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { getDb } = require("../../core/database");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("alias")
        .setDescription("Command aliases (Red-DiscordBot port)")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((s) =>
          s.setName("add").addStringOption((o) => o.setName("alias").setRequired(true)).addStringOption((o) => o.setName("command").setRequired(true))
        )
        .addSubcommand((s) => s.setName("remove").addStringOption((o) => o.setName("alias").setRequired(true)))
        .addSubcommand((s) => s.setName("list")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "alias");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const db = getDb();
        const sub = interaction.options.getSubcommand();
        if (sub === "add") {
          db.prepare("INSERT OR REPLACE INTO aliases (guild_id, alias, command) VALUES (?,?,?)").run(
            interaction.guildId,
            interaction.options.getString("alias").toLowerCase(),
            interaction.options.getString("command").toLowerCase()
          );
          return interaction.reply({ content: "Alias saved.", ephemeral: true });
        }
        if (sub === "remove") {
          db.prepare("DELETE FROM aliases WHERE guild_id=? AND alias=?").run(
            interaction.guildId,
            interaction.options.getString("alias").toLowerCase()
          );
          return interaction.reply({ content: "Removed.", ephemeral: true });
        }
        const rows = db.prepare("SELECT alias, command FROM aliases WHERE guild_id=?").all(interaction.guildId);
        return interaction.reply({
          content: rows.map((r) => `\`${r.alias}\` → \`${r.command}\``).join("\n") || "None.",
          ephemeral: true,
        });
      },
    },
  ];
}

function resolveAlias(guildId, name) {
  const row = getDb().prepare("SELECT command FROM aliases WHERE guild_id=? AND alias=?").get(guildId, name);
  return row?.command || name;
}

module.exports = { id: "alias", getSlashCommands, resolveAlias };
