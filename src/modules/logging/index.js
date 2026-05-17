const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("logchannel")
        .setDescription("Set mod log channel")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addChannelOption((o) => o.setName("channel").setRequired(true)),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "logging");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.logging = sc.modules.logging || { config: {} };
        sc.modules.logging.config.channel_id = interaction.options.getChannel("channel").id;
        configManager.saveServerConfig(interaction.guildId, sc);
        return interaction.reply({ content: "Log channel set.", ephemeral: true });
      },
    },
  ];
}

async function sendLog(guild, title, description) {
  const g = moduleGuard(guild.id, "logging");
  if (!g.ok) return;
  const cfg = configManager.getModuleConfig(guild.id, "logging");
  const ch = guild.channels.cache.get(cfg.channel_id);
  if (!ch?.isTextBased()) return;
  const embed = new EmbedBuilder().setTitle(title).setDescription(description).setColor(0xed4245).setTimestamp();
  ch.send({ embeds: [embed] }).catch(() => {});
}

function registerEvents(client) {
  client.on("messageDelete", async (msg) => {
    if (!msg.guild || !msg.author) return;
    await sendLog(msg.guild, "Message Deleted", `${msg.author.tag}: ${msg.content?.slice(0, 500) || "(embed)"}`);
  });
  client.on("guildBanAdd", async (ban) => {
    await sendLog(ban.guild, "Member Banned", `${ban.user.tag}`);
  });
}

module.exports = { id: "logging", getSlashCommands, registerEvents };
