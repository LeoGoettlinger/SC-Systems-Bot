const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("verify")
        .setDescription("Verification panel (captcha-style)")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((s) =>
          s.setName("setup").addRoleOption((o) => o.setName("role").setRequired(true)).addChannelOption((o) => o.setName("channel"))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "verify");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const role = interaction.options.getRole("role");
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.verify = sc.modules.verify || { config: {} };
        sc.modules.verify.config.role_id = role.id;
        configManager.saveServerConfig(interaction.guildId, sc);
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId("sc_verify").setLabel("Verify").setStyle(ButtonStyle.Success)
        );
        const ch = interaction.options.getChannel("channel") || interaction.channel;
        await ch.send({ content: "Click to verify and get access.", components: [row] });
        return interaction.reply({ content: "Verification panel posted.", ephemeral: true });
      },
    },
  ];
}

function registerEvents(client) {
  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isButton() || interaction.customId !== "sc_verify") return;
    const g = moduleGuard(interaction.guildId, "verify");
    if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
    const cfg = configManager.getModuleConfig(interaction.guildId, "verify");
    if (!cfg.role_id) return interaction.reply({ content: "Not configured.", ephemeral: true });
    await interaction.member.roles.add(cfg.role_id).catch(() => {});
    return interaction.reply({ content: "Verified!", ephemeral: true });
  });
}

module.exports = { id: "verify", getSlashCommands, registerEvents };
