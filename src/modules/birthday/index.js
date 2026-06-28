const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { CronJob } = require("cron");
const { getDb } = require("../../core/database");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { isPrimaryShard } = require("../../core/shardUtils");

let job;

function onLoad(client) {
  if (!isPrimaryShard(client)) return;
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
        .setDescription("Birthday announcements")
        .addSubcommand((s) =>
          s
            .setName("set")
            .addIntegerOption((o) => o.setName("day").setRequired(true).setMinValue(1).setMaxValue(31))
            .addIntegerOption((o) => o.setName("month").setRequired(true).setMinValue(1).setMaxValue(12))
        )
        .addSubcommand((s) =>
          s
            .setName("setup")
            .addChannelOption((o) => o.setName("channel").setDescription("Birthday announcement channel"))
        )
        .addSubcommand((s) => s.setName("list")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "birthday");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sub = interaction.options.getSubcommand();

        if (sub === "setup") {
          if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
            return interaction.reply({ content: "Administrator required.", ephemeral: true });
          }
          const sc = configManager.getServerConfig(interaction.guildId);
          sc.modules = sc.modules || {};
          sc.modules.birthday = sc.modules.birthday || { config: {} };
          const ch = interaction.options.getChannel("channel");
          if (ch) sc.modules.birthday.config.channel_id = ch.id;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({
            content: ch ? `Birthday channel → ${ch}` : "Configure channel in dashboard or run with channel option.",
            ephemeral: true,
          });
        }

        if (sub === "list") {
          const rows = getDb().prepare("SELECT user_id, day, month FROM birthdays WHERE guild_id=? LIMIT 20").all(interaction.guildId);
          const lines = rows.map((r) => `<@${r.user_id}> — ${r.day}/${r.month}`);
          return interaction.reply({ content: lines.length ? lines.join("\n") : "No birthdays set.", ephemeral: true });
        }

        const day = interaction.options.getInteger("day");
        const month = interaction.options.getInteger("month");
        getDb()
          .prepare(
            "INSERT INTO birthdays (guild_id, user_id, day, month) VALUES (?,?,?,?) ON CONFLICT(guild_id, user_id) DO UPDATE SET day=excluded.day, month=excluded.month"
          )
          .run(interaction.guildId, interaction.user.id, day, month);
        return interaction.reply({ content: `Birthday set: **${day}/${month}**`, ephemeral: true });
      },
    },
  ];
}

function onUnload() {
  job?.stop();
}

module.exports = { id: "birthday", onLoad, onUnload, getSlashCommands };
