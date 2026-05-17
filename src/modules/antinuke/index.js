const { SlashCommandBuilder, PermissionFlagsBits, AuditLogEvent } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { sendModLog } = require("../../core/modlog");

function cfg(guildId) {
  return configManager.getModuleConfig(guildId, "antinuke");
}

function isWhitelisted(guildId, userId) {
  const c = cfg(guildId);
  return (c.whitelist || []).includes(userId);
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("antinuke")
        .setDescription("Full anti-nuke (Multipurpose anti_nuke port)")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((s) => s.setName("enable"))
        .addSubcommand((s) => s.setName("disable"))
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
              o.setRequired(true).addChoices({ name: "ban", value: "ban" }, { name: "kick", value: "kick" }, { name: "strip", value: "strip" })
            )
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "antinuke");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.antinuke = sc.modules.antinuke || { config: { enabled: false, whitelist: [], punishment: "ban" } };
        const sub = interaction.options.getSubcommand();
        if (sub === "enable") {
          sc.modules.antinuke.config.enabled = true;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "Anti-nuke **enabled**.", ephemeral: true });
        }
        if (sub === "disable") {
          sc.modules.antinuke.config.enabled = false;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "Anti-nuke **disabled**.", ephemeral: true });
        }
        if (sub === "whitelist") {
          const user = interaction.options.getUser("user");
          const add = interaction.options.getBoolean("add");
          let list = sc.modules.antinuke.config.whitelist || [];
          list = add ? [...new Set([...list, user.id])] : list.filter((id) => id !== user.id);
          sc.modules.antinuke.config.whitelist = list;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: `Whitelist updated.`, ephemeral: true });
        }
        sc.modules.antinuke.config.punishment = interaction.options.getString("punishment");
        configManager.saveServerConfig(interaction.guildId, sc);
        return interaction.reply({ content: `Punishment: **${sc.modules.antinuke.config.punishment}**`, ephemeral: true });
      },
    },
  ];
}

async function punish(guild, member, reason, client) {
  const c = cfg(guild.id);
  const mode = c.punishment || "ban";
  if (mode === "ban" && member.bannable) await member.ban({ reason });
  else if (mode === "kick" && member.kickable) await member.kick(reason);
  else if (mode === "strip") await member.roles.set([], reason).catch(() => {});
  await sendModLog(guild, "Anti-Nuke", `${member.user.tag}: ${reason}`);
}

async function auditExecutor(guild, type) {
  const logs = await guild.fetchAuditLogs({ type, limit: 1 }).catch(() => null);
  return logs?.entries.first()?.executor;
}

function registerEvents(client) {
  const guard = async (guild, type, reason) => {
    if (!moduleGuard(guild.id, "antinuke").ok) return;
    if (!cfg(guild.id).enabled) return;
    const exec = await auditExecutor(guild, type);
    if (!exec || exec.id === client.user.id || isWhitelisted(guild.id, exec.id)) return;
    const member = await guild.members.fetch(exec.id).catch(() => null);
    if (member) await punish(guild, member, reason, client);
  };

  client.on("channelDelete", (ch) => ch.guild && guard(ch.guild, AuditLogEvent.ChannelDelete, "Mass channel delete"));
  client.on("roleDelete", (role) => guard(role.guild, AuditLogEvent.RoleDelete, "Mass role delete"));
  client.on("guildBanAdd", async (ban) => {
    if (!moduleGuard(ban.guild.id, "antinuke").ok || !cfg(ban.guild.id).enabled) return;
    const bans = await ban.guild.bans.fetch().catch(() => null);
    if (bans && bans.size > 5) {
      const exec = await auditExecutor(ban.guild, AuditLogEvent.MemberBanAdd);
      if (exec && !isWhitelisted(ban.guild.id, exec.id)) {
        const member = await ban.guild.members.fetch(exec.id).catch(() => null);
        if (member) await punish(ban.guild, member, "Ban wave detected", client);
      }
    }
  });
}

module.exports = { id: "antinuke", getSlashCommands, registerEvents };
