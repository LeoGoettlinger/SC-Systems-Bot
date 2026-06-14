const { SlashCommandBuilder, PermissionFlagsBits, AttachmentBuilder } = require("discord.js");
const { getDb } = require("../../core/database");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { xpForLevel } = require("../../core/messageTracking");
const { renderRankCard } = require("../../core/rankCard");

async function applyLevelRoles(member, level) {
  const roles = configManager.getModuleConfig(member.guild.id, "leveling").level_roles || {};
  for (const [lvl, roleId] of Object.entries(roles)) {
    if (level >= parseInt(lvl, 10)) await member.roles.add(roleId).catch(() => {});
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("level")
        .setDescription("Leveling & role rewards (Multipurpose ranking port)")
        .addSubcommand((s) => s.setName("rank").addUserOption((o) => o.setName("user")))
        .addSubcommand((s) => s.setName("card").addUserOption((o) => o.setName("user")))
        .addSubcommand((s) => s.setName("leaderboard"))
        .addSubcommand((s) =>
          s
            .setName("setrole")
            .setDescription("Role at level (admin)")
            .addIntegerOption((o) => o.setName("level").setRequired(true).setMinValue(1))
            .addRoleOption((o) => o.setName("role").setRequired(true))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "leveling");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sub = interaction.options.getSubcommand();
        const db = getDb();

        if (sub === "setrole") {
          if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
            return interaction.reply({ content: "Admin only.", ephemeral: true });
          }
          const sc = configManager.getServerConfig(interaction.guildId);
          sc.modules = sc.modules || {};
          sc.modules.leveling = sc.modules.leveling || { config: { level_roles: {} } };
          sc.modules.leveling.config.level_roles = sc.modules.leveling.config.level_roles || {};
          sc.modules.leveling.config.level_roles[interaction.options.getInteger("level")] = interaction.options.getRole("role").id;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "Level role saved.", ephemeral: true });
        }

        const user = interaction.options.getUser("user") || interaction.user;
        const row = db.prepare("SELECT * FROM leveling WHERE guild_id=? AND user_id=?").get(interaction.guildId, user.id) || { xp: 0, level: 0 };

        if (sub === "rank") {
          return interaction.reply({
            content: `<@${user.id}> – Level **${row.level}** | XP **${row.xp}** / ${xpForLevel(row.level + 1)}`,
          });
        }

        if (sub === "card") {
          await interaction.deferReply();
          const rankRows = db.prepare("SELECT user_id, xp FROM leveling WHERE guild_id=? ORDER BY xp DESC").all(interaction.guildId);
          const rankIdx = rankRows.findIndex((r) => r.user_id === user.id);
          const rank = rankIdx >= 0 ? rankIdx + 1 : rankRows.length + 1;
          const msgs =
            db.prepare("SELECT count FROM message_stats WHERE guild_id=? AND user_id=?").get(interaction.guildId, user.id)?.count || 0;
          const buf = await renderRankCard({
            user,
            level: row.level,
            xp: row.xp,
            rank,
            messages: msgs,
          });
          return interaction.editReply({ files: [new AttachmentBuilder(buf, { name: "rank.png" })] });
        }

        const rows = db.prepare("SELECT user_id, xp, level FROM leveling WHERE guild_id=? ORDER BY xp DESC LIMIT 15").all(interaction.guildId);
        const lines = rows.map((r, i) => `${i + 1}. <@${r.user_id}> L${r.level} (${r.xp} XP)`);
        return interaction.reply({ content: lines.length ? lines.join("\n") : "No data." });
      },
    },
  ];
}

module.exports = { id: "leveling", getSlashCommands, applyLevelRoles };
