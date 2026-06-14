const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require("discord.js");
const { getDb } = require("../../core/database");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("starboard")
        .setDescription("Starboard setup")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((s) =>
          s
            .setName("setup")
            .addChannelOption((o) => o.setName("channel").setRequired(true))
            .addIntegerOption((o) => o.setName("threshold").setMinValue(1))
            .addStringOption((o) => o.setName("emoji"))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "starboard");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.starboard = sc.modules.starboard || { config: {} };
        sc.modules.starboard.config.channel_id = interaction.options.getChannel("channel").id;
        sc.modules.starboard.config.threshold = interaction.options.getInteger("threshold") || 3;
        sc.modules.starboard.config.emoji = interaction.options.getString("emoji") || "⭐";
        configManager.saveServerConfig(interaction.guildId, sc);
        return interaction.reply({ content: "Starboard configured.", ephemeral: true });
      },
    },
  ];
}

function registerEvents(client) {
  client.on("messageReactionAdd", async (reaction, user) => {
    if (user.bot || !reaction.message.guild) return;
    const g = moduleGuard(reaction.message.guild.id, "starboard");
    if (!g.ok) return;
    const cfg = configManager.getModuleConfig(reaction.message.guild.id, "starboard");
    const emoji = cfg.emoji || "⭐";
    if (!cfg.channel_id) return;
    const msg = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
    if (!msg) return;
    if (msg.channel.id === cfg.channel_id) return;

    const fullReaction = reaction.partial ? await reaction.fetch().catch(() => null) : reaction;
    const count = fullReaction?.count || msg.reactions.cache.get(emoji)?.count || 0;
    if (count < (cfg.threshold || 3)) return;

    const sb = reaction.message.guild.channels.cache.get(cfg.channel_id);
    if (!sb?.isTextBased()) return;

    const existing = getDb()
      .prepare("SELECT starboard_message_id FROM starboard WHERE guild_id=? AND source_message_id=?")
      .get(msg.guild.id, msg.id);

    const embed = new EmbedBuilder()
      .setAuthor({ name: msg.author.tag, iconURL: msg.author.displayAvatarURL() })
      .setDescription(msg.content?.slice(0, 2000) || "(no text)")
      .addFields({ name: "Source", value: `[Jump](${msg.url}) · ${msg.channel}` })
      .setColor(0xffac33)
      .setFooter({ text: `${emoji} ${count}` })
      .setTimestamp(msg.createdAt);

    const img = msg.attachments.find((a) => a.contentType?.startsWith("image/"));
    if (img) embed.setImage(img.url);

    if (existing) {
      const m = await sb.messages.fetch(existing.starboard_message_id).catch(() => null);
      if (m) await m.edit({ content: `${emoji} **${count}**`, embeds: [embed] });
    } else {
      const sent = await sb.send({ content: `${emoji} **${count}**`, embeds: [embed] });
      getDb()
        .prepare("INSERT INTO starboard (guild_id, source_message_id, starboard_message_id) VALUES (?,?,?)")
        .run(msg.guild.id, msg.id, sent.id);
    }
  });
}

module.exports = { id: "starboard", getSlashCommands, registerEvents };
