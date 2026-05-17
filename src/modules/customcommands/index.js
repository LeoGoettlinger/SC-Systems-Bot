const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { getDb } = require("../../core/database");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("cc")
        .setDescription("Custom commands (Red-DiscordBot customcom port)")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((s) =>
          s.setName("add").addStringOption((o) => o.setName("name").setRequired(true)).addStringOption((o) => o.setName("response").setRequired(true))
        )
        .addSubcommand((s) => s.setName("remove").addStringOption((o) => o.setName("name").setRequired(true)))
        .addSubcommand((s) => s.setName("list").setDescription("List custom commands"))
        .addSubcommand((s) =>
          s
            .setName("embed")
            .addStringOption((o) => o.setName("name").setRequired(true))
            .addStringOption((o) => o.setName("title").setRequired(true))
            .addStringOption((o) => o.setName("description").setRequired(true))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "customcommands");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const db = getDb();
        const sub = interaction.options.getSubcommand();
        if (sub === "add") {
          const name = interaction.options.getString("name").toLowerCase();
          const response = interaction.options.getString("response");
          db.prepare("INSERT OR REPLACE INTO custom_commands (guild_id, name, response) VALUES (?,?,?)").run(
            interaction.guildId,
            name,
            response
          );
          return interaction.reply({ content: `Command \`${name}\` saved.`, ephemeral: true });
        }
        if (sub === "remove") {
          const name = interaction.options.getString("name").toLowerCase();
          db.prepare("DELETE FROM custom_commands WHERE guild_id=? AND name=?").run(interaction.guildId, name);
          return interaction.reply({ content: `Removed \`${name}\``, ephemeral: true });
        }
        if (sub === "embed") {
          const name = interaction.options.getString("name").toLowerCase();
          const payload = JSON.stringify({
            type: "embed",
            title: interaction.options.getString("title"),
            description: interaction.options.getString("description"),
          });
          db.prepare("INSERT OR REPLACE INTO custom_commands (guild_id, name, response) VALUES (?,?,?)").run(
            interaction.guildId,
            name,
            payload
          );
          return interaction.reply({ content: `Embed command \`${name}\` saved.`, ephemeral: true });
        }
        const rows = db.prepare("SELECT name FROM custom_commands WHERE guild_id=?").all(interaction.guildId);
        return interaction.reply({ content: rows.map((r) => `\`${r.name}\``).join(", ") || "None.", ephemeral: true });
      },
    },
  ];
}

function registerEvents(client) {
  client.on("messageCreate", async (msg) => {
    if (!msg.guild || msg.author.bot || !msg.content.startsWith("!")) return;
    const g = moduleGuard(msg.guild.id, "customcommands");
    if (!g.ok) return;
    const name = msg.content.slice(1).split(/\s+/)[0].toLowerCase();
    const row = getDb().prepare("SELECT response FROM custom_commands WHERE guild_id=? AND name=?").get(msg.guild.id, name);
    if (!row) return;
    try {
      const parsed = JSON.parse(row.response);
      if (parsed.type === "embed") {
        const { EmbedBuilder } = require("discord.js");
        return msg.reply({
          embeds: [new EmbedBuilder().setTitle(parsed.title).setDescription(parsed.description).setColor(0x5865f2)],
        });
      }
    } catch {
      /* plain text */
    }
    msg.reply(row.response.replace("{user}", msg.author.toString())).catch(() => {});
  });
}

module.exports = { id: "customcommands", getSlashCommands, registerEvents };
