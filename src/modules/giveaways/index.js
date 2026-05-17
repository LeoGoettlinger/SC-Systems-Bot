const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { GiveawaysManager } = require("discord-giveaways");
const { moduleGuard } = require("../../core/moduleUtils");

let manager;

function onLoad(client) {
  manager = new GiveawaysManager(client, {
    storage: "data/giveaways.json",
    default: { botsCanWin: false, embedColor: "#5865F2", reaction: "🎉" },
  });
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("giveaway")
        .setDescription("Start a giveaway")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addStringOption((o) => o.setName("prize").setRequired(true))
        .addStringOption((o) => o.setName("duration").setDescription("e.g. 1h").setRequired(true)),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "giveaways");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const prize = interaction.options.getString("prize");
        const duration = interaction.options.getString("duration");
        const ms = require("ms")(duration);
        if (!ms) return interaction.reply({ content: "Invalid duration.", ephemeral: true });
        await manager.start(interaction.channel, {
          duration: ms,
          prize,
          winnerCount: 1,
          hostedBy: interaction.user,
        });
        return interaction.reply({ content: "Giveaway started!", ephemeral: true });
      },
    },
    {
      data: new SlashCommandBuilder()
        .setName("greroll")
        .setDescription("Reroll giveaway winners")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addStringOption((o) => o.setName("message_id").setRequired(true)),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "giveaways");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        await manager.reroll(interaction.options.getString("message_id"));
        return interaction.reply({ content: "Rerolled!", ephemeral: true });
      },
    },
  ];
}

module.exports = { id: "giveaways", onLoad, getSlashCommands };
