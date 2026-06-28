const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { parseEmojiInput, reactionKey } = require("../../core/emojiKey");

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
        const { key: emojiKeyStr, display } = parseEmojiInput(interaction.options.getString("emoji"));
        const role = interaction.options.getRole("role");
        const msg = await interaction.channel.messages.fetch(msgId).catch(() => null);
        if (!msg) return interaction.reply({ content: "Message not found in this channel.", ephemeral: true });
        await msg.react(display).catch(() => null);
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.reactionroles = sc.modules.reactionroles || { config: { map: {} } };
        sc.modules.reactionroles.config.map = sc.modules.reactionroles.config.map || {};
        sc.modules.reactionroles.config.map[`${msgId}:${emojiKeyStr}`] = role.id;
        configManager.saveServerConfig(interaction.guildId, sc);
        return interaction.reply({ content: `Reaction role: ${display} → ${role}`, ephemeral: true });
      },
    },
  ];
}

function registerEvents(client) {
  const handle = async (reaction, user, add) => {
    if (user.bot || !reaction.message.guild) return;
    const g = moduleGuard(reaction.message.guild.id, "reactionroles");
    if (!g.ok) return;
    if (reaction.partial) await reaction.fetch().catch(() => null);
    const sc = configManager.getServerConfig(reaction.message.guild.id);
    const key = reactionKey(reaction.message.id, reaction.emoji);
    const roleId = sc.modules?.reactionroles?.config?.map?.[key];
    if (!roleId) return;
    const member = await reaction.message.guild.members.fetch(user.id).catch(() => null);
    if (!member) return;
    if (add) await member.roles.add(roleId).catch(() => {});
    else await member.roles.remove(roleId).catch(() => {});
  };

  client.on("messageReactionAdd", (r, u) => handle(r, u, true));
  client.on("messageReactionRemove", (r, u) => handle(r, u, false));
}

module.exports = { id: "reactionroles", getSlashCommands, registerEvents };
