const { EmbedBuilder } = require("discord.js");
const configManager = require("./configManager");
const keySystem = require("./keySystem");
const moduleLoader = require("../loaders/moduleLoader");
const i18n = require("./i18n");

async function replyError(interaction, message, ephemeral = true) {
  const payload = { content: message, ephemeral };
  if (interaction.deferred || interaction.replied) return interaction.followUp(payload).catch(() => {});
  return interaction.reply(payload).catch(() => {});
}

async function replySuccess(interaction, message, ephemeral = false) {
  return replyError(interaction, message, ephemeral);
}

function buildHelpEmbed(guildId, client) {
  const licensed = keySystem.getLicensedModules(guildId);
  const modText =
    licensed === null
      ? "✅ All modules (full key)"
      : licensed.length
        ? licensed.map((m) => `\`${m}\``).join(", ")
        : "❌ Server not activated – use `/activate`";

  const guildCmds = moduleLoader.filterForGuild(moduleLoader.getSlashCommands(), guildId);
  const grouped = {};
  for (const c of guildCmds) {
    const id = c.moduleId || "other";
    if (!grouped[id]) grouped[id] = [];
    grouped[id].push(`\`/${c.data.name}\``);
  }
  const groupLines = Object.entries(grouped)
    .map(([id, cmds]) => `**${id}:** ${cmds.join(", ")}`)
    .join("\n");

  return new EmbedBuilder()
    .setTitle("SC-Systems Bot")
    .setDescription("Ultimate Purpose Discord Bot! Made by **SampleCraft!**")
    .setColor(0x5865f2)
    .addFields(
      { name: "Licensed modules", value: modText.slice(0, 1024) || "—" },
      { name: "Server commands", value: groupLines.slice(0, 1024) || "Activate to unlock" },
      {
        name: "Always available",
        value: "`/activate` `/credits` `/language` `/prefix` `/help`",
      },
      {
        name: "Prefix",
        value: configManager.getServerConfig(guildId).prefix?.enabled
          ? `Enabled: \`${configManager.getServerConfig(guildId).prefix.char}\``
          : "Disabled – use `/prefix enable`",
      },
      { name: "Dashboard", value: "Admin: configure via web panel (see README)", inline: true },
      { name: "Ping", value: `${client.ws.ping}ms`, inline: true }
    )
    .setFooter({ text: `${guildCmds.length} commands on this server` });
}

module.exports = { replyError, replySuccess, buildHelpEmbed };
