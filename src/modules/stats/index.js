const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const { getDb } = require("../../core/database");
const { moduleGuard } = require("../../core/moduleUtils");
const { xpForLevel } = require("../../core/messageTracking");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("stats")
        .setDescription("Unified stats (discord-js-bot stats port)")
        .addSubcommand((s) => s.setName("profile").addUserOption((o) => o.setName("user")))
        .addSubcommand((s) => s.setName("messages").addUserOption((o) => o.setName("user")))
        .addSubcommand((s) => s.setName("leaderboard")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "stats");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const db = getDb();
        const sub = interaction.options.getSubcommand();
        const user = interaction.options.getUser("user") || interaction.user;

        if (sub === "messages") {
          const row = db.prepare("SELECT count FROM message_stats WHERE guild_id=? AND user_id=?").get(interaction.guildId, user.id);
          return interaction.reply({ content: `${user.tag}: **${row?.count || 0}** messages tracked.` });
        }

        if (sub === "leaderboard") {
          const rows = db
            .prepare("SELECT user_id, count FROM message_stats WHERE guild_id=? ORDER BY count DESC LIMIT 10")
            .all(interaction.guildId);
          const lines = rows.map((r, i) => `${i + 1}. <@${r.user_id}> – **${r.count}** msgs`);
          return interaction.reply({ content: lines.length ? lines.join("\n") : "No data yet." });
        }

        const msgs = db.prepare("SELECT count FROM message_stats WHERE guild_id=? AND user_id=?").get(interaction.guildId, user.id)?.count || 0;
        const lvl = db.prepare("SELECT xp, level FROM leveling WHERE guild_id=? AND user_id=?").get(interaction.guildId, user.id) || { xp: 0, level: 0 };
        const rankRows = db.prepare("SELECT user_id, xp FROM leveling WHERE guild_id=? ORDER BY xp DESC").all(interaction.guildId);
        const rankIdx = rankRows.findIndex((r) => r.user_id === user.id);
        const rank = rankIdx >= 0 ? rankIdx + 1 : "—";
        const needed = xpForLevel(lvl.level + 1);

        const embed = new EmbedBuilder()
          .setColor(0x5865f2)
          .setAuthor({ name: user.tag, iconURL: user.displayAvatarURL() })
          .addFields(
            { name: "Messages", value: String(msgs), inline: true },
            { name: "Level", value: String(lvl.level), inline: true },
            { name: "XP", value: `${lvl.xp} / ${needed}`, inline: true },
            { name: "Leaderboard rank", value: rank ? `#${rank}` : "—", inline: true }
          )
          .setFooter({ text: "Use /level card for a visual rank card" });

        return interaction.reply({ embeds: [embed] });
      },
    },
  ];
}

module.exports = { id: "stats", getSlashCommands };
