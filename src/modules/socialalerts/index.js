const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");
const Parser = require("rss-parser");
const fetch = require("node-fetch");

const DB_TABLE = "social_alerts";
const parser = new Parser();

const PLATFORMS = [
  { id: "twitch", name: "Twitch", color: "#9146FF", icon: "https://static.twitchcdn.net/assets/favicon-32-d6025c14e900565d6177.png" },
  { id: "youtube", name: "YouTube", color: "#FF0000", icon: "https://www.youtube.com/s/desktop/871803db/img/favicon_32.png" },
  { id: "twitter", name: "Twitter/X", color: "#1DA1F2", icon: "https://abs.twimg.com/favicons/twitter.3.ico" },
  { id: "reddit", name: "Reddit", color: "#FF4500", icon: "https://www.redditstatic.com/desktop2x/img/favicon/favicon-32x32.png" },
  { id: "instagram", name: "Instagram", color: "#E4405F", icon: "https://static.cdninstagram.com/rsrc.php/yi/r/7bVvKJgLqQO.ico" },
  { id: "rss", name: "RSS Feed", color: "#F26522", icon: "https://www.rssboard.org/images/rss-icon-32.png" },
  { id: "kick", name: "Kick", color: "#53FC18", icon: "https://assets.kick.com/favicon.ico" },
];

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        platform TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        target TEXT NOT NULL,
        target_name TEXT,
        custom_message TEXT,
        embed_color TEXT,
        embed_image INTEGER NOT NULL DEFAULT 1,
        mention_role TEXT,
        ping_everyone INTEGER NOT NULL DEFAULT 0,
        ping_here INTEGER NOT NULL DEFAULT 0,
        filter_keywords TEXT DEFAULT '[]',
        last_id TEXT,
        last_check INTEGER NOT NULL DEFAULT 0,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(guild_id, platform, target)
      );
      CREATE INDEX IF NOT EXISTS idx_sa_guild ON ${DB_TABLE} (guild_id);
    `);
  } catch (e) {
    logger.error("Failed to init social alerts database", { err: e.message });
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("socialalert")
        .setDescription("Social media alerts (Twitch, YouTube, Twitter, Reddit, RSS, etc.)")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(s =>
          s.setName("add")
            .setDescription("Add a social media alert")
            .addStringOption(o => o.setName("platform").setDescription("Platform").setRequired(true).addChoices(
              ...PLATFORMS.map(p => ({ name: p.name, value: p.id }))
            ))
            .addChannelOption(o => o.setName("channel").setDescription("Channel to post alerts").setRequired(true).addChannelTypes(ChannelType.GuildText))
            .addStringOption(o => o.setName("target").setDescription("Channel/username/URL").setRequired(true))
            .addStringOption(o => o.setName("custom_message").setDescription("Custom message (use {title}, {url}, {user})"))
            .addStringOption(o => o.setName("color").setDescription("Embed color (hex)"))
            .addBooleanOption(o => o.setName("embed_image").setDescription("Include image in embed"))
            .addRoleOption(o => o.setName("mention_role").setDescription("Role to mention"))
            .addBooleanOption(o => o.setName("ping_everyone").setDescription("Ping @everyone"))
            .addBooleanOption(o => o.setName("ping_here").setDescription("Ping @here"))
            .addStringOption(o => o.setName("filter_keywords").setDescription("Filter keywords (comma separated)")))
        .addSubcommand(s =>
          s.setName("remove")
            .setDescription("Remove an alert")
            .addIntegerOption(o => o.setName("id").setDescription("Alert ID").setRequired(true)))
        .addSubcommand(s =>
          s.setName("list")
            .setDescription("List all alerts"))
        .addSubcommand(s =>
          s.setName("toggle")
            .setDescription("Enable/disable alert")
            .addIntegerOption(o => o.setName("id").setDescription("Alert ID").setRequired(true))
            .addBooleanOption(o => o.setName("enabled").setDescription("Enable/disable").setRequired(true)))
        .addSubcommand(s =>
          s.setName("test")
            .setDescription("Test an alert")
            .addIntegerOption(o => o.setName("id").setDescription("Alert ID").setRequired(true)))
        .addSubcommand(s =>
          s.setName("config")
            .setDescription("Configure alert settings")
            .addIntegerOption(o => o.setName("id").setDescription("Alert ID").setRequired(true))
            .addStringOption(o => o.setName("custom_message").setDescription("Custom message"))
            .addStringOption(o => o.setName("color").setDescription("Embed color"))
            .addBooleanOption(o => o.setName("embed_image").setDescription("Include image"))
            .addRoleOption(o => o.setName("mention_role").setDescription("Role to mention"))
            .addBooleanOption(o => o.setName("ping_everyone").setDescription("Ping @everyone"))
            .addBooleanOption(o => o.setName("ping_here").setDescription("Ping @here"))
            .addStringOption(o => o.setName("filter_keywords").setDescription("Filter keywords (comma separated)"))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "socialalerts");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: "❌ Need Manage Server permission", ephemeral: true });
        }

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "add") {
            const platform = interaction.options.getString("platform");
            const channel = interaction.options.getChannel("channel");
            const target = interaction.options.getString("target");
            const customMessage = interaction.options.getString("custom_message");
            const color = interaction.options.getString("color");
            const embedImage = interaction.options.getBoolean("embed_image") !== false;
            const mentionRole = interaction.options.getRole("mention_role")?.id;
            const pingEveryone = interaction.options.getBoolean("ping_everyone") || false;
            const pingHere = interaction.options.getBoolean("ping_here") || false;
            const filterKeywords = interaction.options.getString("filter_keywords") || "";

            let targetName = target;
            if (platform === "youtube" && target.includes("youtube.com")) {
              const match = target.match(/(?:channel\/|c\/|user\/|@)([^\/]+)/);
              if (match) targetName = match[1];
            } else if (platform === "twitch" && target.includes("twitch.tv")) {
              const match = target.match(/twitch\.tv\/([^\/]+)/);
              if (match) targetName = match[1];
            } else if (platform === "reddit" && target.includes("reddit.com")) {
              const match = target.match(/r\/([^\/]+)/);
              if (match) targetName = match[1];
            }

            getDb().prepare(`
              INSERT OR REPLACE INTO ${DB_TABLE} (guild_id, platform, channel_id, target, target_name, custom_message, embed_color, embed_image, mention_role, ping_everyone, ping_here, filter_keywords, created_by, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(guildId, platform, channel.id, target, targetName, customMessage, color || PLATFORMS.find(p => p.id === platform).color, embedImage ? 1 : 0, mentionRole, pingEveryone ? 1 : 0, pingHere ? 1 : 0, JSON.stringify(filterKeywords.split(",").map(k => k.trim()).filter(Boolean)), interaction.user.id, Date.now());

            return interaction.reply({ content: `✅ ${PLATFORMS.find(p => p.id === platform).name} alert added for **${targetName}** in ${channel}`, ephemeral: true });
          }

          if (sub === "remove") {
            const id = interaction.options.getInteger("id");
            const alert = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!alert) return interaction.reply({ content: "❌ Not found", ephemeral: true });
            getDb().prepare(`DELETE FROM ${DB_TABLE} WHERE id = ?`).run(id);
            return interaction.reply({ content: `✅ Alert #${id} removed`, ephemeral: true });
          }

          if (sub === "list") {
            const alerts = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? ORDER BY created_at DESC`).all(guildId);
            if (!alerts.length) return interaction.reply({ content: "No alerts configured", ephemeral: true });

            const lines = alerts.map(a => {
              const platform = PLATFORMS.find(p => p.id === a.platform) || { name: a.platform, color: "#5865F2" };
              const ch = interaction.guild.channels.cache.get(a.channel_id);
              const status = a.enabled ? "🟢" : "🔴";
              return `${status} \`#${a.id}\` ${platform.name} **${a.target_name || a.target}** → ${ch ? `<#${a.channel_id}>` : "Unknown"} ${a.ping_everyone ? "(@everyone)" : ""} ${a.ping_here ? "(@here)" : ""} ${a.mention_role ? `(<@&${a.mention_role}>)` : ""}`;
            });
            return interaction.reply({ content: lines.join("\n"), ephemeral: true });
          }

          if (sub === "toggle") {
            const id = interaction.options.getInteger("id");
            const enabled = interaction.options.getBoolean("enabled");
            getDb().prepare(`UPDATE ${DB_TABLE} SET enabled = ? WHERE id = ? AND guild_id = ?`).run(enabled ? 1 : 0, id, guildId);
            return interaction.reply({ content: `✅ Alert #${id} ${enabled ? "enabled" : "disabled"}`, ephemeral: true });
          }

          if (sub === "test") {
            const id = interaction.options.getInteger("id");
            const alert = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!alert) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            await interaction.deferReply({ ephemeral: true });
            try {
              await sendTestAlert(interaction.client, alert);
              return interaction.editReply({ content: "✅ Test alert sent" });
            } catch (e) {
              return interaction.editReply({ content: `❌ Failed: ${e.message}` });
            }
          }

          if (sub === "config") {
            const id = interaction.options.getInteger("id");
            const alert = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!alert) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            const customMessage = interaction.options.getString("custom_message");
            const color = interaction.options.getString("color");
            const embedImage = interaction.options.getBoolean("embed_image");
            const mentionRole = interaction.options.getRole("mention_role")?.id;
            const pingEveryone = interaction.options.getBoolean("ping_everyone");
            const pingHere = interaction.options.getBoolean("ping_here");
            const filterKeywords = interaction.options.getString("filter_keywords");

            getDb().prepare(`
              UPDATE ${DB_TABLE}
              SET custom_message = ?, embed_color = ?, embed_image = ?, mention_role = ?, ping_everyone = ?, ping_here = ?, filter_keywords = ?
              WHERE id = ? AND guild_id = ?
            `).run(
              customMessage || alert.custom_message,
              color || alert.embed_color,
              embedImage !== null ? (embedImage ? 1 : 0) : alert.embed_image,
              mentionRole ?? alert.mention_role,
              pingEveryone !== null ? (pingEveryone ? 1 : 0) : alert.ping_everyone,
              pingHere !== null ? (pingHere ? 1 : 0) : alert.ping_here,
              filterKeywords !== null ? JSON.stringify(filterKeywords.split(",").map(k => k.trim()).filter(Boolean)) : alert.filter_keywords,
              id, guildId
            );
            return interaction.reply({ content: `✅ Alert #${id} updated`, ephemeral: true });
          }
        } catch (e) {
          logger.error("Social alert command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

async function sendTestAlert(client, alert) {
  const platform = PLATFORMS.find(p => p.id === alert.platform);
  const channel = client.channels.cache.get(alert.channel_id);
  if (!channel) throw new Error("Channel not found");

  let testData;
  switch (alert.platform) {
    case "twitch":
      testData = { title: "Test Stream", url: "https://twitch.tv/test", user_name: alert.target_name, thumbnail_url: "https://static.twitchcdn.net/previews-ttv/live_user_test-320x180.jpg", game_name: "Test Game", viewer_count: 123 };
      break;
    case "youtube":
      testData = { title: "Test Video", url: "https://youtube.com/watch?v=test", channelTitle: alert.target_name, thumbnails: { high: { url: "https://i.ytimg.com/vi/test/hqdefault.jpg" } } };
      break;
    case "rss":
      testData = { title: "Test Article", link: "https://example.com", contentSnippet: "This is a test article", isoDate: new Date().toISOString() };
      break;
    default:
      testData = { title: "Test Alert", url: "https://example.com", author: alert.target_name };
  }

  await sendAlertEmbed(client, channel, alert, testData, platform, true);
}

async function sendAlertEmbed(client, channel, alert, data, platform, isTest = false) {
  if (alert.filter_keywords) {
    const keywords = JSON.parse(alert.filter_keywords);
    if (keywords.length) {
      const text = `${data.title} ${data.contentSnippet || ""} ${data.game_name || ""}`.toLowerCase();
      const matched = keywords.some(k => text.includes(k.toLowerCase()));
      if (!matched) return;
    }
  }

  const embed = new EmbedBuilder()
    .setColor(alert.embed_color || platform.color)
    .setAuthor({ name: `${platform.name} ${isTest ? "(TEST)" : ""}`, iconURL: platform.icon, url: data.url })
    .setTimestamp();

  if (alert.custom_message) {
    embed.setDescription(alert.custom_message
      .replace("{title}", data.title)
      .replace("{url}", data.url)
      .replace("{user}", data.user_name || data.channelTitle || data.author)
      .replace("{game}", data.game_name || "")
    );
  } else {
    embed.setTitle(data.title);
    embed.setURL(data.url);
  }

  let imageUrl = null;
  if (alert.embed_image) {
    if (data.thumbnail_url) imageUrl = data.thumbnail_url.replace("{width}", "720").replace("{height}", "405");
    else if (data.thumbnails?.high?.url) imageUrl = data.thumbnails.high.url;
    else if (data.image_url) imageUrl = data.image_url;
  }
  if (imageUrl) embed.setImage(imageUrl);

  if (data.game_name) embed.addFields({ name: "Game", value: data.game_name, inline: true });
  if (data.viewer_count) embed.addFields({ name: "Viewers", value: data.viewer_count.toLocaleString(), inline: true });
  if (data.channelTitle) embed.addFields({ name: "Channel", value: data.channelTitle, inline: true });

  let content = "";
  if (alert.ping_everyone) content += "@everyone ";
  if (alert.ping_here) content += "@here ";
  if (alert.mention_role) content += `<@&${alert.mention_role}> `;

  await channel.send({ content: content.trim() || null, embeds: [embed] });
}

async function checkTwitch(client) {
  const alerts = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE platform = 'twitch' AND enabled = 1`).all();
  if (!alerts.length) return;

  const clientId = process.env.TWITCH_CLIENT_ID;
  const clientSecret = process.env.TWITCH_CLIENT_SECRET;
  if (!clientId || !clientSecret) return;

  try {
    const tokenRes = await fetch("https://id.twitch.tv/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `client_id=${clientId}&client_secret=${clientSecret}&grant_type=client_credentials`,
    });
    const tokenData = await tokenRes.json();
    const accessToken = tokenData.access_token;

    for (const alert of alerts) {
      const res = await fetch(`https://api.twitch.tv/helix/streams?user_login=${alert.target}`, {
        headers: { "Client-ID": clientId, Authorization: `Bearer ${accessToken}` },
      });
      const data = await res.json();
      if (data.data.length > 0) {
        const stream = data.data[0];
        if (stream.type === "live" && stream.id !== alert.last_id) {
          await sendAlertEmbed(client, client.channels.cache.get(alert.channel_id), alert, stream, PLATFORMS.find(p => p.id === "twitch"));
          getDb().prepare(`UPDATE ${DB_TABLE} SET last_id = ?, last_check = ? WHERE id = ?`).run(stream.id, Date.now(), alert.id);
        }
      }
    }
  } catch (e) {
    logger.error("Twitch alert check failed", { err: e.message });
  }
}

