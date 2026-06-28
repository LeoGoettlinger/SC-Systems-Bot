const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

const spamMap = new Map();

function onLoad() {
  setInterval(() => {
    const now = Date.now();
    for (const [key, arr] of spamMap) {
      const recent = arr.filter((t) => now - t < 10_000);
      if (recent.length) spamMap.set(key, recent);
      else spamMap.delete(key);
    }
  }, 60_000);
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("automod")
        .setDescription("Configure automod")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((s) =>
          s
            .setName("toggle")
            .addStringOption((o) =>
              o
                .setName("feature")
                .setRequired(true)
                .addChoices(
                  { name: "anti_spam", value: "anti_spam" },
                  { name: "anti_link", value: "anti_link" },
                  { name: "anti_mention", value: "anti_mention" }
                )
            )
            .addBooleanOption((o) => o.setName("enabled").setRequired(true))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "automod");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.automod = sc.modules.automod || { config: {} };
        const feat = interaction.options.getString("feature");
        const enabled = interaction.options.getBoolean("enabled");
        sc.modules.automod.config[feat] = enabled;
        configManager.saveServerConfig(interaction.guildId, sc);
        return interaction.reply({ content: `${feat}: ${enabled}`, ephemeral: true });
      },
    },
  ];
}

function registerEvents(client) {
  client.on("messageCreate", async (msg) => {
    if (!msg.guild || msg.author.bot) return;
    const g = moduleGuard(msg.guild.id, "automod");
    if (!g.ok) return;
    const cfg = configManager.getModuleConfig(msg.guild.id, "automod");
    const merged = { anti_spam: true, anti_link: true, anti_mention: true, ...cfg };

    if (merged.anti_link && /https?:\/\//i.test(msg.content) && !msg.member?.permissions.has("ManageMessages")) {
      await msg.delete().catch(() => {});
      return msg.channel.send(`${msg.author}, links are not allowed.`).then((m) => setTimeout(() => m.delete().catch(() => {}), 5000));
    }
    if (merged.anti_mention && (msg.mentions.everyone || msg.mentions.roles.size > 2)) {
      await msg.delete().catch(() => {});
    }
    if (merged.anti_spam) {
      const key = `${msg.guild.id}:${msg.author.id}`;
      const arr = spamMap.get(key) || [];
      arr.push(Date.now());
      const recent = arr.filter((t) => Date.now() - t < 5000);
      spamMap.set(key, recent);
      if (recent.length > 5) {
        await msg.member?.timeout(60_000, "Automod: spam").catch(() => {});
        spamMap.set(key, []);
      }
    }
    if (merged.anti_caps && msg.content.length > 8) {
      const letters = msg.content.replace(/[^a-zA-Z]/g, "");
      if (letters.length > 5 && letters === letters.toUpperCase()) {
        await msg.delete().catch(() => {});
      }
    }
  });
}

module.exports = { id: "automod", onLoad, getSlashCommands, registerEvents };
