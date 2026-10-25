const fs = require('fs');
const path = require('path');

const { SRC_MODULES } = require('./paths');

/** prefix name -> module id */
function buildPrefixModuleMap() {
  const map = new Map();
  const dir = SRC_MODULES;
  if (!fs.existsSync(dir)) return map;
  for (const modId of fs.readdirSync(dir)) {
    const file = path.join(dir, modId, 'index.js');
    if (!fs.existsSync(file)) continue;
    try {
      delete require.cache[require.resolve(file)];
      const mod = require(file);
      if (!mod.getPrefixCommands) continue;
      for (const name of Object.keys(mod.getPrefixCommands())) {
        map.set(name.toLowerCase(), modId);
      }
    } catch {
      /* skip broken module during scan */
    }
  }
  const core = require('../commands/core');
  for (const name of Object.keys(core.getPrefixCommands())) {
    map.set(name.toLowerCase(), 'core');
  }
  return map;
}

let cache = buildPrefixModuleMap();

function refresh() {
  cache = buildPrefixModuleMap();
}

function getModuleForPrefix(name) {
  return cache.get(String(name).toLowerCase()) || null;
}

module.exports = { getModuleForPrefix, refresh, buildPrefixModuleMap };
