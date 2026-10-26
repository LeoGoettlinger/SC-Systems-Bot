const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_TABLE = "invite_tracking";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        code TEXT NOT NULL,
        inviter_id TEXT NOT NULL,
        uses INTEGER NOT NULL DEFAULT 0,
        max_uses INTEGER,
        temporary INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, code)
      );
      CREATE INDEX IF NOT EXISTS idx_inv_guild ON ${DB_TABLE} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_inv_inviter ON ${DB_TABLE} (inviter_id);
    `);
  } catch (e) {
    logger.error("Failed to init invite tracking database", { err: e.message });
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("invites")
        .setDescription("Invite tracking and leaderboard")
        .addSubcommand(s =>
          s.setName("info")
            .setDescription("View your invite info")
            .addUserOption(o => o.setName("user").setDescription("User to check")))
        .addSubcommand(s =>
          s.setName("leaderboard")
            .setDescription("Invite leaderboard")
            .addIntegerOption(o => o.setName("limit").setDescription("Limit").setMinValue(1).setMaxValue(50).setRequired(false))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "invites");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();

        try {
          if (sub === "info") {
            const target = interaction.options.getUser("user") || interaction.user;
            const rows = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND inviter_id = ?`).all(interaction.guildId, target.id);
            const totalUses = rows.reduce((a, b) => a + b.uses, 0);
            const totalInvites = rows.length;

            const embed = new EmbedBuilder()
              .setTitle(`📨 Invite Info: ${target.tag}`)
              .setThumbnail(target.displayAvatarURL())
              .setColor("#5865F2")
              .addFields(
                { name: "Total Invites", value: totalInvites.toString(), inline: true },
                { name: "Total Uses", value: totalUses.toString(), inline: true },
              );

            return interaction.reply({ embeds: [embed], ephemeral: true });
          }

          if (sub === "leaderboard") {
            const limit = interaction.options.getInteger("limit") || 10;
            const rows = getDb().prepare(`
              SELECT inviter_id, SUM(uses) as total_uses, COUNT(*) as total_invites
              FROM ${DB_TABLE}
              WHERE guild_id = ?
              GROUP BY inviter_id
              ORDER BY total_uses DESC
              LIMIT ?
            `).all(interaction.guildId, limit);

            if (!rows.length) return interaction.reply({ content: "No invite data", ephemeral: true });

            const embed = new EmbedBuilder()
              .setTitle("📨 Invite Leaderboard")
              .setColor("#5865F2")
              .setDescription(rows.map((r, i) => `${i + 1}. <@${r.inviter_id}> - ${r.total_invites} invites (${r.total_uses} uses)`).join("\n"));

            return interaction.reply({ embeds: [embed], ephemeral: true });
          }
        } catch (e) {
          logger.error("Invites error", { err: e.message });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

async function trackInvite(guild, inviterId, code, uses = 1, maxUses = null, temporary = false) {
  const db = getDb();
  const existing = db.prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND code = ?`).get(guild.id, code);
  if (existing) {
    db.prepare(`UPDATE ${DB_TABLE} SET uses = uses + ? WHERE id = ?`).run(uses, existing.id);
  } else {
    db.prepare(`INSERT INTO ${DB_TABLE} (guild_id, code, inviter_id, uses, max_uses, temporary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(guild.id, code, inviterId, uses, maxUses, temporary ? 1 : 0, Date.now());
  }
}

function registerEvents(client) {
  initDatabase();

  client.on("inviteCreate", async (invite) => {
    if (!invite.guild) return;
    trackInvite(invite.guild, invite.inviter?.id || "unknown", invite.code, invite.uses, invite.maxUses, invite.temporary);
  });

  client.on("inviteDelete", async (invite) => {
    if (!invite.guild) return;
    getDb().prepare(`DELETE FROM ${DB_TABLE} WHERE guild_id = ? AND code = ?`).run(invite.guild.id, invite.code);
  });

  client.on("guildMemberAdd", async (member) => {
    try {
      const invitesBefore = await member.guild.invites.fetch();
      const inviter = invitesBefore.find(i => i.uses > 0)?.inviter;
      if (inviter) {
        trackInvite(member.guild, inviter.id, invitesBefore.find(i => i.inviter?.id === inviter.id)?.code, 1);
      }
    } catch {}
  });

  logger.info("Invite tracking module loaded");
}

module.exports = { id: "invites", getSlashCommands, registerEvents, initDatabase, trackInvite };