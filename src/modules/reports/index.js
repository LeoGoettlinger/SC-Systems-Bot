const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_TABLE = "reports";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        reporter_id TEXT NOT NULL,
        reported_id TEXT NOT NULL,
        category TEXT NOT NULL,
        reason TEXT,
        evidence TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        moderator_id TEXT,
        moderator_action TEXT,
        moderator_reason TEXT,
        created_at INTEGER NOT NULL,
        resolved_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_rep_guild ON ${DB_TABLE} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_rep_status ON ${DB_TABLE} (status);
    `);
  } catch (e) {
    logger.error("Failed to init reports database", { err: e.message });
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("report")
        .setDescription("Report a member or server issue")
        .addSubcommand(s =>
          s.setName("member")
            .setDescription("Report a member")
            .addUserOption(o => o.setName("user").setRequired(true).setDescription("User to report"))
            .addStringOption(o => o.setName("category").setRequired(true).setDescription("Report category").addChoices(
              { name: "Harassment", value: "harassment" },
              { name: "Hate Speech", value: "hate_speech" },
              { name: "NSFW Content", value: "nsfw" },
              { name: "Spam/Scam", value: "spam" },
              { name: "Illegal Activity", value: "illegal" },
              { name: "Rule Violation", value: "rule_violation" },
              { name: "Other", value: "other" }
            ))
            .addStringOption(o => o.setName("reason").setDescription("Reason for report").setRequired(true))
            .addAttachmentOption(o => o.setName("evidence").setDescription("Evidence (image/link)"))
            .addChannelOption(o => o.setName("channel").setDescription("Channel where incident happened")))
        .addSubcommand(s =>
          s.setName("channel")
            .setDescription("Report a channel")
            .addChannelOption(o => o.setName("channel").setRequired(true))
            .addStringOption(o => o.setName("category").setRequired(true).addChoices(
              { name: "NSFW Content", value: "nsfw" },
              { name: "Spam/Scam", value: "spam" },
              { name: "Illegal Activity", value: "illegal" },
              { name: "Rule Violation", value: "rule_violation" },
              { name: "Other", value: "other" }
            ))
            .addStringOption(o => o.setName("reason").setRequired(true)))
        .addSubcommand(s =>
          s.setName("message")
            .setDescription("Report a specific message")
            .addChannelOption(o => o.setName("channel").setRequired(true))
            .addStringOption(o => o.setName("message_id").setRequired(true))
            .addStringOption(o => o.setName("category").setRequired(true).addChoices(
              { name: "Harassment", value: "harassment" },
              { name: "Hate Speech", value: "hate_speech" },
              { name: "NSFW Content", value: "nsfw" },
              { name: "Spam/Scam", value: "spam" },
              { name: "Illegal Activity", value: "illegal" },
              { name: "Rule Violation", value: "rule_violation" },
              { name: "Other", value: "other" }
            ))
            .addStringOption(o => o.setName("reason").setRequired(true))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "reports");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "member") {
            const user = interaction.options.getUser("user");
            const category = interaction.options.getString("category");
            const reason = interaction.options.getString("reason");
            const evidence = interaction.options.getAttachment("evidence");
            const channel = interaction.options.getChannel("channel") || interaction.channel;

            if (user.id === interaction.user.id) {
              return interaction.reply({ content: "❌ Cannot report yourself", ephemeral: true });
            }

            const reportId = await createReport(guildId, interaction.channel.id, interaction.user.id, user.id, category, reason, evidence?.url, channel.id, "member");

            const embed = new EmbedBuilder()
              .setTitle("📝 Report Submitted")
              .setColor("#FEE75C")
              .addFields(
                { name: "Report ID", value: `#${reportId}`, inline: true },
                { name: "Reported User", value: `<@${user.id}>`, inline: true },
                { name: "Category", value: category, inline: true },
                { name: "Reason", value: reason.substring(0, 1000), inline: false },
                { name: "Channel", value: `<#${channel.id}>`, inline: true },
              )
              .setTimestamp();

            if (evidence) embed.addFields({ name: "Evidence", value: `[View](${evidence.url})`, inline: false });

            return interaction.reply({ content: `✅ Report submitted (ID: #${reportId})`, embeds: [embed], ephemeral: true });
          }

          if (sub === "channel") {
            const channel = interaction.options.getChannel("channel");
            const category = interaction.options.getString("category");
            const reason = interaction.options.getString("reason");

            const reportId = await createReport(guildId, interaction.channel.id, interaction.user.id, channel.id, category, reason, null, channel.id, "channel");

            return interaction.reply({ content: `✅ Channel report submitted (ID: #${reportId})`, ephemeral: true });
          }

          if (sub === "message") {
            const channel = interaction.options.getChannel("channel");
            const messageId = interaction.options.getString("message_id");
            const category = interaction.options.getString("category");
            const reason = interaction.options.getString("reason");

            const reportId = await createReport(guildId, interaction.channel.id, interaction.user.id, messageId, category, reason, null, channel.id, "message");

            return interaction.reply({ content: `✅ Message report submitted (ID: #${reportId})`, ephemeral: true });
          }
        } catch (e) {
          logger.error("Report command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
    {
      data: new SlashCommandBuilder()
        .setName("reports")
        .setDescription("Manage reports (mod only)")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addSubcommand(s =>
          s.setName("list")
            .setDescription("List pending reports")
            .addStringOption(o => o.setName("status").setDescription("Filter by status").addChoices(
              { name: "Pending", value: "pending" },
              { name: "Reviewing", value: "reviewing" },
              { name: "Resolved", value: "resolved" },
              { name: "Rejected", value: "rejected" },
              { name: "All", value: "all" }
            )))
        .addSubcommand(s =>
          s.setName("view")
            .setDescription("View report details")
            .addIntegerOption(o => o.setName("id").setDescription("Report ID").setRequired(true)))
        .addSubcommand(s =>
          s.setName("resolve")
            .setDescription("Resolve a report")
            .addIntegerOption(o => o.setName("id").setDescription("Report ID").setRequired(true))
            .addStringOption(o => o.setName("action").setDescription("Action taken").addChoices(
              { name: "Warning", value: "warning" },
              { name: "Mute", value: "mute" },
              { name: "Timeout", value: "timeout" },
              { name: "Kick", value: "kick" },
              { name: "Ban", value: "ban" },
              { name: "No Action", value: "no_action" }
            ))
            .addStringOption(o => o.setName("reason").setDescription("Moderator reason")))
        .addSubcommand(s =>
          s.setName("reject")
            .setDescription("Reject a report")
            .addIntegerOption(o => o.setName("id").setDescription("Report ID").setRequired(true))
            .addStringOption(o => o.setName("reason").setDescription("Reason for rejection"))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "reports");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "list") {
            const status = interaction.options.getString("status") || "pending";
            const where = status === "all" ? "" : "WHERE status = ?";
            const params = status === "all" ? [guildId] : [guildId, status];
            const reports = getDb().prepare(`SELECT * FROM ${DB_TABLE} ${where} AND guild_id = ? ORDER BY created_at DESC LIMIT 20`).all(...params);

            if (!reports.length) return interaction.reply({ content: `No ${status} reports`, ephemeral: true });

            const lines = reports.map(r => {
              const target = r.reported_id;
              const catEmoji = {
                harassment: "🚫", hate_speech: "😡", nsfw: "🔞", spam: "📧", illegal: "🚔", rule_violation: "📋", other: "❓"
              }[r.category] || "❓";
              return `#${r.id} ${catEmoji} <@${r.reporter_id}> → <@${target || r.channel_id || "unknown"}> (${r.category}) - ${r.status}`;
            });
            return interaction.reply({ content: lines.join("\n"), ephemeral: true });
          }

          if (sub === "view") {
            const id = interaction.options.getInteger("id");
            const report = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!report) return interaction.reply({ content: "❌ Report not found", ephemeral: true });

            const embed = new EmbedBuilder()
              .setTitle(`Report #${report.id}`)
              .setColor(report.status === "pending" ? "#FEE75C" : report.status === "reviewing" ? "#5865F2" : report.status === "resolved" ? "#57F287" : "#ED4245")
              .addFields(
                { name: "Status", value: report.status, inline: true },
                { name: "Category", value: report.category, inline: true },
                { name: "Reporter", value: `<@${report.reporter_id}>`, inline: true },
                { name: "Reported", value: report.reported_id ? `<@${report.reported_id}>` : "Channel/Message", inline: true },
                { name: "Reason", value: report.reason || "No reason provided", inline: false },
                { name: "Created", value: `<t:${Math.floor(report.created_at / 1000)}:R>`, inline: true },
              );

            if (report.evidence) embed.addFields({ name: "Evidence", value: `[View](${report.evidence})`, inline: false });
            if (report.moderator_id) embed.addFields({ name: "Moderator", value: `<@${report.moderator_id}>`, inline: true });
            if (report.moderator_action) embed.addFields({ name: "Action", value: report.moderator_action, inline: true });
            if (report.moderator_reason) embed.addFields({ name: "Mod Reason", value: report.moderator_reason, inline: false });

            return interaction.reply({ embeds: [embed], ephemeral: true });
          }

          if (sub === "resolve") {
            const id = interaction.options.getInteger("id");
            const action = interaction.options.getString("action");
            const reason = interaction.options.getString("reason");

            const report = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!report) return interaction.reply({ content: "❌ Report not found", ephemeral: true });
            if (report.status !== "pending") return interaction.reply({ content: "❌ Already resolved", ephemeral: true });

            getDb().prepare(`
              UPDATE ${DB_TABLE} SET status = 'resolved', moderator_id = ?, moderator_action = ?, moderator_reason = ?, resolved_at = ?
              WHERE id = ?
            `).run(interaction.user.id, action, reason || "No reason", Date.now(), id);

            const targetUser = report.reported_id ? await interaction.client.users.fetch(report.reported_id).catch(() => null) : null;
            if (targetUser && action !== "no_action") {
              try {
                await targetUser.send(`⚠️ A report against you in **${interaction.guild.name}** has been resolved.\n**Action:** ${action}\n**Reason:** ${reason || "No reason provided"}`).catch(() => {});
              } catch {}
            }

            return interaction.reply({ content: `✅ Report #${id} resolved`, ephemeral: true });
          }

          if (sub === "reject") {
            const id = interaction.options.getInteger("id");
            const reason = interaction.options.getString("reason") || "Insufficient evidence";

            const report = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!report) return interaction.reply({ content: "❌ Report not found", ephemeral: true });

            getDb().prepare(`UPDATE ${DB_TABLE} SET status = 'rejected', moderator_id = ?, moderator_reason = ?, resolved_at = ? WHERE id = ?`).run(interaction.user.id, reason, Date.now(), id);

            return interaction.reply({ content: `✅ Report #${id} rejected`, ephemeral: true });
          }
        } catch (e) {
          logger.error("Reports management error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

async function createReport(guildId, channelId, reporterId, reportedId, category, reason, evidence, incidentChannelId, type) {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO ${DB_TABLE} (guild_id, channel_id, reporter_id, reported_id, category, reason, evidence, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(guildId, channelId, reporterId, reportedId, category, reason, evidence, Date.now());

  logReportAction(guildId, type, reporterId, reportedId, category, reason);

  return result.lastInsertRowid;
}

function logReportAction(guildId, type, reporterId, reportedId, category, reason) {
  getDb().prepare(`
    INSERT INTO protection_raid_log (guild_id, type, user_id, details, action_taken, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(guildId, "report_created", reporterId, `Category: ${category} | Reason: ${reason}`, `Type: ${type} | Reported: ${reportedId}`, Date.now());
}

function registerEvents(client) {
  initDatabase();
  logger.info("Reports module loaded");
}

module.exports = { id: "reports", getSlashCommands, registerEvents, initDatabase };