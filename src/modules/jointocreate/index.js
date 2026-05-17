const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("jointocreate")
        .setDescription("Join-to-create voice (Multipurpose port)")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((s) => s.setName("setup").addChannelOption((o) => o.setName("channel").setDescription("Hub voice channel").setRequired(true))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "jointocreate");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.jointocreate = sc.modules.jointocreate || { config: {} };
        sc.modules.jointocreate.config.hub_channel_id = interaction.options.getChannel("channel").id;
        configManager.saveServerConfig(interaction.guildId, sc);
        return interaction.reply({ content: "Join-to-create hub set.", ephemeral: true });
      },
    },
  ];
}

function registerEvents(client) {
  client.on("voiceStateUpdate", async (oldS, newS) => {
    if (!newS.guild) return;
    const g = moduleGuard(newS.guild.id, "jointocreate");
    if (!g.ok) return;
    const cfg = configManager.getModuleConfig(newS.guild.id, "jointocreate");
    if (!cfg.hub_channel_id) return;
    if (newS.channelId === cfg.hub_channel_id && !oldS.channelId) {
      const ch = await newS.guild.channels.create({
        name: `${newS.member.user.username}'s channel`,
        type: ChannelType.GuildVoice,
        parent: newS.channel.parentId,
      });
      await newS.setChannel(ch);
    }
    if (oldS.channel && oldS.channel.name.endsWith("'s channel") && oldS.channel.members.size === 0) {
      await oldS.channel.delete().catch(() => {});
    }
  });
}

module.exports = { id: "jointocreate", getSlashCommands, registerEvents };
