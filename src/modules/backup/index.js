const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const fs = require("fs");
const path = require("path");
const { DATA } = require("../../core/paths");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("backup")
        .setDescription("Export basic server structure JSON")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "backup");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const guild = interaction.guild;
        const data = {
          name: guild.name,
          id: guild.id,
          channels: guild.channels.cache.map((c) => ({ id: c.id, name: c.name, type: c.type })),
          roles: guild.roles.cache.map((r) => ({ id: r.id, name: r.name, color: r.color })),
          exported: new Date().toISOString(),
        };
        const dir = path.join(DATA, "backups");
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, `${guild.id}-${Date.now()}.json`);
        fs.writeFileSync(file, JSON.stringify(data, null, 2));
        return interaction.reply({ content: `Backup saved: \`${path.basename(file)}\``, ephemeral: true });
      },
    },
  ];
}

module.exports = { id: "backup", getSlashCommands };
