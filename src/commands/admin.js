const { SlashCommandBuilder } = require('discord.js');

const configManager = require('../core/configManager');
const keySystem = require('../core/keySystem');
const policyChecker = require('../core/policyChecker');
const { isAdminGuild, isAdminUser } = require('../core/helpers');
const moduleLoader = require('../loaders/moduleLoader');
const i18n = require('../core/i18n');

function adminCheck(interaction) {
  const cfg = configManager.cache.config;
  if (!isAdminGuild(interaction.guildId, cfg)) {
    return i18n.t(interaction.guildId, 'admin_only');
  }
  if (!isAdminUser(interaction.member, cfg)) {
    return i18n.t(interaction.guildId, 'no_permission');
  }
  return null;
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName('key')
        .setDescription('[Admin] Manage activation keys')
        .addSubcommand(s =>
          s
            .setName('generate')
            .setDescription('Generate a free activation key')
            .addIntegerOption(o =>
              o.setName('servers').setDescription('Max servers').setRequired(true)
            )
            .addStringOption(o => o.setName('expires').setDescription('ISO date or empty'))
            .addStringOption(o => o.setName('description').setDescription('Note'))
            .addStringOption(o =>
              o
                .setName('modules')
                .setDescription("Comma list e.g. moderation,music or 'all' for full bot")
            )
        )
        .addSubcommand(s =>
          s
            .setName('disable')
            .setDescription('Disable a key')
            .addStringOption(o => o.setName('code').setRequired(true))
        )
        .addSubcommand(s => s.setName('list').setDescription('List keys')),
      async execute(interaction) {
        const err = adminCheck(interaction);
        if (err) return interaction.reply({ content: err, ephemeral: true });
        const sub = interaction.options.getSubcommand();
        if (sub === 'generate') {
          const max = interaction.options.getInteger('servers');
          const exp = interaction.options.getString('expires') || null;
          const desc = interaction.options.getString('description') || '';
          const modules = interaction.options.getString('modules') || 'all';
          const result = keySystem.createKey({
            maxServers: max,
            expiresAt: exp,
            description: desc,
            modules,
          });
          if (!result.ok) {
            policyChecker.handleViolation(interaction.client, interaction.guild, result.violations);
            return interaction.reply({ content: result.violations.join('\n'), ephemeral: true });
          }
          const modLabel = result.entry.modules?.length ? result.entry.modules.join(', ') : 'ALL';
          return interaction.reply({
            content: `Key: \`${result.code}\` | Servers: ${max} | Modules: ${modLabel}\n${desc || ''}`,
            ephemeral: true,
          });
        }
        if (sub === 'disable') {
          const code = interaction.options.getString('code').trim().toUpperCase();
          keySystem.deactivateKey(code);
          return interaction.reply({ content: `Disabled \`${code}\``, ephemeral: true });
        }
        if (sub === 'list') {
          const keys = keySystem.getKeys();
          const lines = Object.entries(keys).map(([k, v]) => {
            const mods = v.modules?.length ? v.modules.join(',') : 'ALL';
            return `\`${k}\` – ${v.redemptions?.length || 0}/${v.max_servers} – ${mods} – ${v.disabled ? 'OFF' : 'ON'}`;
          });
          return interaction.reply({
            content: lines.length ? lines.join('\n') : 'No keys.',
            ephemeral: true,
          });
        }
      },
    },
    {
      data: new SlashCommandBuilder()
        .setName('module')
        .setDescription('[Admin] Toggle modules globally or per server')
        .addSubcommand(s =>
          s
            .setName('global')
            .setDescription('Enable/disable globally')
            .addStringOption(o => o.setName('name').setRequired(true))
            .addBooleanOption(o => o.setName('enabled').setRequired(true))
        )
        .addSubcommand(s =>
          s
            .setName('server')
            .setDescription('Enable/disable on a server')
            .addStringOption(o => o.setName('guild_id').setRequired(true))
            .addStringOption(o => o.setName('name').setRequired(true))
            .addBooleanOption(o => o.setName('enabled').setRequired(true))
        ),
      async execute(interaction, client) {
        const err = adminCheck(interaction);
        if (err) return interaction.reply({ content: err, ephemeral: true });
        const sub = interaction.options.getSubcommand();
        if (sub === 'global') {
          const name = interaction.options.getString('name');
          const enabled = interaction.options.getBoolean('enabled');
          const mods = configManager.cache.modules;
          if (!mods.modules[name])
            return interaction.reply({ content: 'Unknown module.', ephemeral: true });
          mods.modules[name].enabled = enabled;
          configManager.writeYaml(
            require('path').join(require('../core/paths').CONFIG, 'modules.yml'),
            mods
          );
          configManager.loadAll();
          await moduleLoader.reloadAll(client);
          return interaction.reply({
            content: `${name} globally ${enabled ? 'on' : 'off'}`,
            ephemeral: true,
          });
        }
        if (sub === 'server') {
          const gid = interaction.options.getString('guild_id');
          const name = interaction.options.getString('name');
          const enabled = interaction.options.getBoolean('enabled');
          const sc = configManager.getServerConfig(gid);
          sc.modules = sc.modules || {};
          sc.modules[name] = { ...(sc.modules[name] || {}), enabled };
          configManager.saveServerConfig(gid, sc);
          await moduleLoader.registerGuildCommands(client, gid).catch(() => {});
          return interaction.reply({ content: `${name} on ${gid}: ${enabled}`, ephemeral: true });
        }
      },
    },
    {
      data: new SlashCommandBuilder()
        .setName('broadcast')
        .setDescription('[Admin] Message all activated servers')
        .addStringOption(o => o.setName('message').setDescription('Content').setRequired(true))
        .addStringOption(o =>
          o.setName('schedule').setDescription("Cron: '2026-05-18T12:00:00' ISO")
        ),
      async execute(interaction, client) {
        const err = adminCheck(interaction);
        if (err) return interaction.reply({ content: err, ephemeral: true });
        const message = interaction.options.getString('message');
        const schedule = interaction.options.getString('schedule');
        const run = async () => {
          let sent = 0;
          for (const [, guild] of client.guilds.cache) {
            if (!keySystem.isGuildActivated(guild.id)) continue;
            const sc = configManager.getServerConfig(guild.id);
            const chId =
              sc.setup_channel_id || configManager.cache.config?.admin?.broadcast_channel_id;
            const ch = chId ? guild.channels.cache.get(chId) : guild.systemChannel;
            if (ch?.isTextBased()) {
              await ch.send({ content: message }).catch(() => {});
              sent++;
            }
          }
          return sent;
        };
        if (schedule) {
          const when = new Date(schedule).getTime() - Date.now();
          if (when < 0) return interaction.reply({ content: 'Invalid schedule.', ephemeral: true });
          setTimeout(() => run(), when);
          return interaction.reply({
            content: `Scheduled in ${Math.round(when / 1000)}s`,
            ephemeral: true,
          });
        }
        const sent = await run();
        return interaction.reply({ content: `Sent to ${sent} servers.`, ephemeral: true });
      },
    },
  ];
}

module.exports = { getSlashCommands };
