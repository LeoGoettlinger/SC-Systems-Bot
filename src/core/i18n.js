const fs = require("fs");
const path = require("path");
const { LOCALES } = require("./paths");
const configManager = require("./configManager");

const bundles = {};

function load() {
  for (const file of fs.readdirSync(LOCALES).filter((f) => f.endsWith(".json"))) {
    const lang = file.replace(".json", "");
    bundles[lang] = JSON.parse(fs.readFileSync(path.join(LOCALES, file), "utf8"));
  }
}

function t(guildId, key, vars = {}) {
  const lang = guildId ? configManager.getServerConfig(guildId).language || "de" : "de";
  let str = bundles[lang]?.[key] || bundles.de?.[key] || key;
  for (const [k, v] of Object.entries(vars)) {
    str = str.replace(`{${k}}`, v);
  }
  return str;
}

load();

module.exports = { t, load, bundles };
