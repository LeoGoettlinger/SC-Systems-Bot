const { SlashCommandBuilder, PermissionFlagsBits, AttachmentBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { getDb } = require("../../core/database");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { xpForLevel } = require("../../core/messageTracking");
const { renderRankCard } = require("../../core/rankCard");
const logger = require("../../core/logger");

const VOICE_XP_INTERVAL = 60000;
const VOICE_XP_AMOUNT = 15;
const MESSAGE_XP_MIN = 15;
const MESSAGE_XP_MAX = 25;
const MESSAGE_COOLDOWN = 60000;

const voiceXPTimers = new Map();
const messageXPCooldowns = new Map();

async function applyLevelRoles(member, newLevel, oldLevel = 0) {
  const config = configManager.getModuleConfig(member.guild.id, "leveling");
  const levelRoles = config.level_roles || {};

  for (const [lvl, roleId] of Object.entries(levelRoles)) {
    const level = parseInt(lvl, 10);
    if (newLevel >= level && oldLevel < level) {
      try {
        await member.roles.add(roleId, `Level ${level} reward`);
        logger.info("Level role granted", { guildId: member.guild.id, userId: member.id, level, roleId });
      } catch (e) {
        logger.warn("Failed to grant level role", { err: e.message });
      }
    }
  }

  const removalRoles = config.level_role_removal || {};
  for (const [lvl, roleId] of Object.entries(removalRoles)) {
    const level = parseInt(lvl, 10);
    if (oldLevel >= level && newLevel < level) {
      try {
        await member.roles.remove(roleId, `Level dropped below ${level}`);
      } catch (e) {
        logger.warn("Failed to remove level role", { err: e.message });
      }
    }
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("level")
        .setDescription("Leveling system with voice XP, role rewards & leaderboards")
        .addSubcommand(s => s.setName("rank").setDescription("Show your rank").addUserOption(o => o.setName("user").setDescription("User to check")))
        .addSubcommand(s => s.setName("card").setDescription("Show rank card").addUserOption(o => o.setName("user").setDescription("User to check")))
        .addSubcommand(s => s.setName("leaderboard").setDescription("Show server leaderboard").addIntegerOption(o => o.setName("page").setDescription("Page number").setMinValue(1)))
        .addSubcommand(s => s.setName("profile").setDescription("Show detailed profile").addUserOption(o => o.setName("user").setDescription("User to check")))
        .addSubcommand(s =>
          s.setName("setrole")
            .setDescription("Set role reward for level (admin)")
            .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
            .addIntegerOption(o => o.setName("level").setRequired(true).setMinValue(1))
            .addRoleOption(o => o.setName("role").setRequired(true)))
        .addSubcommand(s =>
          s.setName("removerole")
            .setDescription("Remove role reward (admin)")
            .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
            .addIntegerOption(o => o.setName("level").setRequired(true).setMinValue(1)))
        .addSubcommand(s =>
          s.setName("setremoval")
            .setDescription("Set role to remove when dropping below level (admin)")
            .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
            .addIntegerOption(o => o.setName("level").setRequired(true).setMinValue(1))
            .addRoleOption(o => o.setName("role").setRequired(true)))
        .addSubcommand(s =>
          s.setName("config")
            .setDescription("Configure leveling (admin)")
            .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
            .addBooleanOption(o => o.setName("voice_xp").setDescription("Enable voice XP"))
            .addIntegerOption(o => o.setName("voice_xp_amount").setDescription("XP per minute in voice").setMinValue(1).setMaxValue(100))
            .addIntegerOption(o => o.setName("message_xp_min").setDescription("Min XP per message").setMinValue(1).setMaxValue(100))
            .addIntegerOption(o => o.setName("message_xp_max").setDescription("Max XP per message").setMinValue(1).setMaxValue(100))
            .addIntegerOption(o => o.setName("message_cooldown").setDescription("Cooldown in seconds").setMinValue(10).setMaxValue(300))
            .addStringOption(o => o.setName("xp_formula").setDescription("Custom XP formula: 'standard', 'exponential', 'linear'"))
            .addChannelOption(o => o.setName("levelup_channel").setDescription("Channel for level up announcements"))
            .addBooleanOption(o => o.setName("levelup_dm").setDescription("DM user on level up"))
            .addBooleanOption(o => o.setName("levelup_embed").setDescription("Use embed for level up"))
            .addStringOption(o => o.setName("levelup_message").setDescription("Custom level up message (use {user}, {level}, {server})")))
        .addSubcommand(s => s.setName("reset").setDescription("Reset user data (admin)").setDefaultMemberPermissions(PermissionFlagsBits.Administrator).addUserOption(o => o.setName("user").setRequired(true)))
        .addSubcommand(s => s.setName("setxp").setDescription("Set user XP (admin)").setDefaultMemberPermissions(PermissionFlagsBits.Administrator).addUserOption(o => o.setName("user").setRequired(true)).addIntegerOption(o => o.setName("xp").setRequired(true).setMinValue(0)))
        .addSubcommand(s => s.setName("setlevel").setDescription("Set user level (admin)").setDefaultMemberPermissions(PermissionFlagsBits.Administrator).addUserOption(o => o.setName("user").setRequired(true)).addIntegerOption(o => o.setName("level").setRequired(true).setMinValue(0)))
        .addSubcommand(s => s.setName("top").setDescription("Show top users by voice time").addIntegerOption(o => o.setName("limit").setDescription("Limit").setMinValue(1).setMaxValue(50))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "leveling");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();
        const db = getDb();
        const guildId = interaction.guildId;

        if (sub === "setrole") {
          const level = interaction.options.getInteger("level");
          const role = interaction.options.getRole("role");
          const sc = configManager.getServerConfig(guildId);
          sc.modules = sc.modules || {};
          sc.modules.leveling = sc.modules.leveling || { config: { level_roles: {} } };
          sc.modules.leveling.config.level_roles = sc.modules.leveling.config.level_roles || {};
          sc.modules.leveling.config.level_roles[level] = role.id;
          configManager.saveServerConfig(guildId, sc);
          return interaction.reply({ content: `✅ Level ${level} → ${role}`, ephemeral: true });
        }

        if (sub === "removerole") {
          const level = interaction.options.getInteger("level");
          const sc = configManager.getServerConfig(guildId);
          if (sc.modules?.leveling?.config?.level_roles?.[level]) {
            delete sc.modules.leveling.config.level_roles[level];
            configManager.saveServerConfig(guildId, sc);
            return interaction.reply({ content: `✅ Removed level ${level} role`, ephemeral: true });
          }
          return interaction.reply({ content: "❌ No role set for that level", ephemeral: true });
        }

        if (sub === "setremoval") {
          const level = interaction.options.getInteger("level");
          const role = interaction.options.getRole("role");
          const sc = configManager.getServerConfig(guildId);
          sc.modules = sc.modules || {};
          sc.modules.leveling = sc.modules.leveling || { config: { level_role_removal: {} } };
          sc.modules.leveling.config.level_role_removal = sc.modules.leveling.config.level_role_removal || {};
          sc.modules.leveling.config.level_role_removal[level] = role.id;
          configManager.saveServerConfig(guildId, sc);
          return interaction.reply({ content: `✅ Level ${level} drop → remove ${role}`, ephemeral: true });
        }

        if (sub === "config") {
          const sc = configManager.getServerConfig(guildId);
          sc.modules = sc.modules || {};
          sc.modules.leveling = sc.modules.leveling || { config: {} };
          const c = sc.modules.leveling.config;

          const voiceXp = interaction.options.getBoolean("voice_xp");
          const voiceXpAmount = interaction.options.getInteger("voice_xp_amount");
          const msgXpMin = interaction.options.getInteger("message_xp_min");
          const msgXpMax = interaction.options.getInteger("message_xp_max");
          const msgCooldown = interaction.options.getInteger("message_cooldown");
          const xpFormula = interaction.options.getString("xp_formula");
          const levelupChannel = interaction.options.getChannel("levelup_channel");
          const levelupDm = interaction.options.getBoolean("levelup_dm");
          const levelupEmbed = interaction.options.getBoolean("levelup_embed");
          const levelupMsg = interaction.options.getString("levelup_message");

          if (voiceXp !== null) c.voice_xp_enabled = voiceXp;
          if (voiceXpAmount) c.voice_xp_amount = voiceXpAmount;
          if (msgXpMin) c.message_xp_min = msgXpMin;
          if (msgXpMax) c.message_xp_max = msgXpMax;
          if (msgCooldown) c.message_cooldown = msgCooldown * 1000;
          if (xpFormula) c.xp_formula = xpFormula;
          if (levelupChannel) c.levelup_channel = levelupChannel.id;
          if (levelupDm !== null) c.levelup_dm = levelupDm;
          if (levelupEmbed !== null) c.levelup_embed = levelupEmbed;
          if (levelupMsg) c.levelup_message = levelupMsg;

          configManager.saveServerConfig(guildId, sc);
          return interaction.reply({ content: "✅ Leveling configured", ephemeral: true });
        }

        if (sub === "reset") {
          const user = interaction.options.getUser("user");
          db.prepare("DELETE FROM leveling WHERE guild_id=? AND user_id=?").run(guildId, user.id);
          db.prepare("DELETE FROM message_stats WHERE guild_id=? AND user_id=?").run(guildId, user.id);
          db.prepare("DELETE FROM voice_stats WHERE guild_id=? AND user_id=?").run(guildId, user.id);
          return interaction.reply({ content: `✅ Reset ${user}`, ephemeral: true });
        }

        if (sub === "setxp") {
          const user = interaction.options.getUser("user");
          const xp = interaction.options.getInteger("xp");
          db.prepare("INSERT INTO leveling (guild_id, user_id, xp, level, last_xp) VALUES (?, ?, ?, 0, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET xp = excluded.xp").run(guildId, user.id, xp, Date.now());
          return interaction.reply({ content: `✅ Set ${user} XP to ${xp}`, ephemeral: true });
        }

        if (sub === "setlevel") {
          const user = interaction.options.getUser("user");
          const level = interaction.options.getInteger("level");
          const xp = xpForLevel(level);
          db.prepare("INSERT INTO leveling (guild_id, user_id, xp, level, last_xp) VALUES (?, ?, ?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET xp = excluded.xp, level = excluded.level").run(guildId, user.id, xp, level, Date.now());
          return interaction.reply({ content: `✅ Set ${user} to level ${level}`, ephemeral: true });
        }

        if (sub === "top") {
          const limit = interaction.options.getInteger("limit") || 10;
          const rows = db.prepare("SELECT user_id, voice_time FROM voice_stats WHERE guild_id=? ORDER BY voice_time DESC LIMIT ?").all(guildId, limit);
          if (!rows.length) return interaction.reply({ content: "No voice data", ephemeral: true });
          const lines = rows.map((r, i) => `${i + 1}. <@${r.user_id}> - ${formatTime(r.voice_time)}`);
          return interaction.reply({ content: lines.join("\n"), ephemeral: true });
        }

        const targetUser = interaction.options.getUser("user") || interaction.user;
        const row = db.prepare("SELECT * FROM leveling WHERE guild_id=? AND user_id=?").get(guildId, targetUser.id) || { xp: 0, level: 0, last_xp: 0 };
        const msgStats = db.prepare("SELECT count FROM message_stats WHERE guild_id=? AND user_id=?").get(guildId, targetUser.id) || { count: 0 };
        const voiceStats = db.prepare("SELECT voice_time FROM voice_stats WHERE guild_id=? AND user_id=?").get(guildId, targetUser.id) || { voice_time: 0 };

        const rankRows = db.prepare("SELECT user_id, xp FROM leveling WHERE guild_id=? ORDER BY xp DESC").all(guildId);
        const rankIdx = rankRows.findIndex(r => r.user_id === targetUser.id);
        const rank = rankIdx >= 0 ? rankIdx + 1 : rankRows.length + 1;

        if (sub === "rank") {
          const nextLevelXp = xpForLevel(row.level + 1);
          const progress = row.xp / nextLevelXp * 100;
          const bar = createProgressBar(progress);
          return interaction.reply({
            content: `<@${targetUser.id}> – **Level ${row.level}** ${bar} ${row.xp}/${nextLevelXp} XP (#${rank})\n📝 Messages: ${msgStats.count.toLocaleString()} | 🎙 Voice: ${formatTime(voiceStats.voice_time)}`,
            ephemeral: true,
          });
        }

        if (sub === "card") {
          await interaction.deferReply();
          const buf = await renderRankCard({
            user: targetUser,
            level: row.level,
            xp: row.xp,
            rank,
            messages: msgStats.count,
            voiceTime: voiceStats.voice_time,
            nextLevelXp: xpForLevel(row.level + 1),
          });
          return interaction.editReply({ files: [new AttachmentBuilder(buf, { name: "rank.png" })] });
        }

        if (sub === "profile") {
          const nextLevelXp = xpForLevel(row.level + 1);
          const progress = row.xp / nextLevelXp * 100;
          const xpNeeded = nextLevelXp - row.xp;
          const msgsForLevel = Math.ceil(xpNeeded / ((c.message_xp_min + c.message_xp_max) / 2));
          const minutesForLevel = Math.ceil(xpNeeded / (c.voice_xp_amount || VOICE_XP_AMOUNT));

          const levelRoles = configManager.getModuleConfig(guildId, "leveling").level_roles || {};
          const nextRole = Object.entries(levelRoles)
            .map(([lvl, rid]) => ({ lvl: parseInt(lvl), role: rid }))
            .filter(r => r.lvl > row.level)
            .sort((a, b) => a.lvl - b.lvl)[0];

          const embed = new EmbedBuilder()
            .setTitle(`${targetUser.username}'s Profile`)
            .setThumbnail(targetUser.displayAvatarURL({ size: 256 }))
            .setColor(0x5865F2)
            .addFields(
              { name: "Level", value: `${row.level}`, inline: true },
              { name: "XP", value: `${row.xp.toLocaleString()} / ${nextLevelXp.toLocaleString()}`, inline: true },
              { name: "Rank", value: `#${rank} / ${rankRows.length}`, inline: true },
              { name: "Progress", value: `${progress.toFixed(1)}%`, inline: true },
              { name: "Messages", value: msgStats.count.toLocaleString(), inline: true },
              { name: "Voice Time", value: formatTime(voiceStats.voice_time), inline: true },
              { name: "XP to Next Level", value: `${xpNeeded.toLocaleString()} XP (~${msgsForLevel} msgs or ${minutesForLevel} min voice)`, inline: true },
            );

          if (nextRole) {
            embed.addFields({ name: "Next Role Reward", value: `Level ${nextRole.lvl} → <@&${nextRole.role}>`, inline: false });
          }

          const recentLevels = db.prepare("SELECT * FROM leveling WHERE guild_id=? AND user_id=? ORDER BY last_xp DESC LIMIT 5").all(guildId, targetUser.id);
          if (recentLevels.length > 1) {
            embed.addFields({ name: "Recent Activity", value: recentLevels.map(r => `L${r.level} (${r.xp} XP)`).join(" → "), inline: false });
          }

          return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        const lines = rankRows.slice(0, 15).map((r, i) => {
          const u = interaction.client.users.cache.get(r.user_id);
          return `${i + 1}. ${u ? u.tag : `User ${r.user_id}`} – L${db.prepare("SELECT level FROM leveling WHERE guild_id=? AND user_id=?").get(guildId, r.user_id)?.level || 0} (${r.xp.toLocaleString()} XP)`;
        });
        return interaction.reply({ content: lines.length ? lines.join("\n") : "No data.", ephemeral: true });
      },
    },
  ];
}

