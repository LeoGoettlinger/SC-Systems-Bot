const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("reactionrole")
        .setDescription("Add reaction role to a message")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addStringOption((o) => o.setName("message_id").setRequired(true))
        .addStringOption((o) => o.setName("emoji").setRequired(true))
        .addRoleOption((o) => o.setName("role").setRequired(true)),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "reactionroles");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const msgId = interaction.options.getString("message_id");
        const emoji = interaction.options.getString("emoji");
        const role = interaction.options.getRole("role");
        const msg = await interaction.channel.messages.fetch(msgId).catch(() => null);
        if (!msg) return interaction.reply({ content: "Message not found.", ephemeral: true });
        await msg.react(emoji);
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.reactionroles = sc.modules.reactionroles || { config: { map: {} } };
        sc.modules.reactionroles.config.map = sc.modules.reactionroles.config.map || {};
        sc.modules.reactionroles.config.map[`${msgId}:${emoji}`] = role.id;
        configManager.saveServerConfig(interaction.guildId, sc);
        return interaction.reply({ content: "Reaction role added.", ephemeral: true });
      },
    },
  ];
}

function registerEvents(client) {
  client.on("messageReactionAdd", async (reaction, user) => {
    if (user.bot || !reaction.message.guild) return;
    const g = moduleGuard(reaction.message.guild.id, "reactionroles");
    if (!g.ok) return;
    const sc = configManager.getServerConfig(reaction.message.guild.id);
    const key = `${reaction.message.id}:${reaction.emoji.name || reaction.emoji.id}`;
    const roleId = sc.modules?.reactionroles?.config?.map?.[key];
    if (!roleId) return;
    const member = await reaction.message.guild.members.fetch(user.id).catch(() => null);
    await member?.roles.add(roleId).catch(() => {});
  });
  client.on("messageReactionRemove", async (reaction, user) => {
    if (user.bot || !reaction.message.guild) return;
    const sc = configManager.getServerConfig(reaction.message.guild.id);
    const key = `${reaction.message.id}:${reaction.emoji.name || reaction.emoji.id}`;
    const roleId = sc.modules?.reactionroles?.config?.map?.[key];
    if (!roleId) return;
    const member = await reaction.message.guild.members.fetch(user.id).catch(() => null);
    await member?.roles.remove(roleId).catch(() => {});
  });
}

module.exports = { id: "reactionroles", getSlashCommands, registerEvents };
