require('dotenv').config();
require('./core/telemetry').initTelemetry();
const path = require('path');

const {
  Client,
  GatewayIntentBits,
  Partials,
  Collection,
  Events,
  EmbedBuilder,
} = require('discord.js');

const configManager = require('./core/configManager');
const database = require('./core/database');
const logger = require('./core/logger');
const i18n = require('./core/i18n');
const { startIdentityGuard, startActivityRotation } = require('./core/identityGuard');
const keySystem = require('./core/keySystem');
const moduleLoader = require('./loaders/moduleLoader');
const prefixRegistry = require('./core/prefixRegistry');
const { getModuleForPrefix } = prefixRegistry;
const { moduleGuard } = require('./core/moduleUtils');
const { registerMessageTracking } = require('./core/messageTracking');
const { isPrimaryShard } = require('./core/shardUtils');
const { ROOT } = require('./core/paths');
const { handleError } = require('./core/errors');
const { cooldownManager } = require('./core/cooldowns');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildInvites,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildModeration,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});

client.commands = new Collection();
client.startedAt = Date.now();

function validateSetup() {
  const cfg = configManager.cache.config;
  const token = process.env.DISCORD_TOKEN;
  if (!token || token.includes('your_bot')) {
    console.error('\n❌ Set DISCORD_TOKEN in .env before starting.\n');
    process.exit(1);
  }
  const adminId = cfg?.admin?.guild_id;
  if (!adminId || adminId === 'YOUR_ADMIN_GUILD_ID') {
    console.warn('\n⚠️  Set admin.guild_id in config/config.yml before using admin commands.\n');
  } else if (cfg.setup_required) {
    cfg.setup_required = false;
    configManager.writeYaml(path.join(ROOT, 'config', 'config.yml'), cfg);
    configManager.loadAll();
  }
  const dashPw =
    process.env.DASHBOARD_PASSWORD || configManager.cache.dashboard?.dashboard?.password;
  if (dashPw === 'change-me-before-production') {
    console.warn('\n⚠️  Change DASHBOARD_PASSWORD before production!\n');
  }
}

const reminderSent = new Map();

async function sendActivationHint(guild) {
  if (keySystem.isGuildActivated(guild.id)) return;
  const last = reminderSent.get(guild.id) || 0;
  if (Date.now() - last < 6 * 60 * 60 * 1000) return;
  reminderSent.set(guild.id, Date.now());
  const ch =
    guild.systemChannel ||
    guild.channels.cache.find(
      c => c.isTextBased() && c.permissionsFor(guild.members.me)?.has('SendMessages')
    );
  if (!ch) return;
  const embed = new EmbedBuilder()
    .setTitle('SC-Systems Bot')
    .setDescription(i18n.t(guild.id, 'reminder_activate'))
    .setColor(0x5865f2)
    .addFields({ name: 'Activate', value: 'Server admin: `/activate <your-key>`' });
  ch.send({ embeds: [embed] }).catch(() => {});
}

function checkCooldown(interactionOrMessage, commandName) {
  const userId = interactionOrMessage.user?.id || interactionOrMessage.author.id;
  const guildId = interactionOrMessage.guildId || interactionOrMessage.guild?.id;
  const channelId = interactionOrMessage.channelId || interactionOrMessage.channel?.id;
  return cooldownManager.checkAll(userId, commandName, { guildId, channelId });
}

function consumeCooldown(interactionOrMessage, commandName) {
  const userId = interactionOrMessage.user?.id || interactionOrMessage.author.id;
  const guildId = interactionOrMessage.guildId || interactionOrMessage.guild?.id;
  const channelId = interactionOrMessage.channelId || interactionOrMessage.channel?.id;
  return cooldownManager.consume(userId, commandName, { guildId, channelId });
}

function formatCooldownResponse(result, i18n, locale) {
  const retryAfterSec = Math.ceil((result.retryAfter || 0) / 1000);
  const bucketNames = {
    global: i18n.t(locale, 'cooldown_global') || 'global',
    guild: i18n.t(locale, 'cooldown_guild') || 'server',
    channel: i18n.t(locale, 'cooldown_channel') || 'channel',
    user: i18n.t(locale, 'cooldown_user') || 'you',
  };
  const bucketLabel = bucketNames[result.bucket] || result.bucket;
  return `⏱️ ${i18n.t(locale, 'cooldown_exceeded') || 'Cooldown exceeded'} for **${bucketLabel}**. Try again in ${retryAfterSec}s.`;
}

