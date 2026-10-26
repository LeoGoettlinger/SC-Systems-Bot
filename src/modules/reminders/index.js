const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");
const ms = require("ms");

const DB_TABLE = "reminders";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT,
        channel_id TEXT,
        user_id TEXT NOT NULL,
        message TEXT NOT NULL,
        remind_at INTEGER NOT NULL,
        recurring TEXT,
        last_sent INTEGER,
        sent INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        completed_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_rem_guild ON ${DB_TABLE} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_rem_user ON ${DB_TABLE} (user_id);
      CREATE INDEX IF NOT EXISTS idx_rem_remind_at ON ${DB_TABLE} (remind_at);
    `);
  } catch (e) {
    logger.error("Failed to init reminders database", { err: e.message });
  }
}

function parseDuration(str) {
  return ms(str);
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("remind")
        .setDescription("Set personal or channel reminders")
        .addSubcommand(s =>
          s.setName("set")
            .setDescription("Set a new reminder")
            .addStringOption(o => o.setName("time").setRequired(true).setDescription("Time (e.g. 10m, 1h, 1d, 2w)"))
            .addStringOption(o => o.setName("message").setRequired(true).setDescription("Reminder message"))
            .addChannelOption(o => o.setName("channel").setDescription("Channel (defaults to current)"))
            .addBooleanOption(o => o.setName("recurring").setDescription("Make recurring (every interval)"))
            .addStringOption(o => o.setName("mention").setDescription("Mention @everyone/@here")))
        .addSubcommand(s =>
          s.setName("list")
            .setDescription("List your active reminders"))
        .addSubcommand(s =>
          s.setName("cancel")
            .setDescription("Cancel a reminder")
            .addIntegerOption(o => o.setName("id").setRequired(true).setDescription("Reminder ID")))
        .addSubcommand(s =>
          s.setName("done")
            .setDescription("Mark reminder as completed")
            .addIntegerOption(o => o.setName("id").setRequired(true).setDescription("Reminder ID"))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "reminders");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;
        const userId = interaction.user.id;

        try {
          if (sub === "set") {
            const timeStr = interaction.options.getString("time");
            const message = interaction.options.getString("message");
            const channel = interaction.options.getChannel("channel") || interaction.channel;
            const recurring = interaction.options.getBoolean("recurring") || false;
            const mention = interaction.options.getString("mention");

            const ms = parseDuration(timeStr);
            if (!ms || ms < 10000) return interaction.reply({ content: "❌ Invalid time (min 10 seconds)", ephemeral: true });

            const remindAt = Date.now() + ms;

            getDb().prepare(`
              INSERT INTO ${DB_TABLE} (guild_id, channel_id, user_id, message, remind_at, recurring, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(guildId ? guildId : null, channel.id, userId, message, remindAt, recurring ? timeStr : null, Date.now());

            const lastId = getDb().prepare(`SELECT last_insert_rowid() as id`).get().id;

            return interaction.reply({ content: `✅ Reminder #${lastId} set for <t:${Math.floor(remindAt / 1000)}:R>`, ephemeral: true });
          }

          if (sub === "list") {
            const reminders = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE user_id = ? AND sent = 0 ORDER BY remind_at ASC LIMIT 20`).all(userId);
            if (!reminders.length) return interaction.reply({ content: "No active reminders", ephemeral: true });

            const lines = reminders.map(r => `#${r.id} <t:${Math.floor(r.remind_at / 1000)}:R> - ${r.message.substring(0, 100)}`);
            return interaction.reply({ content: lines.join("\n"), ephemeral: true });
          }

          if (sub === "cancel") {
            const id = interaction.options.getInteger("id");
            getDb().prepare(`DELETE FROM ${DB_TABLE} WHERE id = ? AND user_id = ?`).run(id, userId);
            return interaction.reply({ content: `✅ Reminder #${id} cancelled`, ephemeral: true });
          }

          if (sub === "done") {
            const id = interaction.options.getInteger("id");
            getDb().prepare(`UPDATE ${DB_TABLE} SET sent = 1, completed_at = ? WHERE id = ? AND user_id = ?`).run(Date.now(), id, userId);
            return interaction.reply({ content: `✅ Reminder #${id} marked as done`, ephemeral: true });
          }
        } catch (e) {
          logger.error("Reminder error", { err: e.message });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

function registerEvents(client) {
  initDatabase();

  setInterval(async () => {
    const now = Date.now();
    const due = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE remind_at <= ? AND sent = 0`).all(now);

    for (const rem of due) {
      try {
        const channel = client.channels.cache.get(rem.channel_id);
        const user = await client.users.fetch(rem.user_id).catch(() => null);

        if (channel && channel.isTextBased()) {
          const mention = rem.guild_id ? `<@&${rem.guild_id}>` : "";
          await channel.send({
            content: `${mention}<@${rem.user_id}> ⏰ Reminder: ${rem.message}`,
            allowedMentions: { users: [rem.user_id] }
          }).catch(() => {});
        }

        if (rem.recurring) {
          const nextMs = parseDuration(rem.recurring);
          if (nextMs) {
            getDb().prepare(`UPDATE ${DB_TABLE} SET remind_at = ?, last_sent = ? WHERE id = ?`).run(now + nextMs, Date.now(), rem.id);
          } else {
            getDb().prepare(`UPDATE ${DB_TABLE} SET sent = 1 WHERE id = ?`).run(rem.id);
          }
        } else {
          getDb().prepare(`UPDATE ${DB_TABLE} SET sent = 1 WHERE id = ?`).run(rem.id);
        }
      } catch (e) {
        logger.error("Reminder delivery error", { err: e.message, id: rem.id });
      }
    }
  }, 15000);

  logger.info("Reminders module loaded");
}

module.exports = { id: "reminders", getSlashCommands, registerEvents, initDatabase };