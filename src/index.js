require("dotenv").config();
const {
  Client,
  GatewayIntentBits,
  Partials,
  Collection,
  Events,
} = require("discord.js");
const fs = require("fs");
const path = require("path");
const configManager = require("./core/configManager");
const database = require("./core/database");
const logger = require("./core/logger");
const i18n = require("./core/i18n");
const { startIdentityGuard, startActivityRotation } = require("./core/identityGuard");
const keySystem = require("./core/keySystem");
const moduleLoader = require("./loaders/moduleLoader");
const { ROOT } = require("./core/paths");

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

function validateSetup() {
  const cfg = configManager.cache.config;
  const token = process.env.DISCORD_TOKEN;
  if (!token || token.includes("your_bot")) {
    console.error("\n❌ Set DISCORD_TOKEN in .env before starting.\n");
    process.exit(1);
  }
  const adminId = cfg?.admin?.guild_id;
  if (!adminId || adminId === "YOUR_ADMIN_GUILD_ID") {
    console.warn("\n⚠️  Set admin.guild_id in config/config.yml before using admin commands.\n");
  } else if (cfg.setup_required) {
    cfg.setup_required = false;
    configManager.writeYaml(path.join(ROOT, "config", "config.yml"), cfg);
    configManager.loadAll();
  }
}

async function sendActivationHint(guild) {
  if (keySystem.isGuildActivated(guild.id)) return;
  const ch =
    guild.systemChannel ||
    guild.channels.cache.find((c) => c.isTextBased() && c.permissionsFor(guild.members.me)?.has("SendMessages"));
  if (!ch) return;
  const lang = configManager.getServerConfig(guild.id).language;
  const prev = i18n.bundles[lang]?.reminder_activate || i18n.t(guild.id, "reminder_activate");
  ch.send({ content: prev }).catch(() => {});
}

client.once(Events.ClientReady, async () => {
  logger.info(`Logged in as ${client.user.tag}`);
  validateSetup();
  database.init(configManager.cache.config.database?.path || "data/sc-systems.db");
  startIdentityGuard(client);
  startActivityRotation(client);
  await moduleLoader.initialLoad(client);
  moduleLoader.refreshCommandMap(client);

  for (const [, guild] of client.guilds.cache) {
    await sendActivationHint(guild);
  }

  const mins = configManager.cache.config?.keys?.activation_reminder_minutes || 60;
  setInterval(() => {
    for (const [, guild] of client.guilds.cache) {
      if (!keySystem.isGuildActivated(guild.id)) sendActivationHint(guild);
    }
  }, mins * 60_000);
});

configManager.startWatchers(async () => {
  i18n.load();
  configManager.loadAll();
  await moduleLoader.reloadAll(client);
  moduleLoader.refreshCommandMap(client);
});

client.on(Events.GuildCreate, (guild) => sendActivationHint(guild));

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const cmd = client.commands.get(interaction.commandName);
  if (!cmd) return;
  try {
    await cmd.execute(interaction, client);
  } catch (e) {
    logger.error("Slash error", { err: e.message, cmd: interaction.commandName });
    const payload = { content: "An error occurred.", ephemeral: true };
    if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
    else await interaction.reply(payload).catch(() => {});
  }
});

client.on(Events.MessageCreate, async (msg) => {
  if (msg.author.bot || !msg.guild) return;
  const cfg = configManager.getServerConfig(msg.guild.id);
  if (!cfg.prefix?.enabled) return;
  const prefix = cfg.prefix?.char || "!";
  if (!msg.content.startsWith(prefix)) return;
  const args = msg.content.slice(prefix.length).trim().split(/\s+/);
  const name = args.shift()?.toLowerCase();
  if (!name) return;
  if (!keySystem.isGuildActivated(msg.guild.id)) {
    return msg.reply(i18n.t(msg.guild.id, "not_activated")).catch(() => {});
  }
  const handlers = moduleLoader.getPrefixHandlers();
  const fn = handlers.get(name);
  if (!fn) return;
  try {
    await fn(msg, args, client);
  } catch (e) {
    logger.error("Prefix error", { err: e.message, name });
  }
});

process.on("unhandledRejection", (e) => logger.error("Unhandled", { err: String(e) }));

client.login(process.env.DISCORD_TOKEN);
