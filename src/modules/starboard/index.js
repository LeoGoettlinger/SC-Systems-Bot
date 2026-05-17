const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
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
          s.setName("setup").addChannelOption((o) => o.setName("channel").setRequired(true)).addIntegerOption((o) => o.setName("threshold").setMinValue(1))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "starboard");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.starboard = sc.modules.starboard || { config: {} };
        sc.modules.starboard.config.channel_id = interaction.options.getChannel("channel").id;
        sc.modules.starboard.config.threshold = interaction.options.getInteger("threshold") || 3;
        sc.modules.starboard.config.emoji = "⭐";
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
    if (!cfg.channel_id || reaction.emoji.name !== (cfg.emoji || "⭐")) return;
    const msg = reaction.message;
    if (msg.channel.id === cfg.channel_id) return;
    const count = msg.reactions.cache.get(cfg.emoji || "⭐")?.count || 0;
    if (count < (cfg.threshold || 3)) return;
    const sb = reaction.message.guild.channels.cache.get(cfg.channel_id);
    if (!sb?.isTextBased()) return;
    const existing = getDb()
      .prepare("SELECT starboard_message_id FROM starboard WHERE guild_id=? AND source_message_id=?")
      .get(msg.guild.id, msg.id);
    const content = `⭐ **${count}** | ${msg.channel} | ${msg.author}\n${msg.url}`;
    if (existing) {
      const m = await sb.messages.fetch(existing.starboard_message_id).catch(() => null);
      if (m) await m.edit({ content });
    } else {
      const sent = await sb.send({ content, files: msg.attachments.map((a) => a.url).slice(0, 1) });
      getDb()
        .prepare("INSERT INTO starboard (guild_id, source_message_id, starboard_message_id) VALUES (?,?,?)")
        .run(msg.guild.id, msg.id, sent.id);
    }
  });
}

module.exports = { id: "starboard", getSlashCommands, registerEvents };
