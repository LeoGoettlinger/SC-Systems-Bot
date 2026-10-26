const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelType } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core.moduleUtils");

const DB_TABLE = "polls";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        author_id TEXT NOT NULL,
        question TEXT NOT NULL,
        options TEXT NOT NULL,
        votes TEXT NOT NULL DEFAULT '{}',
        type TEXT NOT NULL DEFAULT 'multiple',
        anonymous INTEGER NOT NULL DEFAULT 0,
        ends_at INTEGER,
        created_at INTEGER NOT NULL,
        closed INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_poll_guild ON ${DB_TABLE} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_poll_channel ON ${DB_TABLE} (channel_id);
    `);
  } catch (e) {
    logger.error("Failed to init polls database", { err: e.message });
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("poll")
        .setDescription("Create and manage polls")
        .addSubcommand(s =>
          s.setName("create")
            .setDescription("Create a new poll")
            .addStringOption(o => o.setName("question").setRequired(true).setDescription("Poll question"))
            .addStringOption(o => o.setName("options").setRequired(true).setDescription("Options separated by | (max 10)"))
            .addStringOption(o => o.setName("type").setDescription("Poll type").addChoices(
              { name: "Multiple Choice", value: "multiple" },
              { name: "Single Choice", value: "single" },
              { name: "Yes/No", value: "yesno" }
            ))
            .addBooleanOption(o => o.setName("anonymous").setDescription("Anonymous voting"))
            .addIntegerOption(o => o.setName("duration").setDescription("Duration in minutes (0 = no limit)").setMinValue(0).setMaxValue(10080))
            .addChannelOption(o => o.setName("channel").setDescription("Channel to post in")))
        .addSubcommand(s =>
          s.setName("close")
            .setDescription("Close a poll")
            .addStringOption(o => o.setName("message_id").setRequired(true).setDescription("Poll message ID")))
        .addSubcommand(s =>
          s.setName("view")
            .setDescription("View poll results")
            .addStringOption(o => o.setName("message_id").setRequired(true).setDescription("Poll message ID"))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "polls");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();

        try {
          if (sub === "create") {
            const question = interaction.options.getString("question");
            const optionsStr = interaction.options.getString("options");
            const type = interaction.options.getString("type") || "multiple";
            const anonymous = interaction.options.getBoolean("anonymous") || false;
            const duration = interaction.options.getInteger("duration") || 0;
            const channel = interaction.options.getChannel("channel") || interaction.channel;

            const options = optionsStr.split("|").map(o => o.trim()).filter(Boolean).slice(0, 10);
            if (options.length < 2) return interaction.reply({ content: "❌ Need at least 2 options", ephemeral: true });

            const embed = new EmbedBuilder()
              .setTitle(`📊 ${question}`)
              .setColor("#5865F2")
              .setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() })
              .setFooter({ text: `Poll ID: ${Date.now()}` })
              .setTimestamp();

            const components = [];
            options.forEach((opt, i) => {
              const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`poll_vote_${Date.now()}_${i}`).setLabel(opt).setStyle(ButtonStyle.Secondary)
              );
              components.push(row);
            });

            if (duration > 0) {
              const endsAt = Date.now() + duration * 60000;
              embed.addFields({ name: "Ends", value: `<t:${Math.floor(endsAt / 1000)}:R>`, inline: true });
            }

            const msg = await channel.send({ embeds: [embed], components });

            getDb().prepare(`
              INSERT INTO ${DB_TABLE} (guild_id, channel_id, message_id, author_id, question, options, votes, type, anonymous, ends_at, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(interaction.guildId, channel.id, msg.id, interaction.user.id, question, JSON.stringify(options), JSON.stringify({}), type, anonymous ? 1 : 0, duration > 0 ? endsAt : 0, Date.now());

            return interaction.reply({ content: `✅ Poll created in ${channel}!`, ephemeral: true });
          }

          if (sub === "close") {
            const messageId = interaction.options.getString("message_id");
            getDb().prepare(`UPDATE ${DB_TABLE} SET closed = 1 WHERE message_id = ? AND guild_id = ?`).run(messageId, interaction.guildId);
            return interaction.reply({ content: "✅ Poll closed", ephemeral: true });
          }

          if (sub === "view") {
            const messageId = interaction.options.getString("message_id");
            const poll = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE message_id = ? AND guild_id = ?`).get(messageId, interaction.guildId);
            if (!poll) return interaction.reply({ content: "❌ Poll not found", ephemeral: true });

            const options = JSON.parse(poll.options);
            const votes = JSON.parse(poll.votes || "{}");
            const totalVotes = Object.values(votes).reduce((a, b) => a + b, 0);

            const lines = options.map((opt, i) => {
              const count = votes[String(i)] || 0;
              const percent = totalVotes > 0 ? ((count / totalVotes) * 100).toFixed(1) : 0;
              const bar = "█".repeat(Math.floor(percent / 5)) + "░".repeat(20 - Math.floor(percent / 5));
              return `**${i + 1}.** ${opt}\n\`${bar}\` ${count} votes (${percent}%)`;
            });

            const embed = new EmbedBuilder()
              .setTitle(`📊 Poll Results: ${poll.question}`)
              .setDescription(lines.join("\n\n") || "No votes yet")
              .setColor("#5865F2")
              .addFields({ name: "Total Votes", value: totalVotes.toString(), inline: true })
              .setTimestamp();

            return interaction.reply({ embeds: [embed], ephemeral: true });
          }
        } catch (e) {
          logger.error("Poll error", { err: e.message });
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
    if (!customId.startsWith("poll_vote_")) return;

    const parts = customId.split("_");
    const optionIndex = parseInt(parts[parts.length - 1]);
    const messageId = interaction.message.id;

    const poll = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE message_id = ? AND guild_id = ?`).get(messageId, interaction.guildId);
    if (!poll || poll.closed) return interaction.reply({ content: "❌ Poll not found or closed", ephemeral: true });

    const votes = JSON.parse(poll.votes || "{}");
    const userId = interaction.user.id;

    if (poll.type === "single") {
      Object.keys(votes).forEach(key => {
        const idx = parseInt(key);
        if (votes[key].includes(userId)) {
          votes[key] = votes[key].filter(u => u !== userId);
        }
      });
    }

    if (!votes[String(optionIndex)]) votes[String(optionIndex)] = [];
    if (!votes[String(optionIndex)].includes(userId)) {
      votes[String(optionIndex)].push(userId);
    }

    getDb().prepare(`UPDATE ${DB_TABLE} SET votes = ? WHERE message_id = ?`).run(JSON.stringify(votes), messageId);

    return interaction.reply({ content: `✅ Voted for option ${optionIndex + 1}`, ephemeral: true });
  });

  logger.info("Polls module loaded");
}

module.exports = { id: "polls", getSlashCommands, registerEvents, initDatabase };