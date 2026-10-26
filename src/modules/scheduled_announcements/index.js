const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");
const ms = require("ms");

const DB_TABLE = "scheduled_announcements";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        author_id TEXT NOT NULL,
        title TEXT,
        description TEXT NOT NULL,
        color TEXT,
        image_url TEXT,
        thumbnail_url TEXT,
        type TEXT NOT NULL DEFAULT 'once',
        cron TEXT,
        next_run INTEGER NOT NULL,
        last_run INTEGER,
        runs INTEGER NOT NULL DEFAULT 0,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sa_guild ON ${DB_TABLE} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_sa_next_run ON ${DB_TABLE} (next_run);
    `);
  } catch (e) {
    logger.error("Failed to init scheduled announcements database", { err: e.message });
  }
}

function parseDuration(str) {
  return ms(str);
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("announce")
        .setDescription("Schedule server announcements")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(s =>
          s.setName("create")
            .setDescription("Create a scheduled announcement")
            .addChannelOption(o => o.setName("channel").setRequired(true).addChannelTypes(ChannelType.GuildText))
            .addStringOption(o => o.setName("description").setRequired(true).setDescription("Announcement content"))
            .addStringOption(o => o.setName("title").setDescription("Announcement title"))
            .addStringOption(o => o.setName("time").setDescription("When (e.g. 1h, 2026-12-25T20:00:00)"))
            .addStringOption(o => o.setName("type").setDescription("Type").addChoices(
              { name: "One-time", value: "once" },
              { name: "Recurring", value: "recurring" }
            ))
            .addStringOption(o => o.setName("cron").setDescription("Cron expression for recurring (e.g. '0 9 * * 1')"))
            .addStringOption(o => o.setName("color").setDescription("Embed color (hex)"))
            .addStringOption(o => o.setName("image").setDescription("Image URL"))
            .addStringOption(o => o.setName("thumbnail").setDescription("Thumbnail URL")))
        .addSubcommand(s =>
          s.setName("list")
            .setDescription("List scheduled announcements"))
        .addSubcommand(s =>
          s.setName("toggle")
            .setDescription("Enable/disable announcement")
            .addIntegerOption(o => o.setName("id").setRequired(true).setDescription("Announcement ID"))
            .addBooleanOption(o => o.setName("enabled").setRequired(true).setDescription("Enable/disable")))
        .addSubcommand(s =>
          s.setName("delete")
            .setDescription("Delete announcement")
            .addIntegerOption(o => o.setName("id").setRequired(true).setDescription("Announcement ID"))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "announcements");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: "❌ Need Manage Server permission", ephemeral: true });
        }

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "create") {
            const channel = interaction.options.getChannel("channel");
            const description = interaction.options.getString("description");
            const title = interaction.options.getString("title");
            const timeStr = interaction.options.getString("time");
            const type = interaction.options.getString("type") || "once";
            const cron = interaction.options.getString("cron");
            const color = interaction.options.getString("color") || "#5865F2";
            const image = interaction.options.getString("image");
            const thumbnail = interaction.options.getString("thumbnail");

            let nextRun;
            if (timeStr) {
              const parsed = parseDuration(timeStr);
              if (parsed) {
                nextRun = Date.now() + parsed;
              } else {
                nextRun = new Date(timeStr).getTime();
                if (isNaN(nextRun)) return interaction.reply({ content: "❌ Invalid time format", ephemeral: true });
              }
            } else if (type === "recurring" && cron) {
              nextRun = parseCron(cron);
            } else {
              return interaction.reply({ content: "❌ Need time or cron expression", ephemeral: true });
            }

            getDb().prepare(`
              INSERT INTO ${DB_TABLE} (guild_id, channel_id, author_id, title, description, color, image_url, thumbnail_url, type, cron, next_run, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(guildId, channel.id, interaction.user.id, title, description, color, image, thumbnail, type, cron || null, nextRun, Date.now());

            return interaction.reply({ content: `✅ Announcement scheduled for <t:${Math.floor(nextRun / 1000)}:R>`, ephemeral: true });
          }

          if (sub === "list") {
            const rows = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? ORDER BY next_run ASC LIMIT 20`).all(guildId);
            if (!rows.length) return interaction.reply({ content: "No scheduled announcements", ephemeral: true });

            const lines = rows.map(r => `#${r.id} ${r.type === "recurring" ? "🔄" : "📅"} ${r.title || "Untitled"} - <t:${Math.floor(r.next_run / 1000)}:R> ${r.enabled ? "🟢" : "🔴"}`);
            return interaction.reply({ content: lines.join("\n"), ephemeral: true });
          }

          if (sub === "toggle") {
            const id = interaction.options.getInteger("id");
            const enabled = interaction.options.getBoolean("enabled");
            getDb().prepare(`UPDATE ${DB_TABLE} SET enabled = ? WHERE id = ? AND guild_id = ?`).run(enabled ? 1 : 0, id, guildId);
            return interaction.reply({ content: `✅ Announcement #${id} ${enabled ? "enabled" : "disabled"}`, ephemeral: true });
          }

          if (sub === "delete") {
            const id = interaction.options.getInteger("id");
            getDb().prepare(`DELETE FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).run(id, guildId);
            return interaction.reply({ content: `✅ Announcement #${id} deleted`, ephemeral: true });
          }
        } catch (e) {
          logger.error("Announcement error", { err: e.message });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

function parseCron(cron) {
  const parts = cron.split(/\s+/);
  if (parts.length !== 5) return Date.now() + 86400000;

  const [min, hour, day, month, weekday] = parts;
  const now = new Date();
  const next = new Date(now);
  next.setMinutes(0, 0, 0);
  next.setDate(next.getDate() + 1);

  const h = parseInt(hour) || 0;
  const m = parseInt(min) || 0;
  next.setHours(h, m);

  if (next <= now) next.setDate(next.getDate() + 1);

  return next.getTime();
}

function registerEvents(client) {
  initDatabase();

  setInterval(async () => {
    const now = Date.now();
    const due = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE next_run <= ? AND enabled = 1`).all(now);

    for (const ann of due) {
      try {
        const channel = client.channels.cache.get(ann.channel_id);
        if (!channel?.isTextBased()) continue;

        const embed = new EmbedBuilder()
          .setTitle(ann.title || "📢 Announcement")
          .setDescription(ann.description)
          .setColor(ann.color || "#5865F2")
          .setTimestamp();

        if (ann.image_url) embed.setImage(ann.image_url);
        if (ann.thumbnail_url) embed.setThumbnail(ann.thumbnail_url);

        await channel.send({ embeds: [embed] }).catch(() => {});

        if (ann.type === "recurring" && ann.cron) {
          const nextRun = parseCron(ann.cron);
          getDb().prepare(`UPDATE ${DB_TABLE} SET next_run = ?, last_run = ?, runs = runs + 1 WHERE id = ?`).run(nextRun, now, ann.id);
        } else {
          getDb().prepare(`UPDATE ${DB_TABLE} SET enabled = 0, last_run = ?, runs = runs + 1 WHERE id = ?`).run(now, ann.id);
        }
      } catch (e) {
        logger.error("Announcement delivery error", { err: e.message, id: ann.id });
      }
    }
  }, 30000);

  logger.info("Scheduled announcements module loaded");
}

module.exports = { id: "scheduled_announcements", getSlashCommands, registerEvents, initDatabase };