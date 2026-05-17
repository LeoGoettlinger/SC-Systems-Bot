const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("welcome")
        .setDescription("Configure welcome messages")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((s) =>
          s
            .setName("set")
            .addChannelOption((o) => o.setName("channel").setRequired(true))
            .addStringOption((o) => o.setName("message").setDescription("Use {user} {server}"))
        )
        .addSubcommand((s) =>
          s.setName("autorole").addRoleOption((o) => o.setName("role").setDescription("Role on join"))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "welcome");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.welcome = sc.modules.welcome || { config: {} };
        const sub = interaction.options.getSubcommand();
        if (sub === "autorole") {
          sc.modules.welcome.config.autorole_id = interaction.options.getRole("role")?.id || null;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "Autorole configured.", ephemeral: true });
        }
        sc.modules.welcome.config.channel_id = interaction.options.getChannel("channel").id;
        sc.modules.welcome.config.message =
          interaction.options.getString("message") || "Welcome {user} to **{server}**!";
        configManager.saveServerConfig(interaction.guildId, sc);
        return interaction.reply({ content: "Welcome configured.", ephemeral: true });
      },
    },
  ];
}

function registerEvents(client) {
  client.on("guildMemberAdd", async (member) => {
    const g = moduleGuard(member.guild.id, "welcome");
    if (!g.ok) return;
    const cfg = configManager.getModuleConfig(member.guild.id, "welcome");
    const ch = member.guild.channels.cache.get(cfg.channel_id);
    if (!ch?.isTextBased()) return;
    const text = (cfg.message || "Welcome {user}!").replace("{user}", member.toString()).replace("{server}", member.guild.name);
    const embed = new EmbedBuilder().setDescription(text).setColor(0x57f287).setThumbnail(member.user.displayAvatarURL());
    ch.send({ embeds: [embed] }).catch(() => {});
    if (cfg.autorole_id) await member.roles.add(cfg.autorole_id).catch(() => {});
  });
  client.on("guildMemberRemove", async (member) => {
    const g = moduleGuard(member.guild.id, "welcome");
    if (!g.ok) return;
    const cfg = configManager.getModuleConfig(member.guild.id, "welcome");
    const ch = member.guild.channels.cache.get(cfg.leave_channel_id || cfg.channel_id);
    if (!ch?.isTextBased()) return;
    ch.send(`${member.user.tag} left the server.`).catch(() => {});
  });
}

module.exports = { id: "welcome", getSlashCommands, registerEvents };