async function checkYouTube(client) {
  const alerts = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE platform = 'youtube' AND enabled = 1`).all();
  if (!alerts.length) return;

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) return;

  for (const alert of alerts) {
    try {
      const res = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=${alert.target}&order=date&maxResults=5&type=video&key=${apiKey}`);
      const data = await res.json();
      if (data.items.length > 0) {
        const video = data.items[0];
        if (video.id.videoId !== alert.last_id) {
          const channel = client.channels.cache.get(alert.channel_id);
          if (channel) {
            await sendAlertEmbed(client, channel, alert, {
              title: video.snippet.title,
              url: `https://youtube.com/watch?v=${video.id.videoId}`,
              channelTitle: video.snippet.channelTitle,
              thumbnails: video.snippet.thumbnails,
            }, PLATFORMS.find(p => p.id === "youtube"));
            getDb().prepare(`UPDATE ${DB_TABLE} SET last_id = ?, last_check = ? WHERE id = ?`).run(video.id.videoId, Date.now(), alert.id);
          }
        }
      }
    } catch (e) {
      logger.error("YouTube alert check failed", { err: e.message, alert: alert.id });
    }
  }
}

async function checkRSS(client) {
  const alerts = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE platform = 'rss' AND enabled = 1`).all();
  if (!alerts.length) return;

  for (const alert of alerts) {
    try {
      const feed = await parser.parseURL(alert.target);
      if (feed.items.length > 0) {
        const item = feed.items[0];
        if (item.guid !== alert.last_id) {
          const channel = client.channels.cache.get(alert.channel_id);
          if (channel) {
            await sendAlertEmbed(client, channel, alert, {
              title: item.title,
              link: item.link,
              contentSnippet: item.contentSnippet,
              isoDate: item.isoDate,
            }, PLATFORMS.find(p => p.id === "rss"));
            getDb().prepare(`UPDATE ${DB_TABLE} SET last_id = ?, last_check = ? WHERE id = ?`).run(item.guid, Date.now(), alert.id);
          }
        }
      }
    } catch (e) {
      logger.error("RSS alert check failed", { err: e.message, alert: alert.id });
    }
  }
}

async function checkReddit(client) {
  const alerts = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE platform = 'reddit' AND enabled = 1`).all();
  if (!alerts.length) return;

  for (const alert of alerts) {
    try {
      const res = await fetch(`https://www.reddit.com/r/${alert.target}/new.json?limit=5`, {
        headers: { "User-Agent": "SC-Systems-Bot/1.0" },
      });
      const data = await res.json();
      if (data.data?.children?.length > 0) {
        const post = data.data.children[0].data;
        if (post.id !== alert.last_id && !post.stickied) {
          const channel = client.channels.cache.get(alert.channel_id);
          if (channel) {
            await sendAlertEmbed(client, channel, alert, {
              title: post.title,
              url: `https://reddit.com${post.permalink}`,
              author: post.author,
              thumbnail_url: post.thumbnail && post.thumbnail.startsWith("http") ? post.thumbnail : null,
            }, PLATFORMS.find(p => p.id === "reddit"));
            getDb().prepare(`UPDATE ${DB_TABLE} SET last_id = ?, last_check = ? WHERE id = ?`).run(post.id, Date.now(), alert.id);
          }
        }
      }
    } catch (e) {
      logger.error("Reddit alert check failed", { err: e.message, alert: alert.id });
    }
  }
}

