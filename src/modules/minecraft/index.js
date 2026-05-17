const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const https = require("https");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function fetchStatus(host, port = 25565) {
  return new Promise((resolve) => {
    const url = `https://api.mcsrvstat.us/2/${encodeURIComponent(host)}${port !== 25565 ? `:${port}` : ""}`;
    https
      .get(url, (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          try {
            resolve(JSON.parse(data));
          } catch {
            resolve(null);
          }
        });
      })
      .on("error", () => resolve(null));
  });
}

async function replyStatus(interaction, status, host) {
  if (!status?.online) return interaction.editReply("Server offline or unreachable.");
  const embed = new EmbedBuilder()
    .setTitle(status.hostname || host)
    .setDescription(`Players: **${status.players?.online || 0}/${status.players?.max || "?"}**`)
    .addFields({ name: "Version", value: status.version || "?", inline: true })
    .setColor(0x57f287);
  if (status.motd?.clean) embed.addFields({ name: "MOTD", value: status.motd.clean.join("\n").slice(0, 1024) });
  if (status.ip) embed.addFields({ name: "IP", value: status.ip, inline: true });
  return interaction.editReply({ embeds: [embed] });
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("mc")
        .setDescription("Minecraft server tools (merged from all MC bots)")
        .addSubcommand((s) => s.setName("status").setDescription("Server status").addStringOption((o) => o.setName("host")))
        .addSubcommand((s) => s.setName("players").setDescription("Online players").addStringOption((o) => o.setName("host")))
        .addSubcommand((s) => s.setName("motd").setDescription("MOTD").addStringOption((o) => o.setName("host")))
        .addSubcommand((s) => s.setName("ip").setDescription("Resolved IP").addStringOption((o) => o.setName("host"))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "minecraft");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const cfg = configManager.getModuleConfig(interaction.guildId, "minecraft");
        const input = interaction.options.getString("host") || cfg.default_host;
        if (!input) return interaction.reply({ content: "Set default_host or provide host.", ephemeral: true });
        await interaction.deferReply();
        const [host, portStr] = input.split(":");
        const status = await fetchStatus(host, portStr ? parseInt(portStr, 10) : 25565);
        const sub = interaction.options.getSubcommand();
        if (sub === "status") return replyStatus(interaction, status, host);
        if (!status?.online) return interaction.editReply("Server offline.");
        if (sub === "players") {
          const list = status.players?.list?.map((p) => p.name).join(", ") || "No player list.";
          return interaction.editReply(`**${status.players?.online || 0}** online: ${list}`);
        }
        if (sub === "motd") return interaction.editReply(status.motd?.clean?.join("\n") || "No MOTD");
        if (sub === "ip") return interaction.editReply(status.ip || host);
      },
    },
  ];
}

module.exports = { id: "minecraft", getSlashCommands };
