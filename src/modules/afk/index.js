const { SlashCommandBuilder } = require("discord.js");
const { moduleGuard } = require("../../core/moduleUtils");

const afk = new Map();

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("afk")
        .setDescription("Set AFK status")
        .addStringOption((o) => o.setName("reason")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "afk");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const reason = interaction.options.getString("reason") || "AFK";
        afk.set(`${interaction.guildId}:${interaction.user.id}`, { reason, since: Date.now() });
        return interaction.reply({ content: `AFK: ${reason}`, ephemeral: true });
      },
    },
  ];
}

function registerEvents(client) {
  client.on("messageCreate", async (msg) => {
    if (!msg.guild || msg.author.bot) return;
    const g = moduleGuard(msg.guild.id, "afk");
    if (!g.ok) return;
    const key = `${msg.guild.id}:${msg.author.id}`;
    if (afk.has(key)) {
      afk.delete(key);
      msg.reply("Welcome back! AFK removed.").catch(() => {});
    }
    if (msg.mentions.users.size) {
      for (const [, user] of msg.mentions.users) {
        const data = afk.get(`${msg.guild.id}:${user.id}`);
        if (data) msg.reply(`${user.username} is AFK: ${data.reason}`).catch(() => {});
      }
    }
  });
}

module.exports = { id: "afk", getSlashCommands, registerEvents };
