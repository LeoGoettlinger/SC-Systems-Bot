const crypto = require("crypto");
const configManager = require("./configManager");
const policyChecker = require("./policyChecker");
const logger = require("./logger");

function generateKeyCode() {
  const part = () => crypto.randomBytes(2).toString("hex").toUpperCase();
  return `SC-${part()}-${part()}-${part()}`;
}

function getKeys() {
  return configManager.cache.keys?.keys || {};
}

function saveKeyEntry(code, entry) {
  const data = configManager.cache.keys || { keys: {} };
  data.keys = data.keys || {};
  data.keys[code] = entry;
  configManager.saveKeys(data);
}

/** null or empty = all modules; otherwise whitelist of module ids */
function normalizeModules(modules) {
  if (!modules || modules === "all" || modules === "*") return null;
  if (typeof modules === "string") {
    return modules
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }
  if (Array.isArray(modules)) return modules.map((m) => String(m).toLowerCase());
  return null;
}

function createKey({ maxServers = 1, expiresAt = null, description = "", modules = null }) {
  const modList = normalizeModules(modules);
  const entry = {
    max_servers: maxServers,
    expires_at: expiresAt,
    description,
    disabled: false,
    created_at: new Date().toISOString(),
    redemptions: [],
    modules: modList,
  };
  const check = policyChecker.validateKey(entry, "create");
  if (!check.allowed) return { ok: false, violations: check.violations };

  const code = generateKeyCode();
  saveKeyEntry(code, entry);
  logger.info("Key created", { code, maxServers, modules: modList || "all" });
  return { ok: true, code, entry };
}

function redeemKey(guildId, code) {
  const keys = getKeys();
  const key = keys[code];
  if (!key) return { ok: false, error: "invalid" };
  if (key.disabled) return { ok: false, error: "disabled" };

  const check = policyChecker.validateKey(key, "redeem");
  if (!check.allowed) {
    policyChecker.handleViolation(null, null, check.violations);
    return { ok: false, error: "policy", violations: check.violations };
  }

  if (key.expires_at && new Date(key.expires_at) < new Date()) {
    return { ok: false, error: "expired" };
  }

  const redemptions = key.redemptions || [];
  if (redemptions.some((r) => r.guild_id === guildId)) {
    return { ok: false, error: "already" };
  }
  if (redemptions.length >= (key.max_servers || 1)) {
    return { ok: false, error: "limit" };
  }

  redemptions.push({ guild_id: guildId, at: new Date().toISOString() });
  key.redemptions = redemptions;
  saveKeyEntry(code, key);

  const server = configManager.getServerConfig(guildId);
  server.activated = true;
  server.activation_key = code;
  server.activated_at = new Date().toISOString();
  server.licensed_modules = key.modules || null;
  configManager.saveServerConfig(guildId, server);

  return { ok: true, modules: key.modules };
}

function deactivateKey(code) {
  const keys = getKeys();
  if (!keys[code]) return false;
  keys[code].disabled = true;
  saveKeyEntry(code, keys[code]);
  return true;
}

function isGuildActivated(guildId) {
  if (!configManager.cache.config?.keys?.enabled) return true;
  return configManager.getServerConfig(guildId).activated === true;
}

function getLicensedModules(guildId) {
  if (!configManager.cache.config?.keys?.enabled) return null;
  const server = configManager.getServerConfig(guildId);
  if (!server.activated) return [];
  if (server.licensed_modules) return server.licensed_modules;
  const keyCode = server.activation_key;
  if (keyCode && getKeys()[keyCode]?.modules) return getKeys()[keyCode].modules;
  return null;
}

function isModuleLicensed(guildId, moduleId) {
  if (!configManager.cache.config?.keys?.enabled) return true;
  if (!isGuildActivated(guildId)) return false;
  const licensed = getLicensedModules(guildId);
  if (licensed === null) return true;
  return licensed.includes(String(moduleId).toLowerCase());
}

module.exports = {
  generateKeyCode,
  createKey,
  redeemKey,
  deactivateKey,
  isGuildActivated,
  isModuleLicensed,
  getLicensedModules,
  getKeys,
  normalizeModules,
};
