const fs = require("fs");
const path = require("path");
const { SRC_MODULES } = require("../core/paths");
const configManager = require("../core/configManager");
const logger = require("../core/logger");

const loaded = new Map();

async function loadModule(client, id) {
  const file = path.join(SRC_MODULES, id, "index.js");
  if (!fs.existsSync(file)) return null;
  delete require.cache[require.resolve(file)];
  const mod = require(file);
  if (mod.onLoad) await mod.onLoad(client);
  if (mod.registerEvents) mod.registerEvents(client);
  loaded.set(id, mod);
  logger.info(`Module loaded: ${id}`);
  return mod;
}

async function unloadModule(client, id) {
  const mod = loaded.get(id);
  if (!mod) return;
  if (mod.onUnload) await mod.onUnload(client);
  loaded.delete(id);
  logger.info(`Module unloaded: ${id}`);
}

function getSlashCommands(client) {
  const cmds = [];
  for (const [id, mod] of loaded) {
    if (!mod.getSlashCommands) continue;
    for (const c of mod.getSlashCommands()) {
      cmds.push({ ...c, moduleId: id });
    }
  }
  // Core commands
  const core = require("../commands/core");
  cmds.push(...core.getSlashCommands().map((c) => ({ ...c, moduleId: "core" })));
  const admin = require("../commands/admin");
  cmds.push(...admin.getSlashCommands().map((c) => ({ ...c, moduleId: "admin" })));
  return cmds;
}

function getPrefixHandlers() {
  const handlers = new Map();
  for (const [, mod] of loaded) {
    if (!mod.getPrefixCommands) continue;
    for (const [name, fn] of Object.entries(mod.getPrefixCommands())) {
      handlers.set(name.toLowerCase(), fn);
    }
  }
  const core = require("../commands/core");
  for (const [name, fn] of Object.entries(core.getPrefixCommands())) {
    handlers.set(name.toLowerCase(), fn);
  }
  return handlers;
}

async function reloadAll(client) {
  const ids = fs
    .readdirSync(SRC_MODULES)
    .filter((d) => fs.existsSync(path.join(SRC_MODULES, d, "index.js")));
  for (const id of [...loaded.keys()]) {
    if (!ids.includes(id)) await unloadModule(client, id);
  }
  for (const id of ids) {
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
  await registerSlash(client);
}

async function registerSlash(client) {
  if (!client.application) return;
  const defs = getSlashCommands(client).map((c) => c.data.toJSON());
  await client.application.commands.set(defs);
  logger.info(`Registered ${defs.length} slash commands`);
}

function refreshCommandMap(client) {
  client.commands.clear();
  for (const cmd of getSlashCommands(client)) {
    client.commands.set(cmd.data.name, cmd);
  }
}

async function initialLoad(client) {
  const ids = fs
    .readdirSync(SRC_MODULES)
    .filter((d) => fs.existsSync(path.join(SRC_MODULES, d, "index.js")));
  for (const id of ids) {
    if (configManager.cache.modules?.modules?.[id]?.enabled === false) continue;
    await loadModule(client, id);
  }
  await registerSlash(client);
}

module.exports = {
  loaded,
  loadModule,
  unloadModule,
  reloadAll,
  initialLoad,
  registerSlash,
  refreshCommandMap,
  getSlashCommands,
  getPrefixHandlers,
};
