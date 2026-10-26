const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_TABLE = "reputation";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(guild_id, user_id, target_id)
      );
      CREATE TABLE IF NOT EXISTS rep_stats (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        rep_count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (guild_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_rep_guild ON ${DB_TABLE} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_rep_stats ON rep_stats (guild_id);
    `);
  } catch (e) {
    logger.error("Failed to init reputation database", { err: e.message });
  }
}

const DAILY_LIMIT = 5;
const COOLDOWN_MS = 86400000;

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("rep")
        .setDescription("Give reputation to a member")
        .addUserOption(o => o.setName("user").setRequired(true).setDescription("User to give rep to"))
        .addStringOption(o => o.setName("reason").setDescription("Reason for rep")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "reputation");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const target = interaction.options.getUser("user");
        const reason = interaction.options.getString("reason");
        const guildId = interaction.guildId;
        const userId = interaction.user.id;

        if (target.id === userId) return interaction.reply({ content: "❌ Cannot give rep to yourself", ephemeral: true });
        if (target.bot) return interaction.reply({ content: "❌ Cannot give rep to bots", ephemeral: true });

        try {
          const db = getDb();
          const today = new Date().toISOString().split("T")[0];

          const givenToday = db.prepare(`
            SELECT COUNT(*) as cnt FROM ${DB_TABLE}
            WHERE guild_id = ? AND user_id = ? AND date(created_at / 1000, 'unixepoch') = ?
          `).get(guildId, userId, today);

          if (givenToday.cnt >= DAILY_LIMIT) {
            return interaction.reply({ content: `❌ Daily rep limit reached (${DAILY_LIMIT}/day)`, ephemeral: true });
          }

          const existing = db.prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND user_id = ? AND target_id = ?`).get(guildId, userId, target.id);
          if (existing) {
            const lastRep = new Date(existing.created_at).getTime();
            if (Date.now() - lastRep < COOLDOWN_MS) {
              const remaining = Math.ceil((COOLDOWN_MS - (Date.now() - lastRep)) / 3600000);
              return interaction.reply({ content: `❌ Rep cooldown: ${remaining}h remaining`, ephemeral: true });
            }
          }

          db.prepare(`INSERT OR REPLACE INTO ${DB_TABLE} (guild_id, user_id, target_id, created_at) VALUES (?, ?, ?, ?)`).run(guildId, userId, target.id, Date.now());

          db.prepare(`
            INSERT INTO rep_stats (guild_id, user_id, rep_count) VALUES (?, ?, 1)
            ON CONFLICT(guild_id, user_id) DO UPDATE SET rep_count = rep_count + 1
          `).run(guildId, target.id);

          const embed = new EmbedBuilder()
            .setTitle("⭐ Reputation Given")
            .setDescription(`${interaction.user} gave rep to <@${target.id}>${reason ? ` for: ${reason}` : ""}`)
            .setColor("#FEE75C")
            .setTimestamp();

          return interaction.reply({ embeds: [embed] });
        } catch (e) {
          logger.error("Rep error", { err: e.message });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
    {
      data: new SlashCommandBuilder()
        .setName("repleaderboard")
        .setDescription("View reputation leaderboard")
        .addIntegerOption(o => o.setName("limit").setDescription("Limit").setMinValue(1).setMaxValue(50).setRequired(false)),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "reputation");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const limit = interaction.options.getInteger("limit") || 10;
        const rows = getDb().prepare(`
          SELECT user_id, rep_count FROM rep_stats WHERE guild_id = ? ORDER BY rep_count DESC LIMIT ?
        `).all(interaction.guildId, limit);

        if (!rows.length) return interaction.reply({ content: "No reputation data", ephemeral: true });

        const embed = new EmbedBuilder()
          .setTitle("⭐ Reputation Leaderboard")
          .setColor("#FEE75C")
          .setDescription(rows.map((r, i) => `${i + 1}. <@${r.user_id}> - ${r.rep_count} rep`).join("\n"));

        return interaction.reply({ embeds: [embed], ephemeral: true });
      },
    },
  ];
}

function registerEvents(client) {
  initDatabase();
  logger.info("Reputation module loaded");
}

module.exports = { id: "reputation", getSlashCommands, registerEvents, initDatabase };