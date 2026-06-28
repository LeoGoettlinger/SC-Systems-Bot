const { SlashCommandBuilder } = require("discord.js");
const ms = require("ms");
const { getDb } = require("../../core/database");
const { moduleGuard } = require("../../core/moduleUtils");

const { isPrimaryShard } = require("../../core/shardUtils");

function onLoad(client) {
  if (!isPrimaryShard(client)) return;
  setInterval(() => tick(client), 15_000);
}

async function tick(client) {
  const due = getDb().prepare("SELECT * FROM reminders WHERE remind_at <= ?").all(Date.now());
  for (const r of due) {
    const ch = await client.channels.fetch(r.channel_id).catch(() => null);
    if (ch?.isTextBased()) await ch.send(`⏰ <@${r.user_id}> Reminder: ${r.message}`).catch(() => {});
    getDb().prepare("DELETE FROM reminders WHERE id=?").run(r.id);
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("remind")
        .setDescription("Set a reminder (GAwesomeBot / general port)")
        .addStringOption((o) => o.setName("time").setDescription("e.g. 10m, 2h").setRequired(true))
        .addStringOption((o) => o.setName("message").setRequired(true)),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "reminders");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const duration = ms(interaction.options.getString("time"));
        if (!duration || duration > 86400000 * 30) return interaction.reply({ content: "Invalid time (max 30d).", ephemeral: true });
        getDb()
          .prepare("INSERT INTO reminders (guild_id, user_id, channel_id, message, remind_at) VALUES (?,?,?,?,?)")
          .run(interaction.guildId, interaction.user.id, interaction.channelId, interaction.options.getString("message"), Date.now() + duration);
        return interaction.reply({ content: `Reminder set for <t:${Math.floor((Date.now() + duration) / 1000)}:R>`, ephemeral: true });
      },
    },
  ];
}

module.exports = { id: "reminders", onLoad, getSlashCommands };
