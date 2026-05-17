const { SlashCommandBuilder } = require("discord.js");
const { moduleGuard } = require("../../core/moduleUtils");

const QUESTIONS = require("../../core/triviaData");

const active = new Map();

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder().setName("trivia").setDescription("Start a trivia question (Red-DiscordBot port)"),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "trivia");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const item = QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)];
        active.set(interaction.channelId, item);
        setTimeout(() => active.delete(interaction.channelId), 30_000);
        return interaction.reply(`❓ ${item.q}\nReply in chat within 30s!`);
      },
    },
  ];
}

function registerEvents(client) {
  client.on("messageCreate", async (msg) => {
    if (!msg.guild || msg.author.bot) return;
    const item = active.get(msg.channel.id);
    if (!item) return;
    if (item.a.some((a) => msg.content.toLowerCase().includes(a))) {
      active.delete(msg.channel.id);
      await msg.reply(`✅ Correct, ${msg.author}!`);
    }
  });
}

module.exports = { id: "trivia", getSlashCommands, registerEvents };
