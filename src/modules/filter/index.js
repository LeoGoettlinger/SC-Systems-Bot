const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("filter")
        .setDescription("Word filter (Red filter cog port)")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addSubcommand((s) => s.setName("add").addStringOption((o) => o.setName("word").setRequired(true)))
        .addSubcommand((s) => s.setName("remove").addStringOption((o) => o.setName("word").setRequired(true)))
        .addSubcommand((s) => s.setName("list")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "filter");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.filter = sc.modules.filter || { config: { words: [] } };
        const words = sc.modules.filter.config.words || [];
        const sub = interaction.options.getSubcommand();
        const word = interaction.options.getString("word")?.toLowerCase();
        if (sub === "add" && word) {
          sc.modules.filter.config.words = [...new Set([...words, word])];
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: `Added \`${word}\``, ephemeral: true });
        }
        if (sub === "remove" && word) {
          sc.modules.filter.config.words = words.filter((w) => w !== word);
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: `Removed \`${word}\``, ephemeral: true });
        }
        return interaction.reply({ content: words.join(", ") || "No filtered words.", ephemeral: true });
      },
    },
  ];
}

function registerEvents(client) {
  client.on("messageCreate", async (msg) => {
    if (!msg.guild || msg.author.bot || msg.member?.permissions.has("ManageMessages")) return;
    const g = moduleGuard(msg.guild.id, "filter");
    if (!g.ok) return;
    const words = configManager.getModuleConfig(msg.guild.id, "filter").words || [];
    const lower = msg.content.toLowerCase();
    if (words.some((w) => lower.includes(w))) {
      await msg.delete().catch(() => {});
      msg.channel.send(`${msg.author}, that word is filtered.`).then((m) => setTimeout(() => m.delete().catch(() => {}), 4000));
    }
  });
}

module.exports = { id: "filter", getSlashCommands, registerEvents };
