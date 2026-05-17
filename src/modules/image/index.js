const { SlashCommandBuilder, AttachmentBuilder } = require("discord.js");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("image")
        .setDescription("Image tools (discord-js-bot generators port, SFW)")
        .addSubcommand((s) =>
          s
            .setName("meme")
            .addStringOption((o) => o.setName("top").setRequired(true))
            .addStringOption((o) => o.setName("bottom").setRequired(true))
            .addAttachmentOption((o) => o.setName("image"))
        )
        .addSubcommand((s) => s.setName("invert").addUserOption((o) => o.setName("user")))
        .addSubcommand((s) => s.setName("greyscale").addUserOption((o) => o.setName("user"))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "image");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        await interaction.deferReply();
        const sub = interaction.options.getSubcommand();

        if (sub === "meme") {
          const top = interaction.options.getString("top").toUpperCase();
          const bottom = interaction.options.getString("bottom").toUpperCase();
          const att = interaction.options.getAttachment("image");
          const url = att?.url || interaction.user.displayAvatarURL({ extension: "png", size: 512 });
          const img = await loadImage(url);
          const canvas = createCanvas(img.width, img.height);
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0);
          ctx.fillStyle = "white";
          ctx.strokeStyle = "black";
          ctx.textAlign = "center";
          ctx.lineWidth = 4;
          const fs = Math.floor(img.width / 10);
          ctx.font = `bold ${fs}px sans-serif`;
          const draw = (text, y) => {
            ctx.strokeText(text, img.width / 2, y);
            ctx.fillText(text, img.width / 2, y);
          };
          draw(top, fs + 10);
          draw(bottom, img.height - 20);
          const buf = canvas.toBuffer("image/png");
          return interaction.editReply({ files: [new AttachmentBuilder(buf, { name: "meme.png" })] });
        }

        const user = interaction.options.getUser("user") || interaction.user;
        const avatar = await loadImage(user.displayAvatarURL({ extension: "png", size: 256 }));
        const canvas = createCanvas(256, 256);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(avatar, 0, 0, 256, 256);
        if (sub === "invert") {
          const d = ctx.getImageData(0, 0, 256, 256);
          for (let i = 0; i < d.data.length; i += 4) {
            d.data[i] = 255 - d.data[i];
            d.data[i + 1] = 255 - d.data[i + 1];
            d.data[i + 2] = 255 - d.data[i + 2];
          }
          ctx.putImageData(d, 0, 0);
        }
        if (sub === "greyscale") {
          const d = ctx.getImageData(0, 0, 256, 256);
          for (let i = 0; i < d.data.length; i += 4) {
            const avg = (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3;
            d.data[i] = d.data[i + 1] = d.data[i + 2] = avg;
          }
          ctx.putImageData(d, 0, 0);
        }
        const buf = canvas.toBuffer("image/png");
        return interaction.editReply({ files: [new AttachmentBuilder(buf, { name: "image.png" })] });
      },
    },
  ];
}

module.exports = { id: "image", getSlashCommands };
