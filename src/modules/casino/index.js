const { SlashCommandBuilder } = require("discord.js");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("casino")
        .setDescription("Casino games (Jumper-Plugins port)")
        .addSubcommand((s) =>
          s.setName("slots").addIntegerOption((o) => o.setName("bet").setRequired(true).setMinValue(10))
        )
        .addSubcommand((s) =>
          s.setName("roulette").addIntegerOption((o) => o.setName("bet").setRequired(true).setMinValue(10))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "casino");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const bet = interaction.options.getInteger("bet");
        const { getDb } = require("../../core/database");
        const db = getDb();
        const row = db.prepare("SELECT balance FROM economy WHERE guild_id=? AND user_id=?").get(interaction.guildId, interaction.user.id);
        const bal = row?.balance ?? 0;
        if (bal < bet) return interaction.reply({ content: "Not enough coins. Use /daily first.", ephemeral: true });
        const sub = interaction.options.getSubcommand();
        const win = Math.random() < (sub === "slots" ? 0.28 : 0.45);
        const delta = win ? bet : -bet;
        if (row) db.prepare("UPDATE economy SET balance=balance+? WHERE guild_id=? AND user_id=?").run(delta, interaction.guildId, interaction.user.id);
        else if (win) db.prepare("INSERT INTO economy (guild_id, user_id, balance) VALUES (?,?,?)").run(interaction.guildId, interaction.user.id, bet);
        if (sub === "slots") {
          const reels = ["🍒", "🍋", "💎", "7️⃣"];
          const spin = [0, 1, 2].map(() => reels[Math.floor(Math.random() * reels.length)]);
          return interaction.reply(`${spin.join(" | ")}\n${win ? `Won **${bet * 2}**!` : `Lost **${bet}**`}`);
        }
        const color = Math.random() < 0.5 ? "red" : "black";
        return interaction.reply(`Ball on **${color}** – ${win ? `+${bet * 2}` : `-${bet}`}`);
      },
    },
  ];
}

module.exports = { id: "casino", getSlashCommands };
