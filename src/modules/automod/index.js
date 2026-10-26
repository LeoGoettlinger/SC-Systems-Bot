const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");
const { createError, ErrorCode } = require("../../core/errors");

const spamMap = new Map();
const messageCache = new Map();
const CAPS_THRESHOLD = 0.7;
const MIN_CAPS_LENGTH = 8;
const MAX_EMOJIS = 8;
const MAX_MENTIONS = 5;
const MAX_ATTACHMENTS = 5;

const ZALGO_REGEX = /[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]{3,}/;

function onLoad() {
  setInterval(() => {
    const now = Date.now();
    for (const [key, arr] of spamMap) {
      const recent = arr.filter((t) => now - t < 10000);
      if (recent.length) spamMap.set(key, recent);
      else spamMap.delete(key);
    }
    for (const [key, arr] of messageCache) {
      const recent = arr.filter((t) => now - t < 30000);
      if (recent.length) messageCache.set(key, recent);
      else messageCache.delete(key);
    }
  }, 60000);

  initDatabase();
}

function initDatabase() {
  try {
    const db = getDb();
    db.exec(`
      CREATE TABLE IF NOT EXISTS automod_config (
        guild_id TEXT NOT NULL,
        feature TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        config TEXT,
        PRIMARY KEY (guild_id, feature)
      );
      CREATE TABLE IF NOT EXISTS automod_bad_words (
        guild_id TEXT NOT NULL,
        word TEXT NOT NULL,
        PRIMARY KEY (guild_id, word)
      );
      CREATE TABLE IF NOT EXISTS automod_whitelist (
        guild_id TEXT NOT NULL,
        type TEXT NOT NULL,
        value TEXT NOT NULL,
        PRIMARY KEY (guild_id, type, value)
      );
      CREATE TABLE IF NOT EXISTS automod_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        action TEXT NOT NULL,
        feature TEXT NOT NULL,
        message_content TEXT,
        channel_id TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS automod_mute_role (
        guild_id TEXT PRIMARY KEY,
        role_id TEXT NOT NULL
      );
    `);
  } catch (e) {
    logger.error("Failed to init automod database", { err: e.message });
  }
}

async function getConfig(guildId, feature) {
  try {
    const row = getDb().prepare("SELECT enabled, config FROM automod_config WHERE guild_id = ? AND feature = ?").get(guildId, feature);
    if (!row) return { enabled: true, config: {} };
    return { enabled: !!row.enabled, config: row.config ? JSON.parse(row.config) : {} };
  } catch {
    return { enabled: true, config: {} };
  }
}

async function setConfig(guildId, feature, enabled, config = {}) {
  getDb().prepare(`
    INSERT INTO automod_config (guild_id, feature, enabled, config)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id, feature) DO UPDATE SET enabled = excluded.enabled, config = excluded.config
  `).run(guildId, feature, enabled ? 1 : 0, JSON.stringify(config));
}

async function getBadWords(guildId) {
  try {
    const rows = getDb().prepare("SELECT word FROM automod_bad_words WHERE guild_id = ?").all(guildId);
    return rows.map(r => r.word);
  } catch {
    return [];
  }
}

async function addBadWord(guildId, word) {
  getDb().prepare("INSERT OR IGNORE INTO automod_bad_words (guild_id, word) VALUES (?, ?)").run(guildId, word.toLowerCase());
}

async function removeBadWord(guildId, word) {
  getDb().prepare("DELETE FROM automod_bad_words WHERE guild_id = ? AND word = ?").run(guildId, word.toLowerCase());
}

async function getWhitelist(guildId, type) {
  try {
    const rows = getDb().prepare("SELECT value FROM automod_whitelist WHERE guild_id = ? AND type = ?").all(guildId, type);
    return rows.map(r => r.value);
  } catch {
    return [];
  }
}

async function addToWhitelist(guildId, type, value) {
  getDb().prepare("INSERT OR IGNORE INTO automod_whitelist (guild_id, type, value) VALUES (?, ?, ?)").run(guildId, type, value);
}

async function removeFromWhitelist(guildId, type, value) {
  getDb().prepare("DELETE FROM automod_whitelist WHERE guild_id = ? AND type = ? AND value = ?").run(guildId, type, value);
}

