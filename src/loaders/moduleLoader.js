const fs = require('fs');
const path = require('path');

const { SRC_MODULES } = require('../core/paths');
const configManager = require('../core/configManager');
const keySystem = require('../core/keySystem');
const logger = require('../core/logger');
const { bindModuleEvents, removeModuleEvents } = require('../core/eventRegistry');
const { getLoadOrder, getUnloadOrder, validateDependencies } = require('../core/moduleGraph');

const loaded = new Map();

const GLOBAL_CMDS = new Set(['activate', 'credits', 'language', 'prefix', 'help']);
const ADMIN_CMDS = new Set(['key', 'module', 'broadcast']);

async function loadModule(client, id) {
  const file = path.join(SRC_MODULES, id, 'index.js');
  if (!fs.existsSync(file)) return null;
  delete require.cache[require.resolve(file)];
  const mod = require(file);
  if (mod.onLoad) await mod.onLoad(client);
  if (mod.registerEvents) bindModuleEvents(client, id, mod.registerEvents);
  loaded.set(id, mod);
  logger.info(`Module loaded: ${id}`);
  return mod;
}

async function unloadModule(client, id) {
  const mod = loaded.get(id);
  if (!mod) return;
  removeModuleEvents(client, id);
  if (mod.onUnload) await mod.onUnload(client);
  loaded.delete(id);
  logger.info(`Module unloaded: ${id}`);
}

function getSlashCommands() {
  const cmds = [];
  for (const [id, mod] of loaded) {
    if (!mod.getSlashCommands) continue;
    for (const c of mod.getSlashCommands()) {
      cmds.push({ ...c, moduleId: id });
    }
  }
  const core = require('../commands/core');
  cmds.push(...core.getSlashCommands().map(c => ({ ...c, moduleId: 'core' })));
  const admin = require('../commands/admin');
  cmds.push(...admin.getSlashCommands().map(c => ({ ...c, moduleId: 'admin' })));
  return cmds;
}

function filterForGuild(cmds, guildId) {
  return cmds.filter(c => {
    const name = c.data.name;
    if (GLOBAL_CMDS.has(name) || ADMIN_CMDS.has(name)) return false;
    if (c.moduleId === 'core' || c.moduleId === 'admin') return false;
    if (!keySystem.isGuildActivated(guildId)) return false;
    if (!keySystem.isModuleLicensed(guildId, c.moduleId)) return false;
    if (!configManager.isModuleEnabled(guildId, c.moduleId)) return false;
    return true;
  });
}

function getPrefixHandlers() {
  const handlers = new Map();
  for (const [, mod] of loaded) {
    if (!mod.getPrefixCommands) continue;
    for (const [name, fn] of Object.entries(mod.getPrefixCommands())) {
      handlers.set(name.toLowerCase(), fn);
    }
  }
  const core = require('../commands/core');
  for (const [name, fn] of Object.entries(core.getPrefixCommands())) {
    handlers.set(name.toLowerCase(), fn);
  }
  return handlers;
}

async function registerGlobal(client) {
  if (!client.application) return;
  const all = getSlashCommands();
  const defs = all.filter(c => GLOBAL_CMDS.has(c.data.name)).map(c => c.data.toJSON());
  await client.application.commands.set(defs);
  logger.info(`Global slash commands: ${defs.length}`);
}

async function registerAdminGuild(client) {
  const adminGuild = configManager.cache.config?.admin?.guild_id;
  if (!adminGuild || adminGuild === 'YOUR_ADMIN_GUILD_ID') return;
  const all = getSlashCommands();
  const defs = all.filter(c => ADMIN_CMDS.has(c.data.name)).map(c => c.data.toJSON());
  await client.application.commands.set(defs, adminGuild);
  logger.info(`Admin guild slash commands: ${defs.length}`);
}

function getGuildCommandStats(guildId) {
  const filtered = filterForGuild(getSlashCommands(), guildId);
  const byModule = {};
  for (const c of filtered) {
    byModule[c.moduleId] = (byModule[c.moduleId] || 0) + 1;
  }
  return { total: filtered.length, byModule, names: filtered.map(c => c.data.name) };
}

async function registerGuildCommands(client, guildId) {
  if (!client.application) return;
  const all = getSlashCommands();
  const filtered = filterForGuild(all, guildId);
  const defs = filtered.map(c => c.data.toJSON());
  if (defs.length > 100) {
    logger.warn(`Guild ${guildId} exceeds 100 commands (${defs.length}) – truncating`);
    defs.length = 100;
  }
  await client.application.commands.set(defs, guildId);
  logger.info(`Guild ${guildId} commands: ${defs.length}`);
}

async function syncAllGuildCommands(client) {
  for (const [, guild] of client.guilds.cache) {
    if (keySystem.isGuildActivated(guild.id)) {
      await registerGuildCommands(client, guild.id).catch(e =>
        logger.warn(`Guild cmd sync failed ${guild.id}`, { err: e.message })
      );
    } else {
      await client.application.commands.set([], guild.id).catch(() => {});
    }
  }
}

async function reloadAll(client) {
  const ids = fs
    .readdirSync(SRC_MODULES)
    .filter(d => fs.existsSync(path.join(SRC_MODULES, d, 'index.js')));

  const moduleConfigs = {};
  for (const id of ids) {
    moduleConfigs[id] = configManager.cache.modules?.modules?.[id] || { enabled: true };
  }

  const validation = validateDependencies(moduleConfigs);
  if (!validation.valid) {
    logger.error('Module dependency validation failed', { error: validation.error });
  }

  const loadOrder = getLoadOrder(moduleConfigs);
  const unloadOrder = getUnloadOrder(moduleConfigs);

  for (const id of unloadOrder) {
    if (!ids.includes(id)) await unloadModule(client, id);
  }

  for (const id of loadOrder) {
    const globalOn = configManager.cache.modules?.modules?.[id]?.enabled !== false;
    if (!globalOn) {
      await unloadModule(client, id);
      continue;
    }
    if (!loaded.has(id)) await loadModule(client, id);
    else {
      await unloadModule(client, id);
      await loadModule(client, id);
    }
  }
  await registerAll(client);
}

async function registerAll(client) {
  await registerGlobal(client);
  await registerAdminGuild(client);
  await syncAllGuildCommands(client);
}

async function registerSlash(client) {
  await registerAll(client);
}

function refreshCommandMap(client) {
  client.commands.clear();
  for (const cmd of getSlashCommands()) {
    client.commands.set(cmd.data.name, cmd);
  }
}

async function initialLoad(client) {
  const ids = fs
    .readdirSync(SRC_MODULES)
    .filter(d => fs.existsSync(path.join(SRC_MODULES, d, 'index.js')));

  const moduleConfigs = {};
  for (const id of ids) {
    moduleConfigs[id] = configManager.cache.modules?.modules?.[id] || { enabled: true };
  }

  const loadOrder = getLoadOrder(moduleConfigs);

  for (const id of loadOrder) {
    if (configManager.cache.modules?.modules?.[id]?.enabled === false) continue;
    await loadModule(client, id);
  }
  await registerAll(client);
}

module.exports = {
  loaded,
  loadModule,
  unloadModule,
  reloadAll,
  initialLoad,
  registerSlash,
  registerAll,
  registerGuildCommands,
  syncAllGuildCommands,
  refreshCommandMap,
  getSlashCommands,
  getPrefixHandlers,
  filterForGuild,
  getGuildCommandStats,
  GLOBAL_CMDS,
  ADMIN_CMDS,
};