client.once(Events.ClientReady, async () => {
  logger.info(`Logged in as ${client.user.tag}`);
  validateSetup();
  database.init(configManager.cache.config.database?.path || 'data/sc-systems.db');
  startIdentityGuard(client);
  startActivityRotation(client);
  prefixRegistry.refresh();
  await moduleLoader.initialLoad(client);
  moduleLoader.refreshCommandMap(client);
  registerMessageTracking(client);

  try {
    client.application = await client.application.fetch();
  } catch {
    /* optional for OAuth allowlist */
  }

  for (const [, guild] of client.guilds.cache) {
    await sendActivationHint(guild);
  }

  const mins = configManager.cache.config?.keys?.activation_reminder_minutes || 60;
  setInterval(() => {
    for (const [, guild] of client.guilds.cache) {
      if (!keySystem.isGuildActivated(guild.id)) sendActivationHint(guild);
    }
  }, mins * 60_000);

  if (isPrimaryShard(client)) {
    require('./dashboard').launch(client);
  }
});

configManager.startWatchers(async changedPath => {
  i18n.load();
  configManager.loadAll();
  prefixRegistry.refresh();
  await moduleLoader.reloadAll(client);
  moduleLoader.refreshCommandMap(client);
  if (changedPath?.includes('keys.yml')) {
    await moduleLoader.syncAllGuildCommands(client);
  }
});

client.on(Events.GuildCreate, async guild => {
  await sendActivationHint(guild);
  if (!keySystem.isGuildActivated(guild.id)) {
    await client.application.commands.set([], guild.id).catch(() => {});
  }
});

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;
  const correlationId = logger.createCorrelationId();
  const commandName = interaction.commandName;
  const cmd = client.commands.get(commandName);
  if (!cmd) {
    return interaction
      .reply({ content: i18n.t(interaction.guildId, 'unknown_command'), ephemeral: true })
      .catch(() => {});
  }

  const cooldownCheck = checkCooldown(interaction, commandName);
  if (!cooldownCheck.allowed) {
    return interaction
      .reply({
        content: formatCooldownResponse(cooldownCheck, i18n, interaction.guildId),
        ephemeral: true,
      })
      .catch(() => {});
  }

  try {
    await cmd.execute(interaction, client);
    consumeCooldown(interaction, commandName);
  } catch (e) {
    handleError(e, logger, {
      correlationId,
      guildId: interaction.guildId,
      userId: interaction.user.id,
      commandName,
    });
    const payload = {
      content: `❌ ${i18n.t(interaction.guildId, 'error_generic')}`,
      ephemeral: true,
    };
    if (interaction.replied || interaction.deferred)
      await interaction.followUp(payload).catch(() => {});
    else await interaction.reply(payload).catch(() => {});
  }
});

client.on(Events.MessageCreate, async msg => {
  if (msg.author.bot || !msg.guild) return;

  const cfg = configManager.getServerConfig(msg.guild.id);
  if (!cfg.prefix?.enabled) return;
  const prefix = cfg.prefix?.char || '!';
  if (!msg.content.startsWith(prefix)) return;

  const args = msg.content.slice(prefix.length).trim().split(/\s+/);
  let name = args.shift()?.toLowerCase();
  if (!name) return;

  if (!keySystem.isGuildActivated(msg.guild.id)) {
    return msg.reply(i18n.t(msg.guild.id, 'not_activated')).catch(() => {});
  }

  const { resolveAlias } = require('./modules/alias');
  name = resolveAlias(msg.guild.id, name);

  const modId = getModuleForPrefix(name);
  if (modId && modId !== 'core') {
    const g = moduleGuard(msg.guild.id, modId);
    if (!g.ok) return msg.reply(g.message).catch(() => {});
  }

  const cooldownCheck = checkCooldown(msg, name);
  if (!cooldownCheck.allowed) {
    return msg.reply(formatCooldownResponse(cooldownCheck, i18n, msg.guild.id)).catch(() => {});
  }

  const handlers = moduleLoader.getPrefixHandlers();
  const fn = handlers.get(name);
  if (fn) {
    try {
      await fn(msg, args, client);
      consumeCooldown(msg, name);
    } catch (e) {
      handleError(e, logger, { name });
      return msg.reply(i18n.t(msg.guild.id, 'error_generic')).catch(() => {});
    }
  }

  const cc = require('./modules/customcommands');
  if (cc.runCustomCommand) {
    const g = moduleGuard(msg.guild.id, 'customcommands');
    if (g.ok) await cc.runCustomCommand(msg, name);
  }
});

process.on('unhandledRejection', e => handleError(e, logger));

client.login(process.env.DISCORD_TOKEN);
