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
        .setDescription("Giveaways (GiveawayBot port)")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((s) =>
          s
            .setName("start")
            .addStringOption((o) => o.setName("prize").setRequired(true))
            .addStringOption((o) => o.setName("duration").setDescription("e.g. 1h, 3d").setRequired(true))
            .addIntegerOption((o) => o.setName("winners").setMinValue(1).setMaxValue(20))
        )
        .addSubcommand((s) =>
          s.setName("reroll").addStringOption((o) => o.setName("message_id").setRequired(true))
        )
        .addSubcommand((s) => s.setName("end").addStringOption((o) => o.setName("message_id").setRequired(true))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "giveaways");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sub = interaction.options.getSubcommand();

        if (sub === "start") {
          const prize = interaction.options.getString("prize");
          const duration = interaction.options.getString("duration");
          const ms = require("ms")(duration);
          if (!ms) return interaction.reply({ content: "Invalid duration (e.g. 1h, 30m).", ephemeral: true });
          await manager.start(interaction.channel, {
            duration: ms,
            prize,
            winnerCount: interaction.options.getInteger("winners") || 1,
            hostedBy: interaction.user,
          });
          return interaction.reply({ content: "Giveaway started!", ephemeral: true });
        }

        const msgId = interaction.options.getString("message_id");
        if (sub === "reroll") {
          await manager.reroll(msgId);
          return interaction.reply({ content: "Winners rerolled!", ephemeral: true });
        }
        await manager.end(msgId);
        return interaction.reply({ content: "Giveaway ended.", ephemeral: true });
      },
    },
  ];
}

module.exports = { id: "giveaways", onLoad, getSlashCommands };