async function logAction(guildId, userId, action, feature, messageContent, channelId) {
  try {
    getDb().prepare("INSERT INTO automod_logs (guild_id, user_id, action, feature, message_content, channel_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(guildId, userId, action, feature, messageContent?.substring(0, 1000), channelId, Date.now());
  } catch (e) {
    logger.error("Failed to log automod action", { err: e.message });
  }
}

async function getMuteRole(guildId) {
  try {
    const row = getDb().prepare("SELECT role_id FROM automod_mute_role WHERE guild_id = ?").get(guildId);
    return row?.role_id;
  } catch {
    return null;
  }
}

async function setMuteRole(guildId, roleId) {
  getDb().prepare("INSERT OR REPLACE INTO automod_mute_role (guild_id, role_id) VALUES (?, ?)").run(guildId, roleId);
}

function isWhitelisted(msg, feature, whitelist) {
  if (!whitelist.length) return false;
  if (whitelist.includes(msg.channel.id)) return true;
  if (msg.member?.roles.cache.some(r => whitelist.includes(r.id))) return true;
  return false;
}

function containsZalgo(text) {
  return ZALGO_REGEX.test(text);
}

function getCapsRatio(text) {
  const letters = text.replace(/[^a-zA-Z]/g, "");
  if (letters.length < MIN_CAPS_LENGTH) return 0;
  const upper = letters.replace(/[^A-Z]/g, "").length;
  return upper / letters.length;
}

function countEmojis(text) {
  const matches = text.match(/<a?:\w+:\d+>/g) || [];
  const unicodeMatches = text.match(/[\u{1F300}-\u{1F9FF}]/gu) || [];
  return matches.length + unicodeMatches.length;
}

async function applyAction(msg, action, reason, duration = null) {
  const { guild, member, author } = msg;
  try {
    switch (action) {
      case "delete":
        await msg.delete().catch(() => {});
        break;
      case "warn":
        const { createWarning } = require("../moderation");
        await createWarning(guild.id, member.id, guild.client.user.id, reason);
        break;
      case "mute":
        const muteRoleId = await getMuteRole(guild.id);
        if (muteRoleId) {
          await member.roles.add(muteRoleId, reason).catch(() => {});
        } else {
          await member.timeout(duration || 60000, reason).catch(() => {});
        }
        break;
      case "timeout":
        await member.timeout(duration || 60000, reason).catch(() => {});
        break;
      case "kick":
        await member.kick(reason).catch(() => {});
        break;
      case "ban":
        await member.ban({ reason, deleteMessageSeconds: 86400 }).catch(() => {});
        break;
    }
  } catch (e) {
    logger.error("Failed to apply automod action", { err: e.message, action, userId: author.id });
  }
}

async function checkMessage(msg) {
  if (!msg.guild || msg.author.bot || msg.webhookId) return;
  if (!msg.member?.permissions.has("ManageMessages") && !msg.member?.permissions.has("Administrator")) {
    const g = moduleGuard(msg.guild.id, "automod");
    if (!g.ok) return;

    const features = [
      "anti_spam", "anti_link", "anti_invite", "anti_mention", "anti_caps",
      "anti_emoji", "anti_zalgo", "anti_bad_words", "anti_repeated",
      "anti_attachment", "anti_hoisting", "anti_selfbot"
    ];

    for (const feature of features) {
      const config = await getConfig(msg.guild.id, feature);
      if (!config.enabled) continue;

      const whitelist = await getWhitelist(msg.guild.id, feature);
      if (isWhitelisted(msg, feature, whitelist)) continue;

      let triggered = false;
      let action = config.config.action || "delete";
      let customReason = config.config.reason || "AutoMod violation";

      switch (feature) {
        case "anti_spam": {
          const key = `${msg.guild.id}:${msg.author.id}`;
          const arr = spamMap.get(key) || [];
          arr.push(Date.now());
          const recent = arr.filter(t => Date.now() - t < 5000);
          spamMap.set(key, recent);
          if (recent.length > (config.config.max_messages || 5)) {
            triggered = true;
            action = config.config.action || "timeout";
          }
          break;
        }
        case "anti_link": {
          const urlRegex = /https?:\/\/(?!discord\.gg\/|discord\.com\/invite\/)[\w.-]+\.[a-z]{2,}/gi;
          if (urlRegex.test(msg.content)) {
            const linkWhitelist = await getWhitelist(msg.guild.id, "anti_link_whitelist");
            if (!linkWhitelist.some(w => msg.content.includes(w))) {
              triggered = true;
            }
          }
          break;
        }
        case "anti_invite": {
          if (/discord\.(gg|com\/invite)\/[a-zA-Z0-9]+/i.test(msg.content)) {
            const inviteWhitelist = await getWhitelist(msg.guild.id, "anti_invite_whitelist");
            if (!inviteWhitelist.some(w => msg.content.includes(w))) {
              triggered = true;
            }
          }
          break;
        }
        case "anti_mention": {
          const mentionCount = msg.mentions.users.size + msg.mentions.roles.size;
          if (msg.mentions.everyone || mentionCount > (config.config.max_mentions || MAX_MENTIONS)) {
            triggered = true;
          }
          break;
        }
        case "anti_caps": {
          if (getCapsRatio(msg.content) > (config.config.threshold || CAPS_THRESHOLD)) {
            triggered = true;
          }
          break;
        }
        case "anti_emoji": {
          if (countEmojis(msg.content) > (config.config.max_emojis || MAX_EMOJIS)) {
            triggered = true;
          }
          break;
        }
        case "anti_zalgo": {
          if (containsZalgo(msg.content)) {
            triggered = true;
          }
          break;
        }
        case "anti_bad_words": {
          const badWords = await getBadWords(msg.guild.id);
          const content = msg.content.toLowerCase();
          for (const word of badWords) {
            if (content.includes(word.toLowerCase())) {
              triggered = true;
              break;
            }
          }
          break;
        }
        case "anti_repeated": {
          const key = `${msg.guild.id}:${msg.author.id}:content`;
          const arr = messageCache.get(key) || [];
          const similar = arr.filter(t => t.content === msg.content).length;
          arr.push({ content: msg.content, time: Date.now() });
          messageCache.set(key, arr.slice(-10));
          if (similar >= (config.config.max_repeats || 3)) {
            triggered = true;
          }
          break;
        }
        case "anti_attachment": {
          if (msg.attachments.size > (config.config.max_attachments || MAX_ATTACHMENTS)) {
            triggered = true;
          }
          break;
        }
        case "anti_hoisting": {
          if (msg.member?.nickname && /^[\u200B-\u200D\uFEFF!@#$%^&*()_+=\[\]{}|;':",./<>?~`]/.test(msg.member.nickname)) {
            triggered = true;
            action = "nickname_reset";
          }
          break;
        }
        case "anti_selfbot": {
          if (msg.author.bot && !msg.webhookId) {
            const allowedBots = await getWhitelist(msg.guild.id, "anti_selfbot_whitelist");
            if (!allowedBots.includes(msg.author.id)) {
              triggered = true;
              action = "ban";
            }
          }
          break;
        }
      }

      if (triggered) {
        const reason = `${customReason} (${feature})`;
        await applyAction(msg, action, reason, config.config.duration);
        await logAction(msg.guild.id, msg.author.id, action, feature, msg.content, msg.channel.id);

        if (action !== "delete" && action !== "nickname_reset") {
          try {
            const embed = new EmbedBuilder()
              .setColor(0xED4245)
              .setTitle("⚠ AutoMod Action")
              .setDescription(`${msg.author} triggered **${feature}**`)
              .addFields(
                { name: "Action", value: action, inline: true },
                { name: "Channel", value: `<#${msg.channel.id}>`, inline: true }
              )
              .setTimestamp();
            const logChannelId = config.config.log_channel;
            if (logChannelId) {
              const logChannel = msg.guild.channels.cache.get(logChannelId);
              if (logChannel) await logChannel.send({ embeds: [embed] }).catch(() => {});
            }
          } catch {}
        }
        break;
      }
    }
  }
}

function getSlashCommands() {
  const features = [
    { name: "anti_spam", description: "Prevent message spam" },
    { name: "anti_link", description: "Block external links" },
    { name: "anti_invite", description: "Block Discord invites" },
    { name: "anti_mention", description: "Limit mass mentions" },
    { name: "anti_caps", description: "Block excessive caps" },
    { name: "anti_emoji", description: "Limit emoji spam" },
    { name: "anti_zalgo", description: "Block zalgo text" },
    { name: "anti_bad_words", description: "Filter bad words" },
    { name: "anti_repeated", description: "Block repeated messages" },
    { name: "anti_attachment", description: "Limit attachments" },
    { name: "anti_hoisting", description: "Prevent hoisted nicknames" },
    { name: "anti_selfbot", description: "Block unauthorized bots" },
  ];

  return [
    {
      data: new SlashCommandBuilder()
        .setName("automod")
        .setDescription("Configure AutoMod")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(s =>
          s.setName("toggle")
            .setDescription("Enable/disable a feature")
            .addStringOption(o => o.setName("feature").setDescription("Feature to toggle").setRequired(true)
              .addChoices(...features.map(f => ({ name: f.name, value: f.name }))))
            .addBooleanOption(o => o.setName("enabled").setDescription("Enable or disable").setRequired(true)))
        .addSubcommand(s =>
          s.setName("config")
            .setDescription("Configure a feature")
            .addStringOption(o => o.setName("feature").setDescription("Feature to configure").setRequired(true)
              .addChoices(...features.map(f => ({ name: f.name, value: f.name }))))
            .addStringOption(o => o.setName("action").setDescription("Action to take").setRequired(false)
              .addChoices(
                { name: "Delete Message", value: "delete" },
                { name: "Warn User", value: "warn" },
                { name: "Mute User", value: "mute" },
                { name: "Timeout User", value: "timeout" },
                { name: "Kick User", value: "kick" },
                { name: "Ban User", value: "ban" },
                { name: "Reset Nickname", value: "nickname_reset" }
              ))
            .addIntegerOption(o => o.setName("max_messages").setDescription("Max messages per 5s (anti_spam)").setMinValue(1).setMaxValue(20))
            .addIntegerOption(o => o.setName("max_mentions").setDescription("Max mentions per message (anti_mention)").setMinValue(1).setMaxValue(20))
            .addNumberOption(o => o.setName("threshold").setDescription("Caps threshold 0-1 (anti_caps)").setMinValue(0.1).setMaxValue(1))
            .addIntegerOption(o => o.setName("max_emojis").setDescription("Max emojis per message (anti_emoji)").setMinValue(1).setMaxValue(50))
            .addIntegerOption(o => o.setName("max_repeats").setDescription("Max repeated messages (anti_repeated)").setMinValue(2).setMaxValue(10))
            .addIntegerOption(o => o.setName("duration").setDescription("Timeout/mute duration in seconds").setMinValue(60).setMaxValue(2419200))
            .addStringOption(o => o.setName("reason").setDescription("Custom reason"))
            .addChannelOption(o => o.setName("log_channel").setDescription("Log channel for actions")))
        .addSubcommand(s =>
          s.setName("whitelist")
            .setDescription("Manage whitelists")
            .addStringOption(o => o.setName("feature").setDescription("Feature").setRequired(true)
              .addChoices(...features.map(f => ({ name: f.name, value: f.name })), { name: "anti_link_whitelist", value: "anti_link_whitelist" }, { name: "anti_invite_whitelist", value: "anti_invite_whitelist" }, { name: "anti_selfbot_whitelist", value: "anti_selfbot_whitelist" }))
            .addStringOption(o => o.setName("action").setDescription("Action").setRequired(true).addChoices({ name: "Add", value: "add" }, { name: "Remove", value: "remove" }, { name: "List", value: "list" }))
            .addStringOption(o => o.setName("value").setDescription("Channel ID, Role ID, or URL"))
            .addRoleOption(o => o.setName("role").setDescription("Role to whitelist"))
            .addChannelOption(o => o.setName("channel").setDescription("Channel to whitelist")))
        .addSubcommand(s =>
          s.setName("badwords")
            .setDescription("Manage bad words")
            .addStringOption(o => o.setName("action").setDescription("Action").setRequired(true).addChoices({ name: "Add", value: "add" }, { name: "Remove", value: "remove" }, { name: "List", value: "list" }))
            .addStringOption(o => o.setName("word").setDescription("Word to add/remove")))
        .addSubcommand(s =>
          s.setName("muterole")
            .setDescription("Set the mute role")
            .addRoleOption(o => o.setName("role").setDescription("Mute role").setRequired(true)))
        .addSubcommand(s =>
          s.setName("status")
            .setDescription("Show AutoMod status")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "automod");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "toggle") {
            const feature = interaction.options.getString("feature");
            const enabled = interaction.options.getBoolean("enabled");
            await setConfig(guildId, feature, enabled);
            return interaction.reply({ content: `✅ ${feature} ${enabled ? "enabled" : "disabled"}`, ephemeral: true });
          }

          if (sub === "config") {
            const feature = interaction.options.getString("feature");
            const action = interaction.options.getString("action");
            const maxMessages = interaction.options.getInteger("max_messages");
            const maxMentions = interaction.options.getInteger("max_mentions");
            const threshold = interaction.options.getNumber("threshold");
            const maxEmojis = interaction.options.getInteger("max_emojis");
            const maxRepeats = interaction.options.getInteger("max_repeats");
            const duration = interaction.options.getInteger("duration");
            const reason = interaction.options.getString("reason");
            const logChannel = interaction.options.getChannel("log_channel");

            const current = await getConfig(guildId, feature);
            const config = {
              ...current.config,
              ...(action && { action }),
              ...(maxMessages && { max_messages: maxMessages }),
              ...(maxMentions && { max_mentions: maxMentions }),
              ...(threshold && { threshold }),
              ...(maxEmojis && { max_emojis: maxEmojis }),
              ...(maxRepeats && { max_repeats: maxRepeats }),
              ...(duration && { duration: duration * 1000 }),
              ...(reason && { reason }),
              ...(logChannel && { log_channel: logChannel.id }),
            };
            await setConfig(guildId, feature, true, config);
            return interaction.reply({ content: `✅ ${feature} configured`, ephemeral: true });
          }

          if (sub === "whitelist") {
            const feature = interaction.options.getString("feature");
            const action = interaction.options.getString("action");
            const value = interaction.options.getString("value");
            const role = interaction.options.getRole("role");
            const channel = interaction.options.getChannel("channel");

            const target = value || role?.id || channel?.id;
            if (action !== "list" && !target) {
              return interaction.reply({ content: "❌ Provide a value, role, or channel", ephemeral: true });
            }

            if (action === "add") {
              await addToWhitelist(guildId, feature, target);
              return interaction.reply({ content: `✅ Added to ${feature} whitelist`, ephemeral: true });
            }
            if (action === "remove") {
              await removeFromWhitelist(guildId, feature, target);
              return interaction.reply({ content: `✅ Removed from ${feature} whitelist`, ephemeral: true });
            }
            if (action === "list") {
              const list = await getWhitelist(guildId, feature);
              return interaction.reply({ content: list.length ? `Whitelist:\n${list.map(v => `\`${v}\``).join("\n")}` : "Empty", ephemeral: true });
            }
          }

          if (sub === "badwords") {
            const action = interaction.options.getString("action");
            const word = interaction.options.getString("word");

            if (action === "add") {
              if (!word) return interaction.reply({ content: "❌ Provide a word", ephemeral: true });
              await addBadWord(guildId, word);
              return interaction.reply({ content: `✅ Added bad word: ${word}`, ephemeral: true });
            }
            if (action === "remove") {
              if (!word) return interaction.reply({ content: "❌ Provide a word", ephemeral: true });
              await removeBadWord(guildId, word);
              return interaction.reply({ content: `✅ Removed bad word: ${word}`, ephemeral: true });
            }
            if (action === "list") {
              const words = await getBadWords(guildId);
              return interaction.reply({ content: words.length ? `Bad words:\n${words.map(w => `\`${w}\``).join(", ")}` : "No bad words", ephemeral: true });
            }
          }

          if (sub === "muterole") {
            const role = interaction.options.getRole("role");
            await setMuteRole(guildId, role.id);
            return interaction.reply({ content: `✅ Mute role set to @${role.name}`, ephemeral: true });
          }

          if (sub === "status") {
            const embed = new EmbedBuilder().setTitle("AutoMod Status").setColor(0x5865F2);
            for (const f of features) {
              const cfg = await getConfig(guildId, f.name);
              embed.addFields({ name: f.name, value: `${cfg.enabled ? "🟢" : "🔴"} ${cfg.enabled ? "Enabled" : "Disabled"}`, inline: true });
            }
            const muteRole = await getMuteRole(guildId);
            embed.addFields({ name: "Mute Role", value: muteRole ? `<@&${muteRole}>` : "Not set", inline: true });
            return interaction.reply({ embeds: [embed], ephemeral: true });
          }
        } catch (e) {
          logger.error("AutoMod command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

function registerEvents(client) {
  client.on("messageCreate", async (msg) => {
    await checkMessage(msg);
  });

  client.on("messageUpdate", async (oldMsg, newMsg) => {
    if (newMsg.content !== oldMsg.content) {
      await checkMessage(newMsg);
    }
  });

  client.on("guildMemberUpdate", async (oldMember, newMember) => {
    if (oldMember.nickname !== newMember.nickname) {
      const fakeMsg = { ...newMember, content: newMember.nickname || "", guild: newMember.guild, author: newMember.user, member: newMember, channel: { id: "nickname" } };
      await checkMessage(fakeMsg);
    }
  });
}

module.exports = { id: "automod", onLoad, getSlashCommands, registerEvents };