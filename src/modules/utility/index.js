const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const https = require("https");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("info")
        .setDescription("Info & tools (discord-js-bot information port)")
        .addSubcommand((s) => s.setName("ping"))
        .addSubcommand((s) => s.setName("bot"))
        .addSubcommand((s) => s.setName("server"))
        .addSubcommand((s) => s.setName("user").addUserOption((o) => o.setName("target")))
        .addSubcommand((s) => s.setName("avatar").addUserOption((o) => o.setName("user")))
        .addSubcommand((s) =>
          s
            .setName("embed")
            .addStringOption((o) => o.setName("title").setRequired(true))
            .addStringOption((o) => o.setName("description").setRequired(true))
        )
        .addSubcommand((s) =>
          s
            .setName("translate")
            .addStringOption((o) => o.setName("text").setRequired(true))
            .addStringOption((o) =>
              o.setName("to").setRequired(true).addChoices(
                { name: "en", value: "en" },
                { name: "de", value: "de" },
                { name: "fr", value: "fr" }
              )
            )
        )
        .addSubcommand((s) =>
          s.setName("weather").addStringOption((o) => o.setName("city").setRequired(true))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "utility");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sub = interaction.options.getSubcommand();

        if (sub === "ping") return interaction.reply(`🏓 ${interaction.client.ws.ping}ms`);
        if (sub === "bot") {
          const c = interaction.client;
          const embed = new EmbedBuilder()
            .setTitle("SC-Systems Bot")
            .setDescription("Ultimate Purpose Discord Bot! Made by SampleCraft!")
            .addFields(
              { name: "Servers", value: `${c.guilds.cache.size}`, inline: true },
              { name: "Ping", value: `${c.ws.ping}ms`, inline: true },
              { name: "RAM", value: `${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1)} MB`, inline: true }
            )
            .setColor(0x5865f2);
          return interaction.reply({ embeds: [embed] });
        }
        if (sub === "server") {
          const guild = interaction.guild;
          const embed = new EmbedBuilder()
            .setTitle(guild.name)
            .addFields(
              { name: "Members", value: `${guild.memberCount}`, inline: true },
              { name: "Channels", value: `${guild.channels.cache.size}`, inline: true },
              { name: "Roles", value: `${guild.roles.cache.size}`, inline: true }
            )
            .setThumbnail(guild.iconURL())
            .setColor(0x5865f2);
          return interaction.reply({ embeds: [embed] });
        }
        if (sub === "user") {
          const user = interaction.options.getUser("target") || interaction.user;
          const member = await interaction.guild.members.fetch(user.id);
          const embed = new EmbedBuilder()
            .setTitle(user.tag)
            .addFields(
              { name: "Joined", value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>`, inline: true },
              { name: "Created", value: `<t:${Math.floor(user.createdTimestamp / 1000)}:R>`, inline: true }
            )
            .setThumbnail(user.displayAvatarURL())
            .setColor(0x5865f2);
          return interaction.reply({ embeds: [embed] });
        }
        if (sub === "avatar") {
          const user = interaction.options.getUser("user") || interaction.user;
          return interaction.reply(user.displayAvatarURL({ size: 4096 }));
        }
        if (sub === "embed") {
          const embed = new EmbedBuilder()
            .setTitle(interaction.options.getString("title"))
            .setDescription(interaction.options.getString("description"))
            .setColor(0x5865f2);
          return interaction.reply({ embeds: [embed] });
        }
        if (sub === "translate") {
          await interaction.deferReply();
          const text = encodeURIComponent(interaction.options.getString("text"));
          const to = interaction.options.getString("to");
          const url = `https://api.mymemory.translated.net/get?q=${text}&langpair=auto|${to}`;
          const result = await new Promise((resolve) => {
            https.get(url, (res) => {
              let d = "";
              res.on("data", (c) => (d += c));
              res.on("end", () => {
                try {
                  resolve(JSON.parse(d).responseData?.translatedText);
                } catch {
                  resolve(null);
                }
              });
            }).on("error", () => resolve(null));
          });
          return interaction.editReply(result || "Failed.");
        }
        if (sub === "weather") {
          await interaction.deferReply();
          const city = encodeURIComponent(interaction.options.getString("city"));
          const url = `https://wttr.in/${city}?format=j1`;
          const data = await new Promise((resolve) => {
            https.get(url, (res) => {
              let d = "";
              res.on("data", (c) => (d += c));
              res.on("end", () => {
                try {
                  resolve(JSON.parse(d));
                } catch {
                  resolve(null);
                }
              });
            }).on("error", () => resolve(null));
          });
          if (!data) return interaction.editReply("City not found.");
          const cur = data.current_condition?.[0];
          return interaction.editReply(
            `**${interaction.options.getString("city")}**: ${cur?.temp_C}°C – ${cur?.weatherDesc?.[0]?.value || "?"}`
          );
        }
      },
    },
  ];
}

module.exports = { id: "utility", getSlashCommands };
