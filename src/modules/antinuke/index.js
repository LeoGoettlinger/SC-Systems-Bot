const { SlashCommandBuilder, PermissionFlagsBits, AuditLogEvent } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { sendModLog } = require("../../core/modlog");

const actionLog = new Map();

function cfg(guildId) {
  return configManager.getModuleConfig(guildId, "antinuke");
}

function isWhitelisted(guildId, userId) {
  return (cfg(guildId).whitelist || []).includes(userId);
}

function recordAction(guildId, userId, type) {
  const key = `${guildId}:${userId}:${type}`;
  const now = Date.now();
  const window = (cfg(guildId).window_seconds || 10) * 1000;
  const threshold = cfg(guildId).threshold || 3;
  let hits = actionLog.get(key) || [];
  hits = hits.filter((t) => now - t < window);
  hits.push(now);
  actionLog.set(key, hits);
  return hits.length >= threshold;
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("antinuke")
        .setDescription("Anti-nuke protection (Multipurpose port)")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((s) => s.setName("enable"))
        .addSubcommand((s) => s.setName("disable"))
        .addSubcommand((s) => s.setName("status"))
        .addSubcommand((s) =>
          s
            .setName("whitelist")
            .addUserOption((o) => o.setName("user").setRequired(true))
            .addBooleanOption((o) => o.setName("add").setRequired(true))
        )
        .addSubcommand((s) =>
          s
            .setName("punishment")
            .addStringOption((o) =>
              o.setRequired(true).addChoices(
                { name: "ban", value: "ban" },
                { name: "kick", value: "kick" },
                { name: "strip", value: "strip" }
              )
            )
        )
        .addSubcommand((s) =>
          s
            .setName("threshold")
            .addIntegerOption((o) => o.setName("count").setRequired(true).setMinValue(2).setMaxValue(10))
            .addIntegerOption((o) => o.setName("seconds").setRequired(true).setMinValue(5).setMaxValue(60))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "antinuke");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.antinuke = sc.modules.antinuke || {
          config: { enabled: false, whitelist: [], punishment: "ban", threshold: 3, window_seconds: 10 },
        };
        const c = sc.modules.antinuke.config;
        const sub = interaction.options.getSubcommand();

        if (sub === "enable") {
          c.enabled = true;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "Anti-nuke **enabled**.", ephemeral: true });
        }
        if (sub === "disable") {
          c.enabled = false;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "Anti-nuke **disabled**.", ephemeral: true });
        }
        if (sub === "status") {
          const wl = (c.whitelist || []).map((id) => `<@${id}>`).join(", ") || "none";
          return interaction.reply({
            content: `**Status:** ${c.enabled ? "ON" : "OFF"}\n**Punishment:** ${c.punishment || "ban"}\n**Threshold:** ${c.threshold || 3} actions / ${c.window_seconds || 10}s\n**Whitelist:** ${wl}`,
            ephemeral: true,
          });
        }
        if (sub === "whitelist") {
          const user = interaction.options.getUser("user");
          const add = interaction.options.getBoolean("add");
          let list = c.whitelist || [];
          list = add ? [...new Set([...list, user.id])] : list.filter((id) => id !== user.id);
          c.whitelist = list;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({
            content: `Whitelist ${add ? "added" : "removed"} ${user}.\nCurrent: ${list.map((id) => `<@${id}>`).join(", ") || "empty"}`,
            ephemeral: true,
          });
        }
        if (sub === "threshold") {
          c.threshold = interaction.options.getInteger("count");
          c.window_seconds = interaction.options.getInteger("seconds");
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({
            content: `Threshold: **${c.threshold}** actions within **${c.window_seconds}s**`,
            ephemeral: true,
          });
        }
        c.punishment = interaction.options.getString("punishment");
        configManager.saveServerConfig(interaction.guildId, sc);
        return interaction.reply({ content: `Punishment: **${c.punishment}**`, ephemeral: true });
      },
    },
  ];
}

async function punish(guild, member, reason) {
  const c = cfg(guild.id);
  const mode = c.punishment || "ban";
  if (mode === "ban" && member.bannable) await member.ban({ reason });
  else if (mode === "kick" && member.kickable) await member.kick(reason);
  else if (mode === "strip") await member.roles.set([], reason).catch(() => {});
  await sendModLog(guild, "Anti-Nuke", `${member.user.tag}: ${reason}`, 0xed4245);
}

async function auditExecutor(guild, type) {
  const logs = await guild.fetchAuditLogs({ type, limit: 1 }).catch(() => null);
  return logs?.entries.first()?.executor;
}

function registerEvents(client) {
  const guard = async (guild, type, reason, actionType) => {
    if (!moduleGuard(guild.id, "antinuke").ok || !cfg(guild.id).enabled) return;
    const exec = await auditExecutor(guild, type);
    if (!exec || exec.id === client.user.id || isWhitelisted(guild.id, exec.id)) return;
    if (!recordAction(guild.id, exec.id, actionType)) return;
    const member = await guild.members.fetch(exec.id).catch(() => null);
    if (member) await punish(guild, member, reason);
  };

  client.on("channelDelete", (ch) => ch.guild && guard(ch.guild, AuditLogEvent.ChannelDelete, "Channel delete threshold exceeded", "channel"));
  client.on("roleDelete", (role) => guard(role.guild, AuditLogEvent.RoleDelete, "Role delete threshold exceeded", "role"));
  client.on("roleCreate", (role) => guard(role.guild, AuditLogEvent.RoleCreate, "Role create spam", "rolecreate"));

  client.on("guildBanAdd", async (ban) => {
    if (!moduleGuard(ban.guild.id, "antinuke").ok || !cfg(ban.guild.id).enabled) return;
    const exec = await auditExecutor(ban.guild, AuditLogEvent.MemberBanAdd);
    if (!exec || isWhitelisted(ban.guild.id, exec.id)) return;
    if (!recordAction(ban.guild.id, exec.id, "ban")) return;
    const member = await ban.guild.members.fetch(exec.id).catch(() => null);
    if (member) await punish(ban.guild, member, "Ban wave detected");
  });
}

module.exports = { id: "antinuke", getSlashCommands, registerEvents };
