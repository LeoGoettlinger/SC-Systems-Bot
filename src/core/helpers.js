const ms = require("ms");
const configManager = require("./configManager");
const keySystem = require("./keySystem");

function parseDuration(input, fallback = 600_000) {
  if (!input) return fallback;
  try {
    const n = ms(input);
    return typeof n === "number" && n > 0 ? n : fallback;
  } catch {
    return fallback;
  }
}

function isAdminUser(member, config) {
  const admin = config?.admin || {};
  if (!member) return false;
  if (admin.user_ids?.includes(member.id)) return true;
  if (admin.role_ids?.some((r) => member.roles.cache.has(r))) return true;
  return member.permissions.has("Administrator");
}

function isAdminGuild(guildId, config) {
  return String(guildId) === String(config?.admin?.guild_id);
}

function requireActivation(guildId) {
  if (!configManager.cache.config?.keys?.enabled) return true;
  return keySystem.isGuildActivated(guildId);
}

module.exports = { parseDuration, isAdminUser, isAdminGuild, requireActivation };