function createProgressBar(percent) {
  const filled = Math.floor(percent / 5);
  const empty = 20 - filled;
  return "█".repeat(filled) + "░".repeat(empty);
}

function formatTime(ms) {
  if (ms < 60000) return `${Math.floor(ms / 1000)}s`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)}m`;
  if (ms < 86400000) return `${Math.floor(ms / 3600000)}h ${Math.floor((ms % 3600000) / 60000)}m`;
  return `${Math.floor(ms / 86400000)}d ${Math.floor((ms % 86400000) / 3600000)}h`;
}

async function onMessage(message) {
  if (!message.guild || message.author.bot || message.webhookId) return;
  if (!message.member?.permissions.has("SendMessages")) return;

  const guildId = message.guild.id;
  const config = configManager.getModuleConfig(guildId, "leveling");
  if (!config.enabled) return;

  const userId = message.author.id;
  const now = Date.now();
  const lastMsg = messageXPCooldowns.get(`${guildId}:${userId}`) || 0;
  const cooldown = config.message_cooldown || MESSAGE_COOLDOWN;

  if (now - lastMsg < cooldown) return;
  messageXPCooldowns.set(`${guildId}:${userId}`, now);

  const minXp = config.message_xp_min || MESSAGE_XP_MIN;
  const maxXp = config.message_xp_max || MESSAGE_XP_MAX;
  const xpGain = Math.floor(Math.random() * (maxXp - minXp + 1)) + minXp;

  await addXp(guildId, userId, xpGain, message.member);
}

async function onVoiceStateUpdate(oldState, newState) {
  const guildId = newState.guild?.id || oldState.guild?.id;
  if (!guildId) return;

  const config = configManager.getModuleConfig(guildId, "leveling");
  if (!config.voice_xp_enabled) return;

  const userId = newState.member?.user?.id || oldState.member?.user?.id;
  if (!userId) return;

  const wasInVoice = oldState.channelId;
  const isInVoice = newState.channelId;
  const isMuted = newState.selfMute || newState.serverMute || newState.selfDeaf || newState.serverDeaf;
  const isAlone = newState.channel?.members?.size === 1;

  if (wasInVoice && !isInVoice) {
    stopVoiceXp(guildId, userId);
  } else if (!wasInVoice && isInVoice) {
    if (!isMuted && !isAlone) {
      startVoiceXp(guildId, userId, config);
    }
  } else if (isInVoice) {
    if (isMuted || isAlone) {
      stopVoiceXp(guildId, userId);
    } else if (!voiceXPTimers.has(`${guildId}:${userId}`)) {
      startVoiceXp(guildId, userId, config);
    }
  }
}

function startVoiceXp(guildId, userId, config) {
  const key = `${guildId}:${userId}`;
  if (voiceXPTimers.has(key)) return;

  const timer = setInterval(() => {
    addXp(guildId, userId, config.voice_xp_amount || VOICE_XP_AMOUNT, null, true);
    incrementVoiceTime(guildId, userId, VOICE_XP_INTERVAL);
  }, VOICE_XP_INTERVAL);

  voiceXPTimers.set(key, timer);
  timer.unref();
}

function stopVoiceXp(guildId, userId) {
  const key = `${guildId}:${userId}`;
  const timer = voiceXPTimers.get(key);
  if (timer) {
    clearInterval(timer);
    voiceXPTimers.delete(key);
  }
}

async function addXp(guildId, userId, amount, member = null, isVoice = false) {
  const db = getDb();
  const config = configManager.getModuleConfig(guildId, "leveling");
  const formula = config.xp_formula || "standard";

  const row = db.prepare("SELECT * FROM leveling WHERE guild_id=? AND user_id=?").get(guildId, userId) || { xp: 0, level: 0, last_xp: 0 };
  const oldXp = row.xp;
  const oldLevel = row.level;
  const newXp = oldXp + amount;
  const newLevel = calculateLevel(newXp, formula);

  db.prepare("INSERT INTO leveling (guild_id, user_id, xp, level, last_xp) VALUES (?, ?, ?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET xp = excluded.xp, level = excluded.level, last_xp = excluded.last_xp")
    .run(guildId, userId, newXp, newLevel, Date.now());

  if (newLevel > oldLevel) {
    await handleLevelUp(guildId, userId, newLevel, member);
  }
}

function calculateLevel(xp, formula = "standard") {
  switch (formula) {
    case "exponential":
      return Math.floor(Math.sqrt(xp / 50));
    case "linear":
      return Math.floor(xp / 1000);
    case "standard":
    default:
      let level = 0;
      let required = 0;
      while (required <= xp) {
        level++;
        required = 5 * level * level + 50 * level + 100;
      }
      return level - 1;
  }
}

async function handleLevelUp(guildId, userId, newLevel, member) {
  const config = configManager.getModuleConfig(guildId, "leveling");
  const client = member?.client || (globalThis.botClient);

  if (!client) return;

  const user = await client.users.fetch(userId).catch(() => null);
  if (!user) return;

  const guild = client.guilds.cache.get(guildId);
  if (!guild) return;

  if (member) {
    await applyLevelRoles(member, newLevel, newLevel - 1);
  } else {
    const mem = await guild.members.fetch(userId).catch(() => null);
    if (mem) await applyLevelRoles(mem, newLevel, newLevel - 1);
  }

  if (config.levelup_dm) {
    const msg = (config.levelup_message || "🎉 {user}, you reached level {level} in {server}!")
      .replace("{user}", user.toString())
      .replace("{level}", newLevel)
      .replace("{server}", guild.name);
    await user.send(msg).catch(() => {});
  }

  if (config.levelup_channel) {
    const channel = guild.channels.cache.get(config.levelup_channel);
    if (channel?.isTextBased()) {
      const msg = (config.levelup_message || "🎉 {user} reached level **{level}**!")
        .replace("{user}", user.toString())
        .replace("{level}", newLevel)
        .replace("{server}", guild.name);

      if (config.levelup_embed) {
        const embed = new EmbedBuilder()
          .setColor(0x57F287)
          .setTitle("Level Up!")
          .setDescription(msg)
          .setThumbnail(user.displayAvatarURL())
          .addFields({ name: "New Level", value: newLevel.toString(), inline: true });
        await channel.send({ embeds: [embed] }).catch(() => {});
      } else {
        await channel.send(msg).catch(() => {});
      }
    }
  }
}

function incrementVoiceTime(guildId, userId, ms) {
  const db = getDb();
  db.prepare("INSERT INTO voice_stats (guild_id, user_id, voice_time) VALUES (?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET voice_time = voice_time + excluded.voice_time")
    .run(guildId, userId, ms);
}

function registerEvents(client) {
  globalThis.botClient = client;

  client.on("messageCreate", async (msg) => {
    await onMessage(msg);
  });

  client.on("voiceStateUpdate", async (oldState, newState) => {
    await onVoiceStateUpdate(oldState, newState);
  });

  initDatabase();
}

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS voice_stats (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        voice_time INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (guild_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS levelup_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        level INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
  } catch (e) {
    logger.error("Failed to init leveling database", { err: e.message });
  }
}

module.exports = { id: "leveling", getSlashCommands, registerEvents, applyLevelRoles, addXp, calculateLevel };