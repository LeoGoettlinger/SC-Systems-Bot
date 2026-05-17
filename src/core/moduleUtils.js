const configManager = require("./configManager");
const keySystem = require("./keySystem");
const i18n = require("./i18n");

function moduleGuard(guildId, moduleId) {
  if (!keySystem.isGuildActivated(guildId)) {
    return { ok: false, message: i18n.t(guildId, "not_activated") };
  }
  if (!configManager.isModuleEnabled(guildId, moduleId)) {
    return {
      ok: false,
      message: i18n.t(guildId, "module_disabled", { module: moduleId }),
    };
  }
  return { ok: true };
}

module.exports = { moduleGuard };
