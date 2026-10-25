const fs = require('fs');
const path = require('path');

const { LOGS, SERVERS } = require('../core/paths');
const configManager = require('../core/configManager');
const keySystem = require('../core/keySystem');
const moduleLoader = require('../loaders/moduleLoader');

function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${seconds % 60}s`;
}

function formatBytes(mb) {
  return `${mb} MB`;
}

function listModuleIds() {
  return Object.keys(configManager.cache.modules?.modules || {}).sort();
}

function getOverviewStats(client) {
  let activated = 0;
  let inactive = 0;
  let cmdTotal = 0;
  let nearLimit = 0;
  let members = 0;

  for (const [, g] of client.guilds.cache) {
    members += g.memberCount || 0;
    const sc = configManager.getServerConfig(g.id);
    if (keySystem.isGuildActivated(g.id) || sc.activated) {
      activated++;
      const stats = moduleLoader.getGuildCommandStats(g.id);
      cmdTotal += stats.total;
      if (stats.total >= 90) nearLimit++;
    } else {
      inactive++;
    }
  }

  return {
    guilds: client.guilds.cache.size,
    activated,
    inactive,
    members,
    keys: Object.keys(keySystem.getKeys()).length,
    modules: listModuleIds().length,
    enabledModules: listModuleIds().filter(
      id => configManager.cache.modules?.modules?.[id]?.enabled !== false
    ).length,
    ping: client.ws.ping,
    uptime: Math.floor(process.uptime()),
    uptimeFmt: formatUptime(Math.floor(process.uptime())),
    memoryMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
    avgCommandsPerGuild: activated ? Math.round(cmdTotal / activated) : 0,
    nearLimit,
    botTag: client.user?.tag || 'Offline',
    botAvatar: client.user?.displayAvatarURL({ size: 64 }) || '',
  };
}

function buildGuildRows(client) {
  const list = [];
  for (const [, g] of client.guilds.cache) {
    const sc = configManager.getServerConfig(g.id);
    const cmdStats = moduleLoader.getGuildCommandStats(g.id);
    const activated = keySystem.isGuildActivated(g.id) || sc.activated;
    list.push({
      id: g.id,
      name: g.name,
      icon: g.iconURL({ size: 64 }),
      members: g.memberCount,
      activated,
      key: sc.activation_key || null,
      language: sc.language || 'de',
      modules: sc.licensed_modules ?? keySystem.getLicensedModules(g.id),
      commands: cmdStats.total,
      cmdPct: Math.min(100, Math.round((cmdStats.total / 100) * 100)),
    });
  }
  list.sort((a, b) => a.name.localeCompare(b.name));
  return list;
}

function readLogTail(lines = 300) {
  const logFile = path.join(LOGS, 'bot.log');
  if (!fs.existsSync(logFile)) return '';
  return fs.readFileSync(logFile, 'utf8').split('\n').slice(-lines).join('\n');
}

function countServerConfigs() {
  if (!fs.existsSync(SERVERS)) return 0;
  let n = 0;
  for (const id of fs.readdirSync(SERVERS)) {
    if (fs.existsSync(path.join(SERVERS, id, 'config.yml'))) n++;
  }
  return n;
}

function enrichKeys(keys) {
  return Object.entries(keys).map(([code, k]) => ({
    code,
    ...k,
    uses: (k.redemptions || []).length,
    moduleLabel: k.modules?.length ? k.modules.join(', ') : 'ALL',
    status: k.disabled
      ? 'disabled'
      : k.expires_at && new Date(k.expires_at) < new Date()
        ? 'expired'
        : 'active',
  }));
}

function getSetupChecklist() {
  const cfg = configManager.cache.config || {};
  const dash = configManager.cache.dashboard?.dashboard || {};
  const music = configManager.cache.moduleDefaults?.music?.config?.lavalink;
  return [
    {
      id: 'token',
      label: 'DISCORD_TOKEN in .env',
      ok: !!(process.env.DISCORD_TOKEN && !process.env.DISCORD_TOKEN.includes('your_bot')),
    },
    {
      id: 'admin',
      label: 'admin.guild_id configured',
      ok: !!(cfg.admin?.guild_id && cfg.admin.guild_id !== 'YOUR_ADMIN_GUILD_ID'),
    },
    {
      id: 'dash_pw',
      label: 'Dashboard password changed',
      ok:
        !!(
          process.env.DASHBOARD_PASSWORD &&
          process.env.DASHBOARD_PASSWORD !== 'change-me-before-production'
        ) || dash.password !== 'change-me-before-production',
    },
    {
      id: 'oauth',
      label: 'Discord OAuth (DISCORD_CLIENT_SECRET)',
      ok: !!process.env.DISCORD_CLIENT_SECRET,
    },
    { id: 'session', label: 'SESSION_SECRET set', ok: !!process.env.SESSION_SECRET },
    { id: 'lavalink', label: 'Lavalink enabled in modules/music.yml', ok: music?.enabled === true },
  ];
}

function listSocialFeeds(client) {
  const { getDb } = require('../core/database');
  const rows = getDb().prepare('SELECT * FROM social_feeds ORDER BY guild_id, id').all();
  return rows.map(r => ({
    ...r,
    guildName: client.guilds.cache.get(r.guild_id)?.name || r.guild_id,
    channelName:
      client.guilds.cache.get(r.guild_id)?.channels.cache.get(r.channel_id)?.name || r.channel_id,
  }));
}

module.exports = {
  formatUptime,
  formatBytes,
  listModuleIds,
  getOverviewStats,
  buildGuildRows,
  readLogTail,
  countServerConfigs,
  enrichKeys,
  getSetupChecklist,
  listSocialFeeds,
};
