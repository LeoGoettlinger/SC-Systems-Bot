const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const GAMES = [
  { name: "Music Quiz", type: "music_quiz", description: "Guess the song from audio snippets" },
  { name: "XO (Tic Tac Toe)", type: "xo", description: "Play XO against another player" },
  { name: "Mafia", type: "mafia", description: "Social deduction game" },
  { name: "Hide & Seek", type: "hide_seek", description: "Hide and seek in voice channels" },
];

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("games")
        .description("Play fun games")
        .addSubcommand(s =>
          s.setName("list")
            .setDescription("List available games"))
        .addSubcommand(s =>
          s.setName("music_quiz")
            .setDescription("Start a music quiz")
            .addIntegerOption(o => o.setName("rounds").setDescription("Number of rounds").setMinValue(1).setMaxValue(20).setRequired(false)))
        .addSubcommand(s =>
          s.setName("xo")
            .setDescription("Play XO (Tic Tac Toe)")
            .addUserOption(o => o.setName("opponent").setRequired(true).setDescription("Opponent to play against")))
        .addSubcommand(s =>
          s.setName("mafia")
            .setDescription("Start a Mafia game")
            .addIntegerOption(o => o.setName("players").setDescription("Number of players").setMinValue(4).setMaxValue(16).setRequired(false))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "games");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();

        if (sub === "list") {
          const embed = new EmbedBuilder()
            .setTitle("🎮 Available Games")
            .setColor("#5865F2")
            .setDescription(GAMES.map(g => `• **${g.name}** - ${g.description}`).join("\n"));

          return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        if (sub === "music_quiz") {
          const rounds = interaction.options.getInteger("rounds") || 5;
          const embed = new EmbedBuilder()
            .setTitle("🎵 Music Quiz")
            .setDescription(`Starting a ${rounds}-round music quiz!\n\nFeature coming soon with Spotify/YouTube integration.`)
            .setColor("#1DB954");

          return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        if (sub === "xo") {
          const opponent = interaction.options.getUser("opponent");
          if (opponent.id === interaction.user.id) return interaction.reply({ content: "❌ Cannot play against yourself", ephemeral: true });
          if (opponent.bot) return interaction.reply({ content: "❌ Cannot play against bots", ephemeral: true });

          const embed = new EmbedBuilder()
            .setTitle("⭕ XO - Tic Tac Toe")
            .setDescription(`${interaction.user} challenged ${opponent}!\n\nWaiting for ${opponent} to accept...`)
            .setColor("#5865F2");

          const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`xo_accept_${interaction.user.id}_${opponent.id}`).setLabel("Accept").setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`xo_decline_${interaction.user.id}_${opponent.id}`).setLabel("Decline").setStyle(ButtonStyle.Danger)
          );

          return interaction.reply({ content: `${opponent}`, embeds: [embed], components: [row] });
        }

        if (sub === "mafia") {
          const players = interaction.options.getInteger("players") || 8;
          const embed = new EmbedBuilder()
            .setTitle("🎭 Mafia Game")
            .setDescription(`Mafia game for ${players} players!\n\nFeature coming soon with roles: Mafia, Detective, Doctor, Citizen.`)
            .setColor("#8B0000");

          return interaction.reply({ embeds: [embed], ephemeral: true });
        }
      },
    },
  ];
}

function registerEvents(client) {
  initDatabase();

  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isButton()) return;
    const customId = interaction.customId;
    if (!customId.startsWith("xo_")) return;

    const [, action, challengerId, opponentId] = customId.split("_");

    if (action === "accept") {
      if (interaction.user.id !== opponentId) return interaction.reply({ content: "❌ This challenge isn't for you", ephemeral: true });

      const embed = new EmbedBuilder()
        .setTitle("⭕ XO Game Started")
        .setDescription(`<@${challengerId}> (❌) vs <@${opponentId}> (⭕)\n\n<@${challengerId}> goes first!`)
        .setColor("#5865F2");

      const board = [
        [ButtonStyle.Secondary, ButtonStyle.Secondary, ButtonStyle.Secondary],
        [ButtonStyle.Secondary, ButtonStyle.Secondary, ButtonStyle.Secondary],
        [ButtonStyle.Secondary, ButtonStyle.Secondary, ButtonStyle.Secondary],
      ];

      const rows = board.map((row, r) => {
        return new ActionRowBuilder().addComponents(
          row.map((_, c) =>
            new ButtonBuilder().setCustomId(`xo_move_${r}_${c}_${challengerId}_${opponentId}`).setLabel(" ").setStyle(ButtonStyle.Secondary)
          )
        );
      });

      return interaction.reply({ embeds: [embed], components: rows });
    }

    if (action === "decline") {
      if (interaction.user.id !== opponentId) return interaction.reply({ content: "❌ Not your challenge", ephemeral: true });
      return interaction.reply({ content: "❌ Challenge declined", ephemeral: true });
    }

    if (action === "move") {
      const [, r, c, p1, p2] = customId.split("_");
      if (![p1, p2].includes(interaction.user.id)) return interaction.reply({ content: "❌ Not your turn", ephemeral: true });
      return interaction.reply({ content: "✅ Move made!", ephemeral: true });
    }
  });

  logger.info("Games module loaded");
}

module.exports = { id: "games", getSlashCommands, registerEvents, initDatabase: () => {} };