const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const i18n = require("../../core/i18n");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("welcome")
        .setDescription("Welcome & leave messages")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((s) =>
          s
            .setName("set")
            .addChannelOption((o) => o.setName("channel").setRequired(true))
            .addStringOption((o) => o.setName("message").setDescription("{user} {server}"))
        )
        .addSubcommand((s) =>
          s
            .setName("leave")
            .addChannelOption((o) => o.setName("channel"))
            .addStringOption((o) => o.setName("message").setDescription("{user} {server}"))
        )
        .addSubcommand((s) =>
          s.setName("autorole").addRoleOption((o) => o.setName("role"))
        )
        .addSubcommand((s) => s.setName("preview")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "welcome");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.welcome = sc.modules.welcome || { config: {} };
        const c = sc.modules.welcome.config;
        const sub = interaction.options.getSubcommand();

        if (sub === "autorole") {
          c.autorole_id = interaction.options.getRole("role")?.id || null;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "Autorole configured.", ephemeral: true });
        }

        if (sub === "leave") {
          const ch = interaction.options.getChannel("channel");
          if (ch) c.leave_channel_id = ch.id;
          if (interaction.options.getString("message")) c.leave_message = interaction.options.getString("message");
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "Leave message configured.", ephemeral: true });
        }

        if (sub === "preview") {
          const text = (c.message || "Welcome {user} to **{server}**!")
            .replace("{user}", interaction.user.toString())
            .replace("{server}", interaction.guild.name);
          const embed = new EmbedBuilder().setDescription(text).setColor(0x57f287).setThumbnail(interaction.user.displayAvatarURL());
          return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        c.channel_id = interaction.options.getChannel("channel").id;
        c.message = interaction.options.getString("message") || "Welcome {user} to **{server}**!";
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
    if (ch?.isTextBased()) {
      const text = (cfg.message || "Welcome {user}!").replace("{user}", member.toString()).replace("{server}", member.guild.name);
      const embed = new EmbedBuilder().setDescription(text).setColor(0x57f287).setThumbnail(member.user.displayAvatarURL());
      ch.send({ embeds: [embed] }).catch(() => {});
    }
    if (cfg.autorole_id) {
      const role = member.guild.roles.cache.get(cfg.autorole_id);
      if (role && member.guild.members.me.roles.position > role.position) {
        await member.roles.add(role).catch(() => {});
      }
    }
  });

  client.on("guildMemberRemove", async (member) => {
    const g = moduleGuard(member.guild.id, "welcome");
    if (!g.ok) return;
    const cfg = configManager.getModuleConfig(member.guild.id, "welcome");
    const ch = member.guild.channels.cache.get(cfg.leave_channel_id || cfg.channel_id);
    if (!ch?.isTextBased()) return;
    const text = (cfg.leave_message || "{user} left **{server}**.")
      .replace("{user}", member.user?.tag || "Someone")
      .replace("{server}", member.guild.name);
    ch.send(text).catch(() => {});
  });
}

module.exports = { id: "welcome", getSlashCommands, registerEvents };
