const { SlashCommandBuilder } = require("discord.js");
const { getDb } = require("../../core/database");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("rep")
        .setDescription("Reputation +/- (discord-js-bot port)")
        .addUserOption((o) => o.setName("user").setRequired(true))
        .addStringOption((o) => o.setName("type").setRequired(true).addChoices({ name: "give", value: "give" }, { name: "view", value: "view" })),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "reputation");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const user = interaction.options.getUser("user");
        const type = interaction.options.getString("type");
        const db = getDb();
        if (type === "view") {
          const count = db
            .prepare("SELECT COUNT(*) as c FROM reputation WHERE guild_id=? AND target_id=?")
            .get(interaction.guildId, user.id).c;
          return interaction.reply({ content: `${user.tag} has **${count}** rep.` });
        }
        if (user.id === interaction.user.id) return interaction.reply({ content: "Not yourself.", ephemeral: true });
        const recent = db
          .prepare("SELECT created_at FROM reputation WHERE guild_id=? AND user_id=? ORDER BY created_at DESC LIMIT 1")
          .get(interaction.guildId, interaction.user.id);
        if (recent && Date.now() - recent.created_at < 43200000) {
          return interaction.reply({ content: "You can rep every 12h.", ephemeral: true });
        }
        db.prepare("INSERT INTO reputation (guild_id, user_id, target_id, created_at) VALUES (?,?,?,?)").run(
          interaction.guildId,
          interaction.user.id,
          user.id,
          Date.now()
        );
        return interaction.reply({ content: `Gave +1 rep to **${user.tag}**` });
      },
    },
  ];
}

module.exports = { id: "reputation", getSlashCommands };
