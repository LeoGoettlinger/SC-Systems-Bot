const { SlashCommandBuilder, AttachmentBuilder } = require("discord.js");
const { moduleGuard } = require("../../core/moduleUtils");
const effects = require("../../core/imageEffects");

function getSlashCommands() {
  const filterChoices = effects.FILTERS.map((f) => ({ name: f, value: f }));
  const genChoices = effects.GENERATORS.map((g) => ({ name: g, value: g }));

  return [
    {
      data: new SlashCommandBuilder()
        .setName("image")
        .setDescription("Image tools – local canvas (SFW, no API key)")
        .addSubcommand((s) =>
          s
            .setName("meme")
            .addStringOption((o) => o.setName("top").setRequired(true))
            .addStringOption((o) => o.setName("bottom").setRequired(true))
            .addAttachmentOption((o) => o.setName("image"))
        )
        .addSubcommand((s) =>
          s
            .setName("filter")
            .addStringOption((o) => o.setName("name").setRequired(true).addChoices(...filterChoices))
            .addUserOption((o) => o.setName("user"))
            .addAttachmentOption((o) => o.setName("image"))
        )
        .addSubcommand((s) =>
          s
            .setName("generator")
            .addStringOption((o) => o.setName("name").setRequired(true).addChoices(...genChoices))
            .addUserOption((o) => o.setName("user"))
            .addStringOption((o) => o.setName("subtitle"))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "image");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        await interaction.deferReply();
        const sub = interaction.options.getSubcommand();

        if (sub === "meme") {
          const att = interaction.options.getAttachment("image");
          const url = att?.url || interaction.user.displayAvatarURL({ extension: "png", size: 512 });
          const buf = await effects.renderMeme(
            interaction.options.getString("top"),
            interaction.options.getString("bottom"),
            url
          );
          return interaction.editReply({ files: [new AttachmentBuilder(buf, { name: "meme.png" })] });
        }

        if (sub === "filter") {
          const user = interaction.options.getUser("user") || interaction.user;
          const att = interaction.options.getAttachment("image");
          const url = att?.url || user.displayAvatarURL({ extension: "png", size: 512 });
          const buf = await effects.renderFilter(interaction.options.getString("name"), url);
          return interaction.editReply({ files: [new AttachmentBuilder(buf, { name: "filter.png" })] });
        }

        const user = interaction.options.getUser("user") || interaction.user;
        const name = interaction.options.getString("name");
        let buf;
        if (name === "wanted") buf = await effects.renderWanted(user, interaction.options.getString("subtitle"));
        else if (name === "jail") buf = await effects.renderJail(user);
        else if (name === "stonk") buf = await effects.renderStonk(user);
        else buf = await effects.renderTrash(user);
        return interaction.editReply({ files: [new AttachmentBuilder(buf, { name: `${name}.png` })] });
      },
    },
  ];
}

module.exports = { id: "image", getSlashCommands };
