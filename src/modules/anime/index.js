const { SlashCommandBuilder } = require("discord.js");
const https = require("https");
const { moduleGuard } = require("../../core/moduleUtils");

function neko(type) {
  return new Promise((resolve) => {
    https.get(`https://nekos.best/api/v2/${type}`, (res) => {
      let d = "";
      res.on("data", (c) => (d += c));
      res.on("end", () => {
        try {
          const j = JSON.parse(d);
          resolve(j.results?.[0]?.url);
        } catch {
          resolve(null);
        }
      });
    }).on("error", () => resolve(null));
  });
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("anime")
        .setDescription("SFW anime images (discord-js-bot / nekos port)")
        .addStringOption((o) =>
          o
            .setName("type")
            .addChoices(
              { name: "hug", value: "hug" },
              { name: "pat", value: "pat" },
              { name: "wave", value: "wave" },
              { name: "happy", value: "happy" }
            )
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "anime");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const type = interaction.options.getString("type") || "hug";
        const url = await neko(type);
        if (!url) return interaction.reply({ content: "Could not fetch image.", ephemeral: true });
        return interaction.reply({ content: url });
      },
    },
  ];
}

module.exports = { id: "anime", getSlashCommands };
