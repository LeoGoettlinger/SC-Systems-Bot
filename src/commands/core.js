const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');

const configManager = require('../core/configManager');
const keySystem = require('../core/keySystem');
const i18n = require('../core/i18n');
const policyChecker = require('../core/policyChecker');

const CREDITS = [
  '**SC-Systems Bot** – Ultimate Purpose Discord Bot! Made by **SampleCraft!**',
  '',
  'Integrated & ported from open-source projects:',
  '• [Multipurpose-discord-bot](https://github.com/Tomato6966/Multipurpose-discord-bot) (Tomato6966)',
  '• [discord-js-bot](https://github.com/saiteja-madha/discord-js-bot) (Sai Teja M)',
  '• [discord.js-ModerationBot](https://github.com/discordjs/discord.js)',
  '• [SupportBot](https://github.com/Sayrix/SupportBot)',
  '• [MusicBot](https://github.com/SudhanPlayz/MusicBot)',
  '• [GiveawayBot](https://github.com/rblxiannyth/giveaway-bot)',
  '• [Welcome-Bot](https://github.com/BluMintDevelopment/Welcome-Bot)',
  '• [automod-bot-2](https://github.com/TFAGaming/Discord-Automod-Bot)',
  '• [Red-DiscordBot](https://github.com/Cog-Creators/Red-DiscordBot) (Python → ported)',
  '• [Villager-Bot](https://github.com/MysteryPancake/Villager-Bot) (Python → ported)',
  '• [minecraft-discord-bot](https://github.com/kevlar-dev/minecraft-discord-bot)',
  '• **Jumper-Plugins-3** (casino/shop) | **bot-indev-4.0.2** (GAwesomeBot patterns)',
  '• **Vortex**, **BlockBot**, **Discord-Bot-main**, **Discord-Support-Bot**',
  '• **MCServerDiscordBot**, **slime_server** (Python MC cogs)',
  '• Full source extracts: `source-archive/` (23 bots)',
  '',
  'MIT licensed components retain their original licenses.',
];

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName('activate')
        .setDescription('Activate this server with a free key')
        .setDescriptionLocalization('de', 'Server mit kostenlosem Key aktivieren')
        .addStringOption(o => o.setName('key').setDescription('Activation key').setRequired(true)),
      async execute(interaction, client) {
        if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
          return interaction.reply({
            content: i18n.t(interaction.guildId, 'no_permission'),
            ephemeral: true,
          });
        }
        const key = interaction.options.getString('key').trim().toUpperCase();
        const result = keySystem.redeemKey(interaction.guildId, key);
        if (!result.ok) {
          const map = {
            invalid: 'key_invalid',
            expired: 'key_expired',
            limit: 'key_limit',
            disabled: 'key_disabled',
            policy: 'key_policy',
            already: 'activated_ok',
          };
          if (result.error === 'policy' && result.violations) {
            policyChecker.handleViolation(client, interaction.guild, result.violations);
          }
          return interaction.reply({
            content: i18n.t(interaction.guildId, map[result.error] || 'key_invalid'),
            ephemeral: true,
          });
        }
        const moduleLoader = require('../loaders/moduleLoader');
        await moduleLoader.registerGuildCommands(client, interaction.guildId);
        const modNote = result.modules?.length
          ? i18n.t(interaction.guildId, 'activated_modules', { modules: result.modules.join(', ') })
          : i18n.t(interaction.guildId, 'activated_modules', { modules: 'ALL' });
        return interaction.reply({
          content: `${i18n.t(interaction.guildId, 'activated_ok')}\n${modNote}`,
        });
      },
    },
    {
      data: new SlashCommandBuilder()
        .setName('help')
        .setDescription('Show available commands & modules on this server')
        .setDescriptionLocalization('de', 'Verfügbare Befehle & Module anzeigen'),
      async execute(interaction, client) {
        const { buildHelpEmbed } = require('../core/interactionHelpers');
        return interaction.reply({
          embeds: [buildHelpEmbed(interaction.guildId, client)],
          ephemeral: true,
        });
      },
    },
    {
      data: new SlashCommandBuilder()
        .setName('credits')
        .setDescription('Show bot credits & sources')
        .setDescriptionLocalization('de', 'Credits & Quellen anzeigen'),
      async execute(interaction) {
        const embed = new EmbedBuilder()
          .setTitle(i18n.t(interaction.guildId, 'credits_title'))
          .setDescription(CREDITS.join('\n'))
          .setColor(0x5865f2);
        return interaction.reply({ embeds: [embed] });
      },
    },
    {
      data: new SlashCommandBuilder()
        .setName('language')
        .setDescription('Set server language (de/en)')
        .setDescriptionLocalization('de', 'Serversprache setzen')
        .addStringOption(o =>
          o
            .setName('lang')
            .setDescription('de or en')
            .setRequired(true)
            .addChoices({ name: 'Deutsch', value: 'de' }, { name: 'English', value: 'en' })
        ),
      async execute(interaction) {
        if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
          return interaction.reply({
            content: i18n.t(interaction.guildId, 'no_permission'),
            ephemeral: true,
          });
        }
        const lang = interaction.options.getString('lang');
        const cfg = configManager.getServerConfig(interaction.guildId);
        cfg.language = lang;
        configManager.saveServerConfig(interaction.guildId, cfg);
        return interaction.reply({ content: `Language: **${lang}**`, ephemeral: true });
      },
    },
    {
      data: new SlashCommandBuilder()
        .setName('prefix')
        .setDescription('Configure prefix commands')
        .setDescriptionLocalization('de', 'Prefix-Befehle konfigurieren')
        .addSubcommand(s => s.setName('enable').setDescription('Enable prefix'))
        .addSubcommand(s =>
          s
            .setName('set')
            .setDescription('Set prefix character')
            .addStringOption(o =>
              o.setName('char').setDescription('Single char').setRequired(true).setMaxLength(3)
            )
        )
        .addSubcommand(s => s.setName('disable').setDescription('Disable prefix')),
      async execute(interaction) {
        if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
          return interaction.reply({
            content: i18n.t(interaction.guildId, 'no_permission'),
            ephemeral: true,
          });
        }
        const cfg = configManager.getServerConfig(interaction.guildId);
        const sub = interaction.options.getSubcommand();
        if (sub === 'enable') {
          cfg.prefix.enabled = true;
          configManager.saveServerConfig(interaction.guildId, cfg);
          return interaction.reply({ content: 'Prefix enabled.', ephemeral: true });
        }
        if (sub === 'disable') {
          cfg.prefix.enabled = false;
          configManager.saveServerConfig(interaction.guildId, cfg);
          return interaction.reply({ content: 'Prefix disabled.', ephemeral: true });
        }
        if (sub === 'set') {
          const ch = interaction.options.getString('char');
          cfg.prefix.char = ch;
          cfg.prefix.enabled = true;
          configManager.saveServerConfig(interaction.guildId, cfg);
          return interaction.reply({ content: `Prefix set to \`${ch}\``, ephemeral: true });
        }
      },
    },
  ];
}

function getPrefixCommands() {
  return {
    credits: async msg => {
      const embed = new EmbedBuilder()
        .setTitle('SC-Systems Bot – Credits')
        .setDescription(CREDITS.slice(0, 8).join('\n'))
        .setColor(0x5865f2);
      return msg.reply({ embeds: [embed] });
    },
    ping: async msg => msg.reply(`🏓 ${msg.client.ws.ping}ms`),
  };
}

module.exports = { getSlashCommands, getPrefixCommands, CREDITS };
