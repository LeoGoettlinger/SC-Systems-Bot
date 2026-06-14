const fs = require("fs");
const path = require("path");
const YAML = require("yaml");
const chokidar = require("chokidar");
const { CONFIG, MODULES_YML, SERVERS } = require("./paths");
const logger = require("./logger");

const cache = {
  config: null,
  modules: null,
  keys: null,
  activities: null,
  moduleDefaults: {},
  servers: new Map(),
};

function readYaml(filePath, fallback = {}) {
  if (!fs.existsSync(filePath)) return fallback;
  return YAML.parse(fs.readFileSync(filePath, "utf8")) || fallback;
}

function writeYaml(filePath, data) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, YAML.stringify(data), "utf8");
}

function loadAll() {
  cache.config = readYaml(path.join(CONFIG, "config.yml"));
  cache.dashboard = readYaml(path.join(CONFIG, "dashboard.yml"), { dashboard: { enabled: false } });
  cache.modules = readYaml(path.join(CONFIG, "modules.yml"));
  cache.keys = readYaml(path.join(CONFIG, "keys.yml"), { keys: {} });
  cache.activities = readYaml(path.join(CONFIG, "activities.yml"));
  cache.moduleDefaults = {};
  if (fs.existsSync(MODULES_YML)) {
    for (const file of fs.readdirSync(MODULES_YML).filter((f) => f.endsWith(".yml"))) {
      const id = file.replace(".yml", "");
      cache.moduleDefaults[id] = readYaml(path.join(MODULES_YML, file));
    }
  }
}

function getServerConfig(guildId) {
  const file = path.join(SERVERS, guildId, "config.yml");
  if (!cache.servers.has(guildId)) {
    const def = {
      activated: false,
      activation_key: null,
      language: cache.config?.default_language || "de",
      prefix: { enabled: false, char: "!" },
      setup_channel_id: null,
      modules: {},
    };
    cache.servers.set(guildId, fs.existsSync(file) ? readYaml(file, def) : { ...def });
  }
  return cache.servers.get(guildId);
}

function saveServerConfig(guildId, data) {
  const file = path.join(SERVERS, guildId, "config.yml");
  cache.servers.set(guildId, data);
  writeYaml(file, data);
}

function saveKeys(data) {
  cache.keys = data;
  writeYaml(path.join(CONFIG, "keys.yml"), data);
}

function isModuleEnabled(guildId, moduleId) {
  const global = cache.modules?.modules?.[moduleId];
  if (global && global.enabled === false) return false;
  const server = getServerConfig(guildId);
  const sm = server.modules?.[moduleId];
  if (sm && typeof sm.enabled === "boolean") return sm.enabled;
  const def = cache.moduleDefaults[moduleId];
  if (def && typeof def.enabled === "boolean") return def.enabled;
  return global?.enabled !== false;
}

function getModuleConfig(guildId, moduleId) {
  const server = getServerConfig(guildId);
  const sm = server.modules?.[moduleId]?.config || {};
  const def = cache.moduleDefaults[moduleId]?.config || {};
  return { ...def, ...sm };
}

function reloadServer(guildId) {
  cache.servers.delete(guildId);
  return getServerConfig(guildId);
}

function startWatchers(onReload) {
  const watchPaths = [
    path.join(CONFIG, "*.yml"),
    path.join(MODULES_YML, "*.yml"),
    path.join(SERVERS, "**", "config.yml"),
  ];
  const watcher = chokidar.watch(watchPaths, { ignoreInitial: true });
  let debounce;
  const trigger = (p) => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      loadAll();
      const m = p?.match(/servers\/(\d+)\//);
      if (m) reloadServer(m[1]);
      onReload?.(p);
      logger.info("Config hot-reloaded", { path: p });
    }, 400);
  };
  watcher.on("change", trigger);
  watcher.on("add", trigger);
  return watcher;
}

loadAll();

module.exports = {
  cache,
  loadAll,
  readYaml,
  writeYaml,
  getServerConfig,
  saveServerConfig,
  saveKeys,
  isModuleEnabled,
  getModuleConfig,
  reloadServer,
  startWatchers,
};
