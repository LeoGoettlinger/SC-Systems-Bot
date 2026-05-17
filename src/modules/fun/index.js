const { SlashCommandBuilder } = require("discord.js");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("fun")
        .setDescription("Fun games (GAwesomeBot / Multipurpose / Villager port)")
        .addSubcommand((s) => s.setName("8ball").addStringOption((o) => o.setName("question").setRequired(true)))
        .addSubcommand((s) => s.setName("coinflip"))
        .addSubcommand((s) => s.setName("dice").addIntegerOption((o) => o.setName("sides").setMinValue(2).setMaxValue(100)))
        .addSubcommand((s) => s.setName("meme"))
        .addSubcommand((s) =>
          s
            .setName("rps")
            .addStringOption((o) =>
              o.setName("choice").setRequired(true).addChoices(
                { name: "rock", value: "rock" },
                { name: "paper", value: "paper" },
                { name: "scissors", value: "scissors" }
              )
            )
        )
        .addSubcommand((s) => s.setName("reverse").addStringOption((o) => o.setName("text").setRequired(true)))
        .addSubcommand((s) => s.setName("ascii").addStringOption((o) => o.setName("text").setRequired(true))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "fun");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sub = interaction.options.getSubcommand();
        if (sub === "8ball") {
          const a = ["Yes", "No", "Maybe", "Absolutely", "Never", "Ask later"];
          return interaction.reply(`🎱 ${a[Math.floor(Math.random() * a.length)]}`);
        }
        if (sub === "coinflip") return interaction.reply(Math.random() < 0.5 ? "Heads" : "Tails");
        if (sub === "dice") {
          const sides = interaction.options.getInteger("sides") || 6;
          return interaction.reply(`🎲 ${Math.floor(Math.random() * sides) + 1}`);
        }
        if (sub === "meme") {
          const m = ["When the bot works first try", "Discord devs watching", "SampleCraft moment"];
          return interaction.reply(m[Math.floor(Math.random() * m.length)]);
        }
        if (sub === "rps") {
          const choices = ["rock", "paper", "scissors"];
          const bot = choices[Math.floor(Math.random() * 3)];
          const user = interaction.options.getString("choice");
          const win = (user === "rock" && bot === "scissors") || (user === "paper" && bot === "rock") || (user === "scissors" && bot === "paper");
          return interaction.reply(`You **${user}** | Bot **${bot}** → ${user === bot ? "Tie" : win ? "Win" : "Lose"}`);
        }
        if (sub === "reverse") {
          const t = interaction.options.getString("text");
          return interaction.reply(t.split("").reverse().join(""));
        }
        if (sub === "ascii") {
          const t = interaction.options.getString("text").toUpperCase();
          return interaction.reply("```\n" + t + "\n```");
        }
      },
    },
  ];
}

function getPrefixCommands() {
  return {
    "8ball": async (msg, args) => {
      const g = moduleGuard(msg.guild.id, "fun");
      if (!g.ok) return msg.reply(g.message);
      return msg.reply(["Yes", "No", "Maybe"][Math.floor(Math.random() * 3)]);
    },
  };
}

module.exports = { id: "fun", getSlashCommands, getPrefixCommands };
