const { SlashCommandBuilder } = require("discord.js");
const { CronJob } = require("cron");
const { getDb } = require("../../core/database");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

let job;

function onLoad(client) {
  job = new CronJob("0 9 * * *", () => checkBirthdays(client), null, true, "Europe/Berlin");
}

function checkBirthdays(client) {
  const now = new Date();
  const day = now.getDate();
  const month = now.getMonth() + 1;
  const rows = getDb().prepare("SELECT * FROM birthdays WHERE day=? AND month=?").all(day, month);
  for (const row of rows) {
    const guild = client.guilds.cache.get(row.guild_id);
    if (!guild || !moduleGuard(guild.id, "birthday").ok) continue;
    const cfg = configManager.getModuleConfig(guild.id, "birthday");
    const ch = guild.channels.cache.get(cfg.channel_id);
    if (ch?.isTextBased()) ch.send(`🎂 Happy Birthday <@${row.user_id}>!`).catch(() => {});
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("birthday")
        .setDescription("Set your birthday")
        .addIntegerOption((o) => o.setName("day").setRequired(true).setMinValue(1).setMaxValue(31))
        .addIntegerOption((o) => o.setName("month").setRequired(true).setMinValue(1).setMaxValue(12)),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "birthday");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const day = interaction.options.getInteger("day");
        const month = interaction.options.getInteger("month");
        getDb()
          .prepare(
            "INSERT INTO birthdays (guild_id, user_id, day, month) VALUES (?,?,?,?) ON CONFLICT(guild_id, user_id) DO UPDATE SET day=excluded.day, month=excluded.month"
          )
          .run(interaction.guildId, interaction.user.id, day, month);
        return interaction.reply({ content: `Birthday set: ${day}/${month}`, ephemeral: true });
      },
    },
  ];
}

function onUnload() {
  job?.stop();
}

module.exports = { id: "birthday", onLoad, onUnload, getSlashCommands };
