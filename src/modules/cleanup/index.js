const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { moduleGuard } = require("../../core/moduleUtils");
const { sendModLog } = require("../../core/modlog");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("purge")
        .setDescription("Advanced purge (discord-js-bot / Red cleanup)")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addSubcommand((s) =>
          s.setName("amount").addIntegerOption((o) => o.setName("count").setRequired(true).setMinValue(1).setMaxValue(100))
        )
        .addSubcommand((s) =>
          s.setName("bots").addIntegerOption((o) => o.setName("count").setRequired(true).setMinValue(1).setMaxValue(100))
        )
        .addSubcommand((s) =>
          s
            .setName("user")
            .addUserOption((o) => o.setName("user").setRequired(true))
            .addIntegerOption((o) => o.setName("count").setMinValue(1).setMaxValue(100))
        )
        .addSubcommand((s) =>
          s.setName("links").addIntegerOption((o) => o.setName("count").setMinValue(1).setMaxValue(100))
        )
        .addSubcommand((s) =>
          s.setName("attachments").addIntegerOption((o) => o.setName("count").setMinValue(1).setMaxValue(100))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "cleanup");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        await interaction.deferReply({ ephemeral: true });
        const sub = interaction.options.getSubcommand();
        const limit = interaction.options.getInteger("count") || 50;
        const msgs = await interaction.channel.messages.fetch({ limit: 100 });
        let filtered = [...msgs.values()];

        if (sub === "bots") filtered = filtered.filter((m) => m.author.bot);
        if (sub === "user") {
          const u = interaction.options.getUser("user");
          filtered = filtered.filter((m) => m.author.id === u.id);
        }
        if (sub === "links") filtered = filtered.filter((m) => /https?:\/\//i.test(m.content));
        if (sub === "attachments") filtered = filtered.filter((m) => m.attachments.size > 0);
        if (sub === "amount") filtered = filtered.slice(0, limit);
        else filtered = filtered.slice(0, limit);

        const twoWeeks = Date.now() - 14 * 86400000;
        const bulk = filtered.filter((m) => m.createdTimestamp > twoWeeks);
        const old = filtered.filter((m) => m.createdTimestamp <= twoWeeks);
        if (bulk.length) await interaction.channel.bulkDelete(bulk, true);
        for (const m of old) await m.delete().catch(() => {});

        await sendModLog(interaction.guild, "Purge", `${sub}: ${filtered.length} in #${interaction.channel.name}`, 0x5865f2);
        return interaction.editReply(`Deleted **${filtered.length}** messages (${sub}).`);
      },
    },
  ];
}

module.exports = { id: "cleanup", getSlashCommands };
