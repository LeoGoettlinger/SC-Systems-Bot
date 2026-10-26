const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_TABLE = "starboard";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        source_message_id TEXT NOT NULL,
        starboard_message_id TEXT,
        channel_id TEXT NOT NULL,
        starboard_channel_id TEXT NOT NULL,
        emoji TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        threshold INTEGER NOT NULL DEFAULT 5,
        locked INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        UNIQUE(guild_id, source_message_id)
      );
      CREATE TABLE IF NOT EXISTS starboard_stars (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        starboard_id INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(starboard_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_sb_guild ON ${DB_TABLE} (guild_id);
    `);
  } catch (e) {
    logger.error("Failed to init starboard database", { err: e.message });
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("starboard")
        .setDescription("Starboard / Hall of Fame")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(s =>
          s.setName("setup")
            .setDescription("Configure starboard")
            .addChannelOption(o => o.setName("channel").setDescription("Starboard channel").setRequired(true).addChannelTypes(ChannelType.GuildText))
            .addStringOption(o => o.setName("emoji").setDescription("Star emoji (Unicode or custom)").setRequired(true))
            .addIntegerOption(o => o.setName("threshold").setDescription("Stars required").setMinValue(1).setMaxValue(100).setRequired(false))
            .addBooleanOption(o => o.setName("self_star").setDescription("Allow self-starring"))
            .addBooleanOption(o => o.setName("bots_can_star").setDescription("Allow bots to star"))
            .addStringOption(o => o.setName("blacklist_channels").setDescription("Channels to ignore (comma separated IDs)"))
            .addStringOption(o => o.setName("whitelist_channels").setDescription("Only these channels (comma separated IDs)"))
            .addStringOption(o => o.setName("blacklist_roles").setDescription("Roles that can't be starred (comma separated IDs)"))
            .addStringOption(o => o.setName("color").setDescription("Embed color (hex)"))
            .addStringOption(o => o.setName("title").setDescription("Custom title (use {emoji}, {count}, {channel})")))
        .addSubcommand(s =>
          s.setName("disable")
            .setDescription("Disable starboard"))
        .addSubcommand(s =>
          s.setName("config")
            .setDescription("Show current configuration"))
        .addSubcommand(s =>
          s.setName("leaderboard")
            .setDescription("Show starboard leaderboard")
            .addIntegerOption(o => o.setName("limit").setDescription("Limit").setMinValue(1).setMaxValue(50).setRequired(false))
            .addStringOption(o => o.setName("timeframe").setDescription("Timeframe").addChoices(
              { name: "All Time", value: "all" },
              { name: "This Week", value: "week" },
              { name: "This Month", value: "month" }
            )))
        .addSubcommand(s =>
          s.setName("remove")
            .setDescription("Remove a message from starboard")
            .addStringOption(o => o.setName("message_id").setDescription("Original message ID").setRequired(true)))
        .addSubcommand(s =>
          s.setName("lock")
            .setDescription("Lock/unlock a starboard entry")
            .addStringOption(o => o.setName("message_id").setDescription("Original message ID").setRequired(true))
            .addBooleanOption(o => o.setName("locked").setDescription("Lock status").setRequired(true))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "starboard");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: "❌ Need Manage Server permission", ephemeral: true });
        }

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "setup") {
            const channel = interaction.options.getChannel("channel");
            const emoji = interaction.options.getString("emoji");
            const threshold = interaction.options.getInteger("threshold") || 5;
            const selfStar = interaction.options.getBoolean("self_star") || false;
            const botsCanStar = interaction.options.getBoolean("bots_can_star") || false;
            const blacklistChannels = interaction.options.getString("blacklist_channels") || "";
            const whitelistChannels = interaction.options.getString("whitelist_channels") || "";
            const blacklistRoles = interaction.options.getString("blacklist_roles") || "";
            const color = interaction.options.getString("color") || "#FFD700";
            const title = interaction.options.getString("title") || "{emoji} {count} | #{channel}";

            const sc = configManager.getServerConfig(guildId);
            sc.modules = sc.modules || {};
            sc.modules.starboard = sc.modules.starboard || { config: {} };
            sc.modules.starboard.config = {
              enabled: true,
              starboard_channel_id: channel.id,
              emoji,
              threshold,
              self_star: selfStar,
              bots_can_star: botsCanStar,
              blacklist_channels: blacklistChannels.split(",").map(c => c.trim()).filter(Boolean),
              whitelist_channels: whitelistChannels.split(",").map(c => c.trim()).filter(Boolean),
              blacklist_roles: blacklistRoles.split(",").map(r => r.trim()).filter(Boolean),
              color,
              title,
            };
            configManager.saveServerConfig(guildId, sc);
            return interaction.reply({ content: `✅ Starboard configured in ${channel} with ${emoji} (threshold: ${threshold})`, ephemeral: true });
          }

          if (sub === "disable") {
            const sc = configManager.getServerConfig(guildId);
            if (sc.modules?.starboard) sc.modules.starboard.config.enabled = false;
            configManager.saveServerConfig(guildId, sc);
            return interaction.reply({ content: "✅ Starboard disabled", ephemeral: true });
          }

          if (sub === "config") {
            const cfg = configManager.getModuleConfig(guildId, "starboard");
            if (!cfg.enabled) return interaction.reply({ content: "❌ Starboard not configured", ephemeral: true });

            const ch = interaction.guild.channels.cache.get(cfg.starboard_channel_id);
            const embed = new EmbedBuilder()
              .setTitle("Starboard Config")
              .setColor(cfg.color || "#FFD700")
              .addFields(
                { name: "Status", value: cfg.enabled ? "🟢 Enabled" : "🔴 Disabled", inline: true },
                { name: "Channel", value: ch ? `<#${cfg.starboard_channel_id}>` : "Not found", inline: true },
                { name: "Emoji", value: cfg.emoji || "⭐", inline: true },
                { name: "Threshold", value: (cfg.threshold || 5).toString(), inline: true },
                { name: "Self Star", value: cfg.self_star ? "Yes" : "No", inline: true },
                { name: "Bots Can Star", value: cfg.bots_can_star ? "Yes" : "No", inline: true },
                { name: "Blacklist Channels", value: cfg.blacklist_channels?.length ? cfg.blacklist_channels.map(c => `<#${c}>`).join(", ") : "None", inline: false },
                { name: "Whitelist Channels", value: cfg.whitelist_channels?.length ? cfg.whitelist_channels.map(c => `<#${c}>`).join(", ") : "None", inline: false },
                { name: "Blacklist Roles", value: cfg.blacklist_roles?.length ? cfg.blacklist_roles.map(r => `<@&${r}>`).join(", ") : "None", inline: false },
                { name: "Color", value: cfg.color || "#FFD700", inline: true },
                { name: "Title Template", value: cfg.title || "{emoji} {count} | #{channel}", inline: false },
              );
            return interaction.reply({ embeds: [embed], ephemeral: true });
          }

          if (sub === "leaderboard") {
            const limit = interaction.options.getInteger("limit") || 10;
            const timeframe = interaction.options.getString("timeframe") || "all";

            let timeCondition = "";
            if (timeframe === "week") timeCondition = "AND sb.created_at > " + (Date.now() - 7 * 86400000);
            else if (timeframe === "month") timeCondition = "AND sb.created_at > " + (Date.now() - 30 * 86400000);

            const rows = getDb().prepare(`
              SELECT sb.*, COUNT(ss.user_id) as total_stars
              FROM ${DB_TABLE} sb
              LEFT JOIN starboard_stars ss ON sb.id = ss.starboard_id
              WHERE sb.guild_id = ? AND sb.locked = 0 ${timeCondition}
              GROUP BY sb.id
              ORDER BY total_stars DESC, sb.count DESC
              LIMIT ?
            `).all(guildId, limit);

            if (!rows.length) return interaction.reply({ content: "No starred messages", ephemeral: true });

            const lines = rows.map((row, i) => {
              const ch = interaction.guild.channels.cache.get(row.channel_id);
              return `${i + 1}. ${row.emoji} **${row.count}** ${ch ? `in <#${row.channel_id}>` : ""} - <t:${Math.floor(row.created_at / 1000)}:R> [Jump](https://discord.com/channels/${guildId}/${row.channel_id}/${row.source_message_id})`;
            });
            return interaction.reply({ content: lines.join("\n"), ephemeral: true });
          }

          if (sub === "remove") {
            const msgId = interaction.options.getString("message_id");
            const sb = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND source_message_id = ?`).get(guildId, msgId);
            if (!sb) return interaction.reply({ content: "❌ Not found on starboard", ephemeral: true });

            getDb().prepare(`DELETE FROM starboard_stars WHERE starboard_id = ?`).run(sb.id);
            getDb().prepare(`DELETE FROM ${DB_TABLE} WHERE id = ?`).run(sb.id);

            if (sb.starboard_message_id) {
              const ch = interaction.guild.channels.cache.get(sb.starboard_channel_id);
              const msg = await ch?.messages.fetch(sb.starboard_message_id).catch(() => null);
              await msg?.delete().catch(() => {});
            }
            return interaction.reply({ content: "✅ Removed from starboard", ephemeral: true });
          }

          if (sub === "lock") {
            const msgId = interaction.options.getString("message_id");
            const locked = interaction.options.getBoolean("locked");
            const sb = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND source_message_id = ?`).get(guildId, msgId);
            if (!sb) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            getDb().prepare(`UPDATE ${DB_TABLE} SET locked = ? WHERE id = ?`).run(locked ? 1 : 0, sb.id);
            return interaction.reply({ content: `✅ ${locked ? "Locked" : "Unlocked"}`, ephemeral: true });
          }
        } catch (e) {
          logger.error("Starboard command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

function getConfig(guildId) {
  const sc = configManager.getServerConfig(guildId);
  return sc.modules?.starboard?.config || { enabled: false };
}

async function handleReaction(reaction, user, add) {
  if (user.bot) return;
  if (!reaction.message.guild) return;
  if (reaction.partial) await reaction.fetch().catch(() => null);

  const guildId = reaction.message.guild.id;
  const config = getConfig(guildId);
  if (!config.enabled) return;

  const isStarEmoji = reaction.emoji.name === config.emoji || reaction.emoji.toString() === config.emoji;
  if (!isStarEmoji) return;

  if (!config.self_star && reaction.message.author.id === user.id) {
    if (add) await reaction.users.remove(user.id).catch(() => {});
    return;
  }

  if (!config.bots_can_star && user.bot) return;

  const channelId = reaction.message.channel.id;
  if (config.blacklist_channels?.includes(channelId)) return;
  if (config.whitelist_channels?.length && !config.whitelist_channels.includes(channelId)) return;

  if (config.blacklist_roles?.length) {
    const authorMember = await reaction.message.guild.members.fetch(reaction.message.author.id).catch(() => null);
    if (authorMember && authorMember.roles.cache.some(r => config.blacklist_roles.includes(r.id))) return;
  }

  const db = getDb();
  let sb = db.prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND source_message_id = ?`).get(guildId, reaction.message.id);

  const starCount = reaction.count;

  if (add) {
    if (sb) {
      const existingStar = db.prepare(`SELECT 1 FROM starboard_stars WHERE starboard_id = ? AND user_id = ?`).get(sb.id, user.id);
      if (!existingStar) {
        db.prepare(`INSERT INTO starboard_stars (starboard_id, user_id, created_at) VALUES (?, ?, ?)`).run(sb.id, user.id, Date.now());
        db.prepare(`UPDATE ${DB_TABLE} SET count = ? WHERE id = ?`).run(starCount, sb.id);
      }
    } else {
      const result = db.prepare(`INSERT INTO ${DB_TABLE} (guild_id, source_message_id, channel_id, starboard_channel_id, emoji, count, threshold, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
        guildId, reaction.message.id, channelId, config.starboard_channel_id, config.emoji, starCount, config.threshold || 5, Date.now()
      );
      sb = { ...result, id: result.lastInsertRowid };
      db.prepare(`INSERT INTO starboard_stars (starboard_id, user_id, created_at) VALUES (?, ?, ?)`).run(sb.id, user.id, Date.now());
    }
  } else {
    if (sb) {
      const existingStar = db.prepare(`SELECT 1 FROM starboard_stars WHERE starboard_id = ? AND user_id = ?`).get(sb.id, user.id);
      if (existingStar) {
        db.prepare(`DELETE FROM starboard_stars WHERE starboard_id = ? AND user_id = ?`).run(sb.id, user.id);
        db.prepare(`UPDATE ${DB_TABLE} SET count = ? WHERE id = ?`).run(starCount, sb.id);
      }
    }
  }

  const updatedSb = db.prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ?`).get(sb.id);
  if (!updatedSb) return;

  if (updatedSb.count >= (updatedSb.threshold || 5) && !updatedSb.starboard_message_id && !updatedSb.locked) {
    await postToStarboard(reaction.message, updatedSb, config);
  } else if (updatedSb.starboard_message_id) {
    await updateStarboardMessage(reaction.client, updatedSb, config);
  } else if (updatedSb.count < (updatedSb.threshold || 5) && updatedSb.starboard_message_id) {
    await removeFromStarboard(reaction.client, updatedSb);
  }
}

async function postToStarboard(sourceMsg, sb, config) {
  try {
    const starboardChannel = sourceMsg.client.channels.cache.get(config.starboard_channel_id);
    if (!starboardChannel?.isTextBased()) return;

    const jumpUrl = `https://discord.com/channels/${sourceMsg.guild.id}/${sourceMsg.channel.id}/${sourceMsg.id}`;
    const content = sourceMsg.content || "(embed/attachment)";
    const attachments = sourceMsg.attachments.map(a => a.url).filter(Boolean);

    const embed = new EmbedBuilder()
      .setColor(config.color || "#FFD700")
      .setDescription(`${content}\n\n[Jump to message](${jumpUrl})`)
      .setAuthor({ name: sourceMsg.author.tag, iconURL: sourceMsg.author.displayAvatarURL() })
      .setFooter({ text: `#${sourceMsg.channel.name} | ${config.emoji} ${sb.count}` })
      .setTimestamp(sourceMsg.createdTimestamp);

    if (attachments.length > 0) {
      embed.setImage(attachments[0]);
    }

    const title = config.title
      .replace("{emoji}", config.emoji)
      .replace("{count}", sb.count)
      .replace("{channel}", `#${sourceMsg.channel.name}`)
      .replace("{author}", sourceMsg.author.tag);

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel(`${config.emoji} ${sb.count}`)
        .setStyle(ButtonStyle.Link)
        .setURL(jumpUrl)
    );

    const msg = await starboardChannel.send({ content: title, embeds: [embed], components: [row] });

    getDb().prepare(`UPDATE ${DB_TABLE} SET starboard_message_id = ? WHERE id = ?`).run(msg.id, sb.id);
  } catch (e) {
    logger.error("Failed to post to starboard", { err: e.message });
  }
}

