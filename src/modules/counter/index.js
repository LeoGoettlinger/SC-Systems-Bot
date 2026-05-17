const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("counter")
        .setDescription("Setup member counter channel")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addChannelOption((o) => o.setName("channel").setRequired(true)),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "counter");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.counter = sc.modules.counter || { config: {} };
        sc.modules.counter.config.channel_id = interaction.options.getChannel("channel").id;
        configManager.saveServerConfig(interaction.guildId, sc);
        await updateCounter(interaction.guild);
        return interaction.reply({ content: "Counter configured.", ephemeral: true });
      },
    },
  ];
}

async function updateCounter(guild) {
  const cfg = configManager.getModuleConfig(guild.id, "counter");
  const ch = guild.channels.cache.get(cfg.channel_id);
  if (!ch || ch.type !== ChannelType.GuildVoice) return;
  await ch.setName(`Members: ${guild.memberCount}`).catch(() => {});
}

function registerEvents(client) {
  client.on("guildMemberAdd", (m) => updateCounter(m.guild));
  client.on("guildMemberRemove", (m) => updateCounter(m.guild));
}

module.exports = { id: "counter", getSlashCommands, registerEvents };
