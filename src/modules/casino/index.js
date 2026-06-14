const { SlashCommandBuilder } = require("discord.js");
const { balance, tryBet, addBalance } = require("../../core/economyHelpers");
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
        )
        .addSubcommand((s) =>
          s.setName("blackjack").addIntegerOption((o) => o.setName("bet").setRequired(true).setMinValue(10))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "casino");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const bet = interaction.options.getInteger("bet");
        const check = tryBet(interaction.guildId, interaction.user.id, bet);
        if (!check.ok) return interaction.reply({ content: check.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();
        if (sub === "slots") {
          const reels = ["🍒", "🍋", "💎", "7️⃣"];
          const spin = [0, 1, 2].map(() => reels[Math.floor(Math.random() * reels.length)]);
          const win = spin[0] === spin[1] && spin[1] === spin[2];
          addBalance(interaction.guildId, interaction.user.id, win ? bet : -bet);
          return interaction.reply(`${spin.join(" | ")}\n${win ? `JACKPOT! **+${bet}**` : `Lost **${bet}**`}`);
        }
        if (sub === "roulette") {
          const color = Math.random() < 0.5 ? "red" : "black";
          const pick = Math.random() < 0.5 ? "red" : "black";
          const win = color === pick;
          addBalance(interaction.guildId, interaction.user.id, win ? bet : -bet);
          return interaction.reply(`Ball: **${color}** (you picked **${pick}**) – ${win ? `+${bet}` : `-${bet}`}`);
        }
        const draw = () => Math.min(10, Math.floor(Math.random() * 10) + 2);
        const player = [draw(), draw()];
        let dealer = [draw(), draw()];
        const total = (h) => h.reduce((a, b) => a + b, 0);
        while (total(player) < 17 && Math.random() < 0.6) player.push(draw());
        while (total(dealer) < 17) dealer.push(draw());
        const p = total(player);
        const d = total(dealer);
        let win = false;
        if (p <= 21 && (d > 21 || p > d)) win = true;
        if (p > 21) win = false;
        addBalance(interaction.guildId, interaction.user.id, win ? bet : -bet);
        return interaction.reply(
          `You: **${p}** [${player.join("+")}]\nDealer: **${d}** [${dealer.join("+")}]\n${win ? `Win **+${bet}**` : `Lose **-${bet}**`}\nWallet: **${balance(interaction.guildId, interaction.user.id)}**`
        );
      },
    },
  ];
}

module.exports = { id: "casino", getSlashCommands };
