const { EmbedBuilder } = require('discord.js');

const moduleLoader = require('../loaders/moduleLoader');

const configManager = require('./configManager');
const keySystem = require('./keySystem');
const i18n = require('./i18n');

async function replyError(interaction, message, ephemeral = true) {
  const payload = { content: message, ephemeral };
  if (interaction.deferred || interaction.replied)
    return interaction.followUp(payload).catch(() => {});
  return interaction.reply(payload).catch(() => {});
}

async function replySuccess(interaction, message, ephemeral = false) {
  return replyError(interaction, message, ephemeral);
}

function buildHelpEmbed(guildId, client) {
  const licensed = keySystem.getLicensedModules(guildId);
  const modText =
    licensed === null
      ? i18n.t(guildId, 'help_all_modules')
      : licensed.length
        ? licensed.map(m => `\`${m}\``).join(', ')
        : i18n.t(guildId, 'help_not_activated');

  const guildCmds = moduleLoader.filterForGuild(moduleLoader.getSlashCommands(), guildId);
  const grouped = {};
  for (const c of guildCmds) {
    const id = c.moduleId || 'other';
    if (!grouped[id]) grouped[id] = [];
    grouped[id].push(`\`/${c.data.name}\``);
  }
  const groupLines = Object.entries(grouped)
    .map(([id, cmds]) => `**${id}:** ${cmds.join(', ')}`)
    .join('\n');

  const prefixCfg = configManager.getServerConfig(guildId).prefix;
  const prefixText = prefixCfg?.enabled
    ? i18n.t(guildId, 'help_prefix_on', { char: prefixCfg.char || '!' })
    : i18n.t(guildId, 'help_prefix_off');

  return new EmbedBuilder()
    .setTitle(i18n.t(guildId, 'help_title'))
    .setDescription(i18n.t(guildId, 'help_desc'))
    .setColor(0x5865f2)
    .addFields(
      { name: i18n.t(guildId, 'help_licensed'), value: modText.slice(0, 1024) || '—' },
      { name: i18n.t(guildId, 'help_commands'), value: groupLines.slice(0, 1024) || '—' },
      { name: i18n.t(guildId, 'help_always'), value: i18n.t(guildId, 'help_always_cmds') },
      { name: i18n.t(guildId, 'help_highlights'), value: i18n.t(guildId, 'help_highlights_text') },
      { name: 'Prefix', value: prefixText, inline: true },
      { name: 'Ping', value: `${client.ws.ping}ms`, inline: true }
    )
    .setFooter({ text: i18n.t(guildId, 'help_footer', { count: guildCmds.length }) });
}

module.exports = { replyError, replySuccess, buildHelpEmbed };