async function checkKick(client) {
  const alerts = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE platform = 'kick' AND enabled = 1`).all();
  if (!alerts.length) return;

  for (const alert of alerts) {
    try {
      const res = await fetch(`https://api.kick.com/public/v1/channels/${alert.target}`);
      const data = await res.json();
      if (data?.livestream?.is_live && data.livestream.id !== alert.last_id) {
        const channel = client.channels.cache.get(alert.channel_id);
        if (channel) {
          await sendAlertEmbed(client, channel, alert, {
            title: data.livestream.session_title,
            url: `https://kick.com/${alert.target}`,
            user_name: data.user.username,
            thumbnail_url: data.livestream.thumbnail?.url,
            game_name: data.livestream.categories?.[0]?.name,
            viewer_count: data.livestream.viewer_count,
          }, PLATFORMS.find(p => p.id === "kick"));
          getDb().prepare(`UPDATE ${DB_TABLE} SET last_id = ?, last_check = ? WHERE id = ?`).run(data.livestream.id.toString(), Date.now(), alert.id);
        }
      }
    } catch (e) {
      logger.error("Kick alert check failed", { err: e.message, alert: alert.id });
    }
  }
}

function registerEvents(client) {
  initDatabase();

  setInterval(() => checkTwitch(client), 60000);
  setInterval(() => checkYouTube(client), 300000);
  setInterval(() => checkRSS(client), 300000);
  setInterval(() => checkReddit(client), 300000);
  setInterval(() => checkKick(client), 60000);

  logger.info("Social alerts module loaded");
}

module.exports = { id: "socialalerts", getSlashCommands, registerEvents, initDatabase };