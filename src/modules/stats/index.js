const { SlashCommandBuilder } = require("discord.js");
const { getDb } = require("../../core/database");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("msgstats")
        .setDescription("Message statistics (discord-js-bot stats port)")
        .addUserOption((o) => o.setName("user")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "stats");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const user = interaction.options.getUser("user") || interaction.user;
        const row = getDb()
          .prepare("SELECT count FROM message_stats WHERE guild_id=? AND user_id=?")
          .get(interaction.guildId, user.id);
        return interaction.reply({ content: `${user.tag}: **${row?.count || 0}** messages tracked.` });
      },
    },
    {
      data: new SlashCommandBuilder().setName("msgleaderboard").setDescription("Top messengers"),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "stats");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const rows = getDb()
          .prepare("SELECT user_id, count FROM message_stats WHERE guild_id=? ORDER BY count DESC LIMIT 10")
          .all(interaction.guildId);
        const lines = rows.map((r, i) => `${i + 1}. <@${r.user_id}> – ${r.count}`);
        return interaction.reply({ content: lines.length ? lines.join("\n") : "No data." });
      },
    },
  ];
}

function registerEvents(client) {
  client.on("messageCreate", async (msg) => {
    if (!msg.guild || msg.author.bot) return;
    const g = moduleGuard(msg.guild.id, "stats");
    if (!g.ok) return;
    const db = getDb();
    const ex = db.prepare("SELECT count FROM message_stats WHERE guild_id=? AND user_id=?").get(msg.guild.id, msg.author.id);
    if (ex) db.prepare("UPDATE message_stats SET count=count+1 WHERE guild_id=? AND user_id=?").run(msg.guild.id, msg.author.id);
    else db.prepare("INSERT INTO message_stats (guild_id, user_id, count) VALUES (?,?,1)").run(msg.guild.id, msg.author.id);
  });
}

module.exports = { id: "stats", getSlashCommands, registerEvents };