async function updateStarboardMessage(client, sb, config) {
  try {
    const starboardChannel = client.channels.cache.get(config.starboard_channel_id);
    if (!starboardChannel) return;

    const msg = await starboardChannel.messages.fetch(sb.starboard_message_id).catch(() => null);
    if (!msg) return;

    const embed = msg.embeds[0];
    if (!embed) return;

    const newEmbed = EmbedBuilder.from(embed);
    newEmbed.setFooter({ text: `#${embed.data.footer?.text?.split(" | ")[1]?.split(" ")[1] || "channel"} | ${config.emoji} ${sb.count}` });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel(`${config.emoji} ${sb.count}`)
        .setStyle(ButtonStyle.Link)
        .setURL(embed.data.url)
    );

    await msg.edit({ embeds: [newEmbed], components: [row] });
  } catch (e) {
    logger.error("Failed to update starboard message", { err: e.message });
  }
}

async function removeFromStarboard(client, sb) {
  try {
    const starboardChannel = client.channels.cache.get(sb.starboard_channel_id);
    if (!starboardChannel) return;

    const msg = await starboardChannel.messages.fetch(sb.starboard_message_id).catch(() => null);
    await msg?.delete().catch(() => {});

    getDb().prepare(`UPDATE ${DB_TABLE} SET starboard_message_id = NULL WHERE id = ?`).run(sb.id);
  } catch (e) {
    logger.error("Failed to remove from starboard", { err: e.message });
  }
}

function registerEvents(client) {
  initDatabase();

  client.on("messageReactionAdd", async (reaction, user) => {
    await handleReaction(reaction, user, true);
  });

  client.on("messageReactionRemove", async (reaction, user) => {
    await handleReaction(reaction, user, false);
  });
}

module.exports = { id: "starboard", getSlashCommands, registerEvents, initDatabase };