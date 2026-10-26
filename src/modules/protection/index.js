const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_TABLE = "protection";

const joinTimestamps = new Map();
const channelDeleteTimestamps = new Map();
const roleDeleteTimestamps = new Map();
const botAddTimestamps = new Map();

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        module TEXT NOT NULL,
        config TEXT NOT NULL DEFAULT '{}',
        enabled INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(guild_id, module)
      );
      CREATE TABLE IF NOT EXISTS protection_verification (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        code TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        completed_at INTEGER,
        UNIQUE(guild_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS protection_approved_bots (
        guild_id TEXT NOT NULL,
        bot_id TEXT NOT NULL,
        added_by TEXT NOT NULL,
        added_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, bot_id)
      );
      CREATE TABLE IF NOT EXISTS protection_honeypot (
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, channel_id)
      );
      CREATE TABLE IF NOT EXISTS protection_raid_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        type TEXT NOT NULL,
        user_id TEXT,
        details TEXT,
        action_taken TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_prot_guild ON ${DB_TABLE} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_verif_guild ON protection_verification (guild_id);
    `);
  } catch (e) {
    logger.error("Failed to init protection database", { err: e.message });
  }
}

function getConfig(guildId, module) {
  const cfg = configManager.getModuleConfig(guildId, "protection");
  return cfg[module] || { enabled: false };
}

function setConfig(guildId, module, config, enabled) {
  const sc = configManager.getServerConfig(guildId);
  sc.modules = sc.modules || {};
  sc.modules.protection = sc.modules.protection || { config: {} };
  sc.modules.protection.config[module] = { ...config, enabled };
  configManager.saveServerConfig(guildId, sc);
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("protection")
        .setDescription("Server protection & anti-raid")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommandGroup(g =>
          g.setName("verification")
            .setDescription("Member verification system")
            .addSubcommand(s =>
              s.setName("setup")
                .setDescription("Configure verification")
                .addChannelOption(o => o.setName("channel").setDescription("Verification channel").setRequired(true).addChannelTypes(ChannelType.GuildText))
                .addRoleOption(o => o.setName("verified_role").setDescription("Role to give after verification").setRequired(true))
                .addStringOption(o => o.setName("type").setDescription("Verification type").addChoices(
                  { name: "Button Click", value: "button" },
                  { name: "Captcha (Math)", value: "captcha_math" },
                  { name: "Captcha (Image)", value: "captcha_image" },
                  { name: "Question", value: "question" }
                ))
                .addStringOption(o => o.setName("question").setDescription("Custom question (for question type)"))
                .addStringOption(o => o.setName("answer").setDescription("Expected answer (for question type)"))
                .addIntegerOption(o => o.setName("timeout").setDescription("Timeout (minutes)").setMinValue(1).setMaxValue(60).setRequired(false)))
            .addSubcommand(s => s.setName("disable").setDescription("Disable verification"))
            .addSubcommand(s => s.setName("config").setDescription("Show verification config"))
            .addSubcommand(s => s.setName("pending").setDescription("Show pending verifications"))
            .addSubcommand(s =>
              s.setName("approve")
                .setDescription("Manually approve user")
                .addUserOption(o => o.setName("user").setRequired(true)))
            .addSubcommand(s =>
              s.setName("deny")
                .setDescription("Deny verification")
                .addUserOption(o => o.setName("user").setRequired(true))
                .addStringOption(o => o.setName("reason").setDescription("Reason"))))
        .addSubcommandGroup(g =>
          g.setName("antiraid")
            .setDescription("Anti-raid protection")
            .addSubcommand(s =>
              s.setName("setup")
                .setDescription("Configure anti-raid")
                .addIntegerOption(o => o.setName("joins_per_minute").setDescription("Max joins/minute before raid mode").setMinValue(5).setMaxValue(100).setRequired(false))
                .addIntegerOption(o => o.setName("account_age").setDescription("Min account age (hours)").setMinValue(0).setMaxValue(720).setRequired(false))
                .addBooleanOption(o => o.setName("lockdown_on_raid").setDescription("Lockdown server on raid"))
                .addBooleanOption(o => o.setName("alert_staff").setDescription("Alert staff on raid"))
                .addChannelOption(o => o.setName("log_channel").setDescription("Log channel").addChannelTypes(ChannelType.GuildText)))
            .addSubcommand(s => s.setName("enable").setDescription("Enable anti-raid"))
            .addSubcommand(s => s.setName("disable").setDescription("Disable anti-raid"))
            .addSubcommand(s =>
              s.setName("lockdown")
                .setDescription("Manual lockdown")
                .addBooleanOption(o => o.setName("enable").setRequired(true))))
        .addSubcommandGroup(g =>
          g.setName("botapproval")
            .setDescription("Bot approval system")
            .addSubcommand(s =>
              s.setName("setup")
                .setDescription("Configure bot approval")
                .addBooleanOption(o => o.setName("enabled").setDescription("Enable bot approval").setRequired(true))
                .addChannelOption(o => o.setName("log_channel").setDescription("Log channel").addChannelTypes(ChannelType.GuildText))
                .addRoleOption(o => o.setName("bot_role").setDescription("Role for approved bots")))
            .addSubcommand(s =>
              s.setName("approve")
                .setDescription("Approve a bot")
                .addUserOption(o => o.setName("bot").setRequired(true)))
            .addSubcommand(s =>
              s.setName("deny")
                .setDescription("Deny/remove bot")
                .addUserOption(o => o.setName("bot").setRequired(true)))
            .addSubcommand(s => s.setName("list").setDescription("List approved bots")))
        .addSubcommandGroup(g =>
          g.setName("scam")
            .setDescription("Scam image/link protection")
            .addSubcommand(s =>
              s.setName("setup")
                .setDescription("Configure scam protection")
                .addBooleanOption(o => o.setName("enabled").setDescription("Enable").setRequired(true))
                .addBooleanOption(o => o.setName("delete_message").setDescription("Delete scam messages"))
                .addBooleanOption(o => o.setName("timeout_user").setDescription("Timeout user"))
                .addChannelOption(o => o.setName("log_channel").setDescription("Log channel"))
                .addStringOption(o => o.setName("whitelist_domains").setDescription("Whitelisted domains (comma separated)")))
            .addSubcommand(s => s.setName("disable").setDescription("Disable scam protection")))
        .addSubcommandGroup(g =>
          g.setName("honeypot")
            .setDescription("Honeypot trap channel")
            .addSubcommand(s =>
              s.setName("setup")
                .setDescription("Setup honeypot")
                .addChannelOption(o => o.setName("channel").setDescription("Honeypot channel (will be hidden)").setRequired(true).addChannelTypes(ChannelType.GuildText))
                .addBooleanOption(o => o.setName("ban_on_trigger").setDescription("Ban users who trigger"))
                .addBooleanOption(o => o.setName("timeout_on_trigger").setDescription("Timeout users who trigger"))
                .addChannelOption(o => o.setName("log_channel").setDescription("Log channel")))
            .addSubcommand(s => s.setName("disable").setDescription("Disable honeypot"))
            .addSubcommand(s => s.setName("triggered").setDescription("Show triggered users")))
        .addSubcommandGroup(g =>
          g.setName("alt")
            .setDescription("Alt account detection")
            .addSubcommand(s =>
              s.setName("setup")
                .setDescription("Configure alt detection")
                .addBooleanOption(o => o.setName("enabled").setDescription("Enable").setRequired(true))
                .addIntegerOption(o => o.setName("threshold").setDescription("Similarity threshold (0-100)").setMinValue(50).setMaxValue(100).setRequired(false))
                .addChannelOption(o => o.setName("log_channel").setDescription("Log channel"))
                .addStringOption(o => o.setName("action").setDescription("Action").addChoices(
                  { name: "Log Only", value: "log" },
                  { name: "Timeout", value: "timeout" },
                  { name: "Kick", value: "kick" },
                  { name: "Ban", value: "ban" }
                )))
            .addSubcommand(s => s.setName("disable").setDescription("Disable alt detection")))
        .addSubcommand(s =>
          s.setName("status")
            .setDescription("Show all protection status")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "protection");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
          return interaction.reply({ content: "❌ Need Administrator permission", ephemeral: true });
        }

        const subGroup = interaction.options.getSubcommandGroup();
        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (subGroup === "verification") {
            if (sub === "setup") {
              const channel = interaction.options.getChannel("channel");
              const verifiedRole = interaction.options.getRole("verified_role");
              const type = interaction.options.getString("type") || "button";
              const question = interaction.options.getString("question");
              const answer = interaction.options.getString("answer");
              const timeout = (interaction.options.getInteger("timeout") || 10) * 60 * 1000;

              setConfig(guildId, "verification", {
                channel_id: channel.id,
                verified_role_id: verifiedRole.id,
                type,
                question,
                answer: answer?.toLowerCase(),
                timeout,
              }, true);

              return interaction.reply({ content: `✅ Verification configured in ${channel} (${type})`, ephemeral: true });
            }
            if (sub === "disable") {
              setConfig(guildId, "verification", {}, false);
              return interaction.reply({ content: "✅ Verification disabled", ephemeral: true });
            }
            if (sub === "config") {
              const cfg = getConfig(guildId, "verification");
              const ch = interaction.guild.channels.cache.get(cfg.channel_id);
              const role = interaction.guild.roles.cache.get(cfg.verified_role_id);
              const embed = new EmbedBuilder()
                .setTitle("Verification Config")
                .setColor(cfg.enabled ? "#57F287" : "#ED4245")
                .addFields(
                  { name: "Status", value: cfg.enabled ? "🟢 Enabled" : "🔴 Disabled", inline: true },
                  { name: "Channel", value: ch ? `<#${cfg.channel_id}>` : "Not set", inline: true },
                  { name: "Verified Role", value: role ? `<@&${cfg.verified_role_id}>` : "Not set", inline: true },
                  { name: "Type", value: cfg.type || "button", inline: true },
                  { name: "Timeout", value: cfg.timeout ? `${cfg.timeout / 60000}min` : "10min", inline: true },
                );
              if (cfg.question) embed.addFields({ name: "Question", value: cfg.question, inline: false });
              return interaction.reply({ embeds: [embed], ephemeral: true });
            }
            if (sub === "pending") {
              const pending = getDb().prepare(`SELECT * FROM protection_verification WHERE guild_id = ? AND status = 'pending'`).all(guildId);
              if (!pending.length) return interaction.reply({ content: "No pending verifications", ephemeral: true });
              const lines = pending.map(p => `<@${p.user_id}> - <t:${Math.floor(p.created_at / 1000)}:R> (attempts: ${p.attempts})`);
              return interaction.reply({ content: lines.join("\n"), ephemeral: true });
            }
            if (sub === "approve") {
              const user = interaction.options.getUser("user");
              await approveVerification(guildId, user.id);
              return interaction.reply({ content: `✅ Approved ${user}`, ephemeral: true });
            }
            if (sub === "deny") {
              const user = interaction.options.getUser("user");
              const reason = interaction.options.getString("reason") || "Failed verification";
              await denyVerification(guildId, user.id, reason);
              return interaction.reply({ content: `✅ Denied ${user}: ${reason}`, ephemeral: true });
            }
          }

          if (subGroup === "antiraid") {
            if (sub === "setup") {
              const joinsPerMinute = interaction.options.getInteger("joins_per_minute") || 10;
              const accountAge = (interaction.options.getInteger("account_age") || 24) * 3600000;
              const lockdown = interaction.options.getBoolean("lockdown_on_raid") || false;
              const alert = interaction.options.getBoolean("alert_staff") || true;
              const logChannel = interaction.options.getChannel("log_channel")?.id;

              setConfig(guildId, "antiraid", {
                joins_per_minute: joinsPerMinute,
                account_age: accountAge,
                lockdown_on_raid: lockdown,
                alert_staff: alert,
                log_channel: logChannel,
                raid_mode: false,
              }, true);

              return interaction.reply({ content: `✅ Anti-raid configured (${joinsPerMinute} joins/min threshold)`, ephemeral: true });
            }
            if (sub === "enable") {
              const cfg = getConfig(guildId, "antiraid");
              setConfig(guildId, "antiraid", { ...cfg }, true);
              return interaction.reply({ content: "✅ Anti-raid enabled", ephemeral: true });
            }
            if (sub === "disable") {
              setConfig(guildId, "antiraid", { raid_mode: false }, false);
              return interaction.reply({ content: "✅ Anti-raid disabled", ephemeral: true });
            }
            if (sub === "lockdown") {
              const enable = interaction.options.getBoolean("enable");
              const cfg = getConfig(guildId, "antiraid");
              setConfig(guildId, "antiraid", { ...cfg, raid_mode: enable }, true);
              if (enable) {
                await lockdownServer(interaction.guild);
              } else {
                await unlockServer(interaction.guild);
              }
              return interaction.reply({ content: enable ? "🔒 Server locked down" : "🔓 Lockdown lifted", ephemeral: true });
            }
          }

          if (subGroup === "botapproval") {
            if (sub === "setup") {
              const enabled = interaction.options.getBoolean("enabled");
              const logChannel = interaction.options.getChannel("log_channel")?.id;
              const botRole = interaction.options.getRole("bot_role")?.id;

              setConfig(guildId, "botapproval", { enabled, log_channel: logChannel, bot_role_id: botRole }, enabled);
              return interaction.reply({ content: `✅ Bot approval ${enabled ? "enabled" : "disabled"}`, ephemeral: true });
            }
            if (sub === "approve") {
              const bot = interaction.options.getUser("bot");
              if (!bot.bot) return interaction.reply({ content: "❌ Not a bot", ephemeral: true });
              getDb().prepare(`INSERT OR REPLACE INTO protection_approved_bots (guild_id, bot_id, added_by, added_at) VALUES (?, ?, ?, ?)`).run(guildId, bot.id, interaction.user.id, Date.now());
              const cfg = getConfig(guildId, "botapproval");
              if (cfg.bot_role_id) {
                const member = await interaction.guild.members.fetch(bot.id).catch(() => null);
                await member?.roles.add(cfg.bot_role_id, "Bot approved").catch(() => {});
              }
              return interaction.reply({ content: `✅ Approved bot ${bot.tag}`, ephemeral: true });
            }
            if (sub === "deny") {
              const bot = interaction.options.getUser("bot");
              getDb().prepare(`DELETE FROM protection_approved_bots WHERE guild_id = ? AND bot_id = ?`).run(guildId, bot.id);
              await interaction.guild.members.ban(bot.id, { reason: "Bot not approved", deleteMessageSeconds: 0 }).catch(() => {});
              return interaction.reply({ content: `✅ Denied & banned ${bot.tag}`, ephemeral: true });
            }
            if (sub === "list") {
              const bots = getDb().prepare(`SELECT * FROM protection_approved_bots WHERE guild_id = ?`).all(guildId);
              if (!bots.length) return interaction.reply({ content: "No approved bots", ephemeral: true });
              const lines = bots.map(b => `<@${b.bot_id}> - added by <@${b.added_by}> <t:${Math.floor(b.added_at / 1000)}:R>`);
              return interaction.reply({ content: lines.join("\n"), ephemeral: true });
            }
          }

          if (subGroup === "scam") {
            if (sub === "setup") {
              const enabled = interaction.options.getBoolean("enabled");
              const deleteMsg = interaction.options.getBoolean("delete_message") || true;
              const timeout = interaction.options.getBoolean("timeout_user") || false;
              const logChannel = interaction.options.getChannel("log_channel")?.id;
              const whitelist = interaction.options.getString("whitelist_domains") || "";

              setConfig(guildId, "scam", {
                enabled,
                delete_message: deleteMsg,
                timeout_user: timeout,
                log_channel: logChannel,
                whitelist_domains: whitelist.split(",").map(d => d.trim()).filter(Boolean),
              }, enabled);
              return interaction.reply({ content: `✅ Scam protection ${enabled ? "enabled" : "disabled"}`, ephemeral: true });
            }
            if (sub === "disable") {
              setConfig(guildId, "scam", {}, false);
              return interaction.reply({ content: "✅ Scam protection disabled", ephemeral: true });
            }
          }

          if (subGroup === "honeypot") {
            if (sub === "setup") {
              const channel = interaction.options.getChannel("channel");
              const ban = interaction.options.getBoolean("ban_on_trigger") || false;
              const timeout = interaction.options.getBoolean("timeout_on_trigger") || true;
              const logChannel = interaction.options.getChannel("log_channel")?.id;

              await channel.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: false }).catch(() => {});

              getDb().prepare(`INSERT OR REPLACE INTO protection_honeypot (guild_id, channel_id, created_at) VALUES (?, ?, ?)`).run(guildId, channel.id, Date.now());

              setConfig(guildId, "honeypot", {
                channel_id: channel.id,
                ban_on_trigger: ban,
                timeout_on_trigger: timeout,
                log_channel: logChannel,
              }, true);

              return interaction.reply({ content: `✅ Honeypot set up in ${channel}`, ephemeral: true });
            }
            if (sub === "disable") {
              setConfig(guildId, "honeypot", {}, false);
              return interaction.reply({ content: "✅ Honeypot disabled", ephemeral: true });
            }
            if (sub === "triggered") {
              const logs = getDb().prepare(`SELECT * FROM protection_raid_log WHERE guild_id = ? AND type = 'honeypot' ORDER BY created_at DESC LIMIT 20`).all(guildId);
              if (!logs.length) return interaction.reply({ content: "No honeypot triggers", ephemeral: true });
              const lines = logs.map(l => `<@${l.user_id}> - ${l.action_taken} - <t:${Math.floor(l.created_at / 1000)}:R>`);
              return interaction.reply({ content: lines.join("\n"), ephemeral: true });
            }
          }

          if (subGroup === "alt") {
            if (sub === "setup") {
              const enabled = interaction.options.getBoolean("enabled");
              const threshold = interaction.options.getInteger("threshold") || 80;
              const logChannel = interaction.options.getChannel("log_channel")?.id;
              const action = interaction.options.getString("action") || "log";

              setConfig(guildId, "alt", { enabled, threshold, log_channel: logChannel, action }, enabled);
              return interaction.reply({ content: `✅ Alt detection ${enabled ? "enabled" : "disabled"}`, ephemeral: true });
            }
            if (sub === "disable") {
              setConfig(guildId, "alt", {}, false);
              return interaction.reply({ content: "✅ Alt detection disabled", ephemeral: true });
            }
          }

          if (sub === "status") {
            const modules = ["verification", "antiraid", "botapproval", "scam", "honeypot", "alt"];
            const embed = new EmbedBuilder().setTitle("Protection Status").setColor("#5865F2");

            for (const mod of modules) {
              const cfg = getConfig(guildId, mod);
              embed.addFields({ name: mod.charAt(0).toUpperCase() + mod.slice(1), value: cfg.enabled ? "🟢 Enabled" : "🔴 Disabled", inline: true });
            }

            return interaction.reply({ embeds: [embed], ephemeral: true });
          }
        } catch (e) {
          logger.error("Protection command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

async function approveVerification(guildId, userId) {
  const cfg = getConfig(guildId, "verification");
  if (!cfg.enabled || !cfg.verified_role_id) return;

  const guild = globalThis.botClient?.guilds.cache.get(guildId);
  const member = await guild?.members.fetch(userId).catch(() => null);
  if (member) {
    await member.roles.add(cfg.verified_role_id, "Verification approved").catch(() => {});
  }

  getDb().prepare(`UPDATE protection_verification SET status = 'approved', completed_at = ? WHERE guild_id = ? AND user_id = ?`).run(Date.now(), guildId, userId);
}

async function denyVerification(guildId, userId, reason) {
  const guild = globalThis.botClient?.guilds.cache.get(guildId);
  const member = await guild?.members.fetch(userId).catch(() => null);
  if (member) {
    await member.kick(`Verification denied: ${reason}`).catch(() => {});
  }
  getDb().prepare(`UPDATE protection_verification SET status = 'denied', completed_at = ? WHERE guild_id = ? AND user_id = ?`).run(Date.now(), guildId, userId);
}

async function lockdownServer(guild) {
  const everyoneRole = guild.roles.everyone;
  const channels = guild.channels.cache.filter(c => c.isTextBased() || c.isVoiceBased());
  for (const [, channel] of channels) {
    try {
      await channel.permissionOverwrites.edit(everyoneRole, { SendMessages: false, Connect: false, CreatePublicThreads: false }, "Raid lockdown");
    } catch {}
  }
}

async function unlockServer(guild) {
  const everyoneRole = guild.roles.everyone;
  const channels = guild.channels.cache.filter(c => c.isTextBased() || c.isVoiceBased());
  for (const [, channel] of channels) {
    try {
      await channel.permissionOverwrites.delete(everyoneRole, "Raid lockdown lifted");
    } catch {}
  }
}

function logRaidAction(guildId, type, userId, details, action) {
  getDb().prepare(`INSERT INTO protection_raid_log (guild_id, type, user_id, details, action_taken, created_at) VALUES (?, ?, ?, ?, ?, ?)`).run(guildId, type, userId, details, action, Date.now());
}

function registerEvents(client) {
  initDatabase();
  globalThis.botClient = client;

  client.on("guildMemberAdd", async (member) => {
    const guildId = member.guild.id;

    const verif = getConfig(guildId, "verification");
    if (verif.enabled && verif.verified_role_id) {
      if (!member.roles.cache.has(verif.verified_role_id)) {
        getDb().prepare(`INSERT OR IGNORE INTO protection_verification (guild_id, user_id, status, created_at) VALUES (?, ?, 'pending', ?)`).run(guildId, member.id, Date.now());

        if (verif.type === "button") {
          const channel = member.guild.channels.cache.get(verif.channel_id);
          if (channel) {
            const row = new ActionRowBuilder().addComponents(
              new ButtonBuilder().setCustomId(`verify_${member.id}`).setLabel("Verify").setStyle(ButtonStyle.Success).setEmoji("✅")
            );
            await channel.send({ content: `<@${member.id}> Please verify by clicking the button below.`, components: [row] }).catch(() => {});
            setTimeout(() => {
              const v = getDb().prepare(`SELECT status FROM protection_verification WHERE guild_id = ? AND user_id = ?`).get(guildId, member.id);
              if (v?.status === "pending") {
                member.kick("Verification timed out").catch(() => {});
                getDb().prepare(`UPDATE protection_verification SET status = 'timeout' WHERE guild_id = ? AND user_id = ?`).run(guildId, member.id);
              }
            }, verif.timeout || 600000);
          }
        }
      }
    }

    const antiRaid = getConfig(guildId, "antiraid");
    if (antiRaid.enabled) {
      const now = Date.now();
      const timestamps = joinTimestamps.get(guildId) || [];
      timestamps.push(now);
      const recent = timestamps.filter(t => now - t < 60000);
      joinTimestamps.set(guildId, recent);

      if (recent.length >= (antiRaid.joins_per_minute || 10)) {
        if (!antiRaid.raid_mode) {
          const cfg = { ...antiRaid, raid_mode: true };
          setConfig(guildId, "antiraid", cfg, true);

          if (antiRaid.lockdown_on_raid) {
            await lockdownServer(member.guild);
          }

          if (antiRaid.alert_staff && antiRaid.log_channel) {
            const logCh = member.guild.channels.cache.get(antiRaid.log_channel);
            const embed = new EmbedBuilder().setTitle("🚨 RAID DETECTED").setColor("#ED4245").setDescription(`${recent.length} joins in 1 minute! ${antiRaid.lockdown_on_raid ? "Server locked down." : ""}`).setTimestamp();
            await logCh?.send({ embeds: [embed] }).catch(() => {});
          }

          logRaidAction(guildId, "raid_detected", null, `${recent.length} joins/min`, antiRaid.lockdown_on_raid ? "lockdown" : "alert");
        }
      }

      const accountAge = now - member.user.createdTimestamp;
      if (accountAge < (antiRaid.account_age || 86400000)) {
        await member.kick(`Account too new (${Math.floor(accountAge / 3600000)}h)`).catch(() => {});
        logRaidAction(guildId, "new_account", member.id, `Account age: ${Math.floor(accountAge / 3600000)}h`, "kick");
      }
    }

    const alt = getConfig(guildId, "alt");
    if (alt.enabled) {
      const existing = await member.guild.members.fetch({ query: member.user.username, limit: 10 });
      const similar = existing.filter(m => m.id !== member.id && similarity(m.user.username, member.user.username) >= (alt.threshold || 80) / 100);
      if (similar.size > 0) {
        const action = alt.action || "log";
        if (action !== "log") {
          if (action === "timeout") await member.timeout(3600000, "Alt account detected").catch(() => {});
          else if (action === "kick") await member.kick("Alt account detected").catch(() => {});
          else if (action === "ban") await member.ban({ reason: "Alt account detected" }).catch(() => {});
        }
        logRaidAction(guildId, "alt_detected", member.id, `Similar to: ${similar.map(m => m.user.tag).join(", ")}`, action);
        if (alt.log_channel) {
          const ch = member.guild.channels.cache.get(alt.log_channel);
          await ch?.send({ content: `🔍 Alt detected: ${member} similar to ${similar.map(m => m.user.tag).join(", ")}` }).catch(() => {});
        }
      }
    });

  client.on("guildMemberRemove", (member) => {
    const timestamps = joinTimestamps.get(member.guild.id) || [];
    const filtered = timestamps.filter(t => Date.now() - t < 60000);
    joinTimestamps.set(member.guild.id, filtered);
  });

  client.on("guildMemberUpdate", async (oldMember, newMember) => {
    const botApproval = getConfig(newMember.guild.id, "botapproval");
    if (botApproval.enabled && newMember.user.bot && !oldMember.user.bot) {
      const approved = getDb().prepare(`SELECT 1 FROM protection_approved_bots WHERE guild_id = ? AND bot_id = ?`).get(newMember.guild.id, newMember.user.id);
      if (!approved) {
        await newMember.ban({ reason: "Unapproved bot", deleteMessageSeconds: 0 }).catch(() => {});
        logRaidAction(newMember.guild.id, "unapproved_bot", newMember.user.id, `Bot ${newMember.user.tag} joined`, "ban");
      }
    }
  });

  client.on("guildBanAdd", async (ban) => {
    const antiRaid = getConfig(ban.guild.id, "antiraid");
    if (antiRaid.enabled && antiRaid.raid_mode) {
      const timestamps = channelDeleteTimestamps.get(ban.guild.id) || [];
      timestamps.push(Date.now());
      channelDeleteTimestamps.set(ban.guild.id, timestamps.filter(t => Date.now() - t < 60000));
    }
  });

  client.on("channelDelete", async (channel) => {
    if (!channel.guild) return;
    const antiRaid = getConfig(channel.guild.id, "antiraid");
    if (antiRaid.enabled) {
      const timestamps = channelDeleteTimestamps.get(channel.guild.id) || [];
      timestamps.push(Date.now());
      const recent = timestamps.filter(t => Date.now() - t < 60000);
      channelDeleteTimestamps.set(channel.guild.id, recent);

      if (recent.length >= 5) {
        logRaidAction(channel.guild.id, "mass_channel_delete", null, `${recent.length} channels deleted in 1 min`, "alert");
        if (antiRaid.log_channel) {
          const ch = channel.guild.channels.cache.get(antiRaid.log_channel);
          await ch?.send({ content: `🚨 Mass channel deletion detected (${recent.length} in 1min)` }).catch(() => {});
        }
      }
    }
  });

  client.on("roleDelete", async (role) => {
    const antiRaid = getConfig(role.guild.id, "antiraid");
    if (antiRaid.enabled) {
      const timestamps = roleDeleteTimestamps.get(role.guild.id) || [];
      timestamps.push(Date.now());
      const recent = timestamps.filter(t => Date.now() - t < 60000);
      roleDeleteTimestamps.set(role.guild.id, recent);

      if (recent.length >= 3) {
        logRaidAction(role.guild.id, "mass_role_delete", null, `${recent.length} roles deleted in 1 min`, "alert");
      }
    }
  });

  client.on("messageCreate", async (msg) => {
    if (!msg.guild || msg.author.bot) return;

    const scam = getConfig(msg.guild.id, "scam");
    if (scam.enabled) {
      const scamPatterns = [
        /discord\.gg\/[a-zA-Z0-9]+/gi,
        /free\s+(nitro|gift|steam|robux)/gi,
        /click\s+here\s+to\s+(claim|get|win)/gi,
        /verify\s+your\s+account/gi,
        /steamcommunity\.com\/gift/gi,
      ];

      for (const pattern of scamPatterns) {
        if (pattern.test(msg.content)) {
          const whitelist = scam.whitelist_domains || [];
          const whitelisted = whitelist.some(d => msg.content.includes(d));
          if (!whitelisted) {
            if (scam.delete_message) await msg.delete().catch(() => {});
            if (scam.timeout_user) await msg.member?.timeout(300000, "Scam link detected").catch(() => {});
            logRaidAction(msg.guild.id, "scam_detected", msg.author.id, `Matched: ${pattern.source}`, scam.timeout_user ? "timeout" : "delete");
            if (scam.log_channel) {
              const ch = msg.guild.channels.cache.get(scam.log_channel);
              await ch?.send({ content: `🛡️ Scam detected from ${msg.author}: ${msg.content.substring(0, 200)}` }).catch(() => {});
            }
            break;
          }
        }
      }
    }

    const honeypot = getConfig(msg.guild.id, "honeypot");
    if (honeypot.enabled && honeypot.channel_id === msg.channel.id) {
      if (scam?.ban_on_trigger) {
        await msg.member?.ban({ reason: "Honeypot triggered" }).catch(() => {});
        logRaidAction(msg.guild.id, "honeypot", msg.author.id, "Posted in honeypot channel", "ban");
      } else if (scam?.timeout_on_trigger) {
        await msg.member?.timeout(3600000, "Honeypot triggered").catch(() => {});
        logRaidAction(msg.guild.id, "honeypot", msg.author.id, "Posted in honeypot channel", "timeout");
      }
      if (honeypot.log_channel) {
        const ch = msg.guild.channels.cache.get(honeypot.log_channel);
        await ch?.send({ content: `🍯 Honeypot triggered by ${msg.author} in ${msg.channel}` }).catch(() => {});
      }
    }
  });

  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isButton()) return;
    if (!interaction.customId.startsWith("verify_")) return;

    const targetUserId = interaction.customId.replace("verify_", "");
    if (interaction.user.id !== targetUserId) {
      return interaction.reply({ content: "❌ This isn't for you", ephemeral: true });
    }

    const guildId = interaction.guildId;
    const verif = getConfig(guildId, "verification");
    if (!verif.enabled) return interaction.reply({ content: "❌ Verification not configured", ephemeral: true });

    const verification = getDb().prepare(`SELECT * FROM protection_verification WHERE guild_id = ? AND user_id = ?`).get(guildId, targetUserId);
    if (!verification || verification.status !== "pending") {
      return interaction.reply({ content: "❌ No pending verification", ephemeral: true });
    }

    if (verif.type === "button") {
      await approveVerification(guildId, targetUserId);
      return interaction.reply({ content: "✅ Verified! Welcome to the server.", ephemeral: true });
    }

    if (verif.type === "question") {
      const modal = new ModalBuilder()
        .setCustomId(`verify_question_${targetUserId}`)
        .setTitle("Verification Question")
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId("answer").setLabel(verif.question || "Answer the question").setStyle(TextInputStyle.Short).setRequired(true)
          )
        );
      return interaction.showModal(modal);
    }
  });

  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isModalSubmit()) return;
    if (!interaction.customId.startsWith("verify_question_")) return;

    const targetUserId = interaction.customId.replace("verify_question_", "");
    if (interaction.user.id !== targetUserId) {
      return interaction.reply({ content: "❌ Not for you", ephemeral: true });
    }

    const answer = interaction.fields.getTextInputValue("answer").toLowerCase().trim();
    const verif = getConfig(interaction.guildId, "verification");
    const expected = (verif.answer || "").toLowerCase().trim();

    if (answer === expected) {
      await approveVerification(interaction.guildId, targetUserId);
      return interaction.reply({ content: "✅ Correct! Verified.", ephemeral: true });
    } else {
      const v = getDb().prepare(`SELECT attempts FROM protection_verification WHERE guild_id = ? AND user_id = ?`).get(interaction.guildId, targetUserId);
      const newAttempts = (v?.attempts || 0) + 1;
      getDb().prepare(`UPDATE protection_verification SET attempts = ? WHERE guild_id = ? AND user_id = ?`).run(newAttempts, interaction.guildId, targetUserId);

      if (newAttempts >= 3) {
        await denyVerification(interaction.guildId, targetUserId, "Too many failed attempts");
        return interaction.reply({ content: "❌ Too many failed attempts. Verification denied.", ephemeral: true });
      }
      return interaction.reply({ content: `❌ Incorrect. ${3 - newAttempts} attempts left.`, ephemeral: true });
    }
  });

  logger.info("Protection module loaded");
}

function similarity(s1, s2) {
  const longer = s1.length > s2.length ? s1 : s2;
  const shorter = s1.length > s2.length ? s2 : s1;
  const longerLength = longer.length;
  if (longerLength === 0) return 1.0;
  const editDistance = levenshteinDistance(longer, shorter);
  return (longerLength - editDistance) / longerLength;
}

function levenshteinDistance(s1, s2) {
  const costs = [];
  for (let i = 0; i <= s1.length; i++) {
    costs[i] = i;
  }
  for (let j = 1; j <= s2.length; j++) {
    let prev = j - 1;
    costs[0] = j;
    for (let i = 1; i <= s1.length; i++) {
      const cur = costs[i];
      if (s1[i - 1] === s2[j - 1]) {
        costs[i] = prev;
      } else {
        costs[i] = Math.min(costs[i] + 1, costs[i - 1] + 1, prev + 1);
      }
      prev = cur;
    }
  }
  return costs[s1.length];
}

module.exports = { id: "protection", getSlashCommands, registerEvents, initDatabase };