const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_TABLE = "suggestions";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        message_id TEXT,
        author_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        upvotes INTEGER NOT NULL DEFAULT 0,
        downvotes INTEGER NOT NULL DEFAULT 0,
        voters TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        resolved_at INTEGER,
        moderator_id TEXT,
        moderator_response TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_sugg_guild ON ${DB_TABLE} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_sugg_status ON ${DB_TABLE} (status);
    `);
  } catch (e) {
    logger.error("Failed to init suggestions database", { err: e.message });
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("suggest")
        .setDescription("Submit a server suggestion")
        .addStringOption(o => o.setName("title").setRequired(true).setDescription("Suggestion title"))
        .addStringOption(o => o.setName("description").setRequired(true).setDescription("Suggestion details"))
        .addChannelOption(o => o.setName("channel").setDescription("Channel to post in (default: current)")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "suggestions");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const title = interaction.options.getString("title");
        const description = interaction.options.getString("description");
        const channel = interaction.options.getChannel("channel") || interaction.channel;

        const embed = new EmbedBuilder()
          .setTitle(`💡 Suggestion: ${title}`)
          .setDescription(description)
          .setColor("#5865F2")
          .setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() })
          .setFooter({ text: "Vote with the buttons below" })
          .setTimestamp();

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`sugg_upvote_${Date.now()}`).setLabel("Upvote").setStyle(ButtonStyle.Success).setEmoji("👍"),
          new ButtonBuilder().setCustomId(`sugg_downvote_${Date.now()}`).setLabel("Downvote").setStyle(ButtonStyle.Danger).setEmoji("👎"),
          new ButtonBuilder().setCustomId(`sugg_status_${Date.now()}`).setLabel("Status").setStyle(ButtonStyle.Secondary).setEmoji("📊")
        );

        const msg = await channel.send({ embeds: [embed], components: [row] });

        const data = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? ORDER BY id DESC LIMIT 1`).all(interaction.guildId);
        const nextId = data.length > 0 ? data[0].id + 1 : 1;

        getDb().prepare(`
          INSERT INTO ${DB_TABLE} (guild_id, channel_id, message_id, author_id, title, description, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(interaction.guildId, channel.id, msg.id, interaction.user.id, title, description, Date.now());

        return interaction.reply({ content: `✅ Suggestion submitted in ${channel}! (ID: #${nextId})`, ephemeral: true });
      },
    },
    {
      data: new SlashCommandBuilder()
        .setName("suggestions")
        .setDescription("Manage suggestions (mod only)")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addSubcommand(s =>
          s.setName("list")
            .setDescription("List suggestions")
            .addStringOption(o => o.setName("status").setDescription("Filter by status").addChoices(
              { name: "Pending", value: "pending" },
              { name: "Reviewing", value: "reviewing" },
              { name: "Approved", value: "approved" },
              { name: "Rejected", value: "rejected" },
              { name: "Implemented", value: "implemented" },
              { name: "All", value: "all" }
            )))
        .addSubcommand(s =>
          s.setName("status")
            .setDescription("Change suggestion status")
            .addIntegerOption(o => o.setName("id").setDescription("Suggestion ID").setRequired(true))
            .addStringOption(o => o.setName("status").setRequired(true).addChoices(
              { name: "Pending", value: "pending" },
              { name: "Reviewing", value: "reviewing" },
              { name: "Approved", value: "approved" },
              { name: "Rejected", value: "rejected" },
              { name: "Implemented", value: "implemented" }
            ))
            .addStringOption(o => o.setName("response").setDescription("Moderator response")))
        .addSubcommand(s =>
          s.setName("view")
            .setDescription("View suggestion details")
            .addIntegerOption(o => o.setName("id").setDescription("Suggestion ID").setRequired(true))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "suggestions");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "list") {
            const status = interaction.options.getString("status") || "pending";
            const where = status === "all" ? "" : "WHERE status = ?";
            const params = status === "all" ? [guildId] : [guildId, status];
            const rows = getDb().prepare(`SELECT * FROM ${DB_TABLE} ${where} AND guild_id = ? ORDER BY upvotes DESC LIMIT 20`).all(...params);

            if (!rows.length) return interaction.reply({ content: `No ${status} suggestions`, ephemeral: true });

            const lines = rows.map(r => {
              const statusEmoji = { pending: "⏳", reviewing: "🔍", approved: "✅", rejected: "❌", implemented: "🚀" }[r.status] || "❓";
              return `#${r.id} ${statusEmoji} ${r.title} (↑${r.upvotes} ↓${r.downvotes})`;
            });
            return interaction.reply({ content: lines.join("\n"), ephemeral: true });
          }

          if (sub === "status") {
            const id = interaction.options.getInteger("id");
            const status = interaction.options.getString("status");
            const response = interaction.options.getString("response");

            const row = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!row) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            getDb().prepare(`UPDATE ${DB_TABLE} SET status = ?, moderator_response = ?, moderator_id = ?, resolved_at = ? WHERE id = ?`).run(status, response, interaction.user.id, Date.now(), id);

            const channel = interaction.guild.channels.cache.get(row.channel_id);
            if (channel) {
              try {
                const msg = await channel.messages.fetch(row.message_id).catch(() => null);
                if (msg && msg.embeds.length) {
                  const embed = EmbedBuilder.from(msg.embeds[0]);
                  const statusEmoji = { pending: "⏳", reviewing: "🔍", approved: "✅", rejected: "❌", implemented: "🚀" }[status] || "❓";
                  embed.setTitle(`${embed.data.title} ${statusEmoji} ${status}`);
                  if (response) embed.addFields({ name: "Moderator Response", value: response, inline: false });
                  await msg.edit({ embeds: [embed] }).catch(() => {});
                }
              } catch {}
            }

            return interaction.reply({ content: `✅ Suggestion #${id} status set to ${status}`, ephemeral: true });
          }

          if (sub === "view") {
            const id = interaction.options.getInteger("id");
            const row = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!row) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            const embed = new EmbedBuilder()
              .setTitle(row.title)
              .setDescription(row.description)
              .setColor("#5865F2")
              .addFields(
                { name: "Status", value: row.status, inline: true },
                { name: "Author", value: `<@${row.author_id}>`, inline: true },
                { name: "Upvotes", value: row.upvotes.toString(), inline: true },
                { name: "Downvotes", value: row.downvotes.toString(), inline: true },
                { name: "Net Score", value: (row.upvotes - row.downvotes).toString(), inline: true },
                { name: "Created", value: `<t:${Math.floor(row.created_at / 1000)}:R>`, inline: true },
              );
            if (row.moderator_response) embed.addFields({ name: "Moderator Response", value: row.moderator_response, inline: false });
            return interaction.reply({ embeds: [embed], ephemeral: true });
          }
        } catch (e) {
          logger.error("Suggestions error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

function registerEvents(client) {
  initDatabase();

  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isButton()) return;
    const customId = interaction.customId;
    if (!customId.startsWith("sugg_")) return;

    const [, action, msgId] = customId.split("_");
    const suggestion = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE message_id = ?`).get(msgId);
    if (!suggestion) return interaction.reply({ content: "❌ Suggestion not found", ephemeral: true });

    const voters = JSON.parse(suggestion.voters || "[]");
    const userId = interaction.user.id;

    if (voters.includes(userId)) {
      return interaction.reply({ content: "❌ You already voted on this suggestion", ephemeral: true });
    }

    voters.push(userId);

    if (action === "upvote") {
      getDb().prepare(`UPDATE ${DB_TABLE} SET upvotes = upvotes + 1, voters = ? WHERE id = ?`).run(JSON.stringify(voters), suggestion.id);
    } else if (action === "downvote") {
      getDb().prepare(`UPDATE ${DB_TABLE} SET downvotes = downvotes + 1, voters = ? WHERE id = ?`).run(JSON.stringify(voters), suggestion.id);
    } else if (action === "status") {
      return interaction.reply({ content: `Status: **${suggestion.status}**\n${suggestion.moderator_response || "No response yet"}`, ephemeral: true });
    }

    return interaction.reply({ content: `✅ ${action === "upvote" ? "Upvoted" : "Downvoted"}!`, ephemeral: true });
  });

  logger.info("Suggestions module loaded");
}

module.exports = { id: "suggestions", getSlashCommands, registerEvents, initDatabase };