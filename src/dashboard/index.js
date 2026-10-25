const path = require('path');
const fs = require('fs');

const express = require('express');
const session = require('express-session');
const csrf = require('csurf');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const { CONFIG } = require('../core/paths');
const configManager = require('../core/configManager');
const keySystem = require('../core/keySystem');
const logger = require('../core/logger');
const moduleLoader = require('../loaders/moduleLoader');
const { getDb } = require('../core/database');
const { cooldownManager } = require('../core/cooldowns');

const oauth = require('./oauth');
const helpers = require('./helpers');

const loginAttempts = new Map();
const MAX_LOGIN_ATTEMPTS = 8;
const LOCKOUT_MS = 15 * 60 * 1000;

function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${d}d ${h}h ${m}m ${s}s`;
}

function getPassword() {
  return (
    process.env.DASHBOARD_PASSWORD ||
    configManager.cache.dashboard?.dashboard?.password ||
    'change-me-before-production'
  );
}

function requireAuth(req, res, next) {
  if (oauth.isAuthenticated(req)) return next();
  return res.redirect('/login');
}

function flash(req, type, msg) {
  req.session.flash = { type, msg };
}

function takeFlash(req) {
  const f = req.session.flash;
  delete req.session.flash;
  return f || null;
}

function checkLoginRate(ip) {
  const rec = loginAttempts.get(ip) || { count: 0, lockedUntil: 0 };
  if (Date.now() < rec.lockedUntil) return { ok: false, wait: rec.lockedUntil - Date.now() };
  return { ok: true, rec };
}

function recordLoginFail(ip, rec) {
  rec.count++;
  if (rec.count >= MAX_LOGIN_ATTEMPTS) {
    rec.lockedUntil = Date.now() + LOCKOUT_MS;
    rec.count = 0;
  }
  loginAttempts.set(ip, rec);
}

function render(res, view, data) {
  res.render(view, data);
}

function loginOpts() {
  return {
    oauthEnabled: oauth.getOAuthConfig().enabled && !!process.env.DISCORD_CLIENT_SECRET,
    passwordFallback: oauth.getOAuthConfig().allowPasswordFallback,
  };
}

function launch(client) {
  const dashCfg = configManager.cache.dashboard?.dashboard || {};
  if (dashCfg.enabled === false) {
    logger.info('Dashboard disabled in config/dashboard.yml');
    return;
  }

  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.disable('x-powered-by');
  if (process.env.DASHBOARD_TRUST_PROXY === 'true') app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:', 'blob:'],
          fontSrc: ["'self'", 'https://cdn.jsdelivr.net'],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
      dnsPrefetchControl: { allow: false },
      frameguard: { action: 'deny' },
      hidePoweredBy: true,
      hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
      ieNoOpen: true,
      noSniff: true,
      referrerPolicy: { policy: 'same-origin' },
      xssFilter: true,
    })
  );

  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/static', express.static(path.join(__dirname, 'public')));

  const csrfProtection = csrf({ cookie: false });
  app.use((req, res, next) => {
    if (
      req.path === '/healthz' ||
      req.path === '/metrics' ||
      req.path.startsWith('/api/') ||
      req.path.startsWith('/auth/')
    ) {
      return next();
    }
    csrfProtection(req, res, next);
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 100,
    message: { error: 'Too many requests, please try again later.' },
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api/', apiLimiter);

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: { error: 'Too many login attempts, please try again later.' },
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/login', authLimiter);
  app.use('/auth/', authLimiter);

  app.use(
    session({
      secret: process.env.SESSION_SECRET || `${getPassword()}-sc-systems-v2`,
      resave: false,
      saveUninitialized: false,
      cookie: {
        maxAge: 7 * 24 * 60 * 60 * 1000,
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.DASHBOARD_SECURE_COOKIE === 'true',
      },
    })
  );

  app.use((req, res, next) => {
    res.locals.csrfToken = req.csrfToken?.() || '';
    req.client = client;
    res.locals.flash = takeFlash(req);
    res.locals.user = req.session?.user || null;
    res.locals.oauthEnabled = loginOpts().oauthEnabled;
    next();
  });

  oauth.registerOAuthRoutes(app, client);

  app.get('/login', (req, res) => {
    if (oauth.isAuthenticated(req)) return res.redirect('/');
    const errMap = {
      oauth_not_configured: 'Discord OAuth not configured (set DISCORD_CLIENT_SECRET).',
      not_authorized: 'Your Discord account is not allowed to access this dashboard.',
      oauth_failed: 'Discord login failed. Try again or use password.',
      invalid_state: 'Invalid OAuth state. Try again.',
    };
    render(res, 'login', {
      error: req.query.error ? errMap[req.query.error] || 'Login error' : null,
      page: 'login',
      ...loginOpts(),
    });
  });

  app.post('/login', (req, res) => {
    if (!oauth.getOAuthConfig().allowPasswordFallback) {
      return render(res, 'login', {
        error: 'Password login disabled. Use Discord.',
        page: 'login',
        ...loginOpts(),
      });
    }
    const ip = req.ip || 'local';
    const rate = checkLoginRate(ip);
    if (!rate.ok) {
      const mins = Math.ceil(rate.wait / 60000);
      return render(res, 'login', {
        error: `Too many attempts. Wait ${mins} min.`,
        page: 'login',
        ...loginOpts(),
      });
    }
    if (req.body.password === getPassword()) {
      loginAttempts.delete(ip);
      req.session.authed = true;
      delete req.session.user;
      flash(req, 'success', 'Welcome back!');
      return res.redirect('/');
    }
    recordLoginFail(ip, rate.rec);
    render(res, 'login', { error: 'Invalid password', page: 'login', ...loginOpts() });
  });

  app.post('/logout', requireAuth, (req, res) => {
    req.session.destroy(() => res.redirect('/login'));
  });

  app.get('/api/stats', requireAuth, (req, res) => {
    res.json(helpers.getOverviewStats(req.client));
  });

  app.get('/api/logs/tail', requireAuth, (req, res) => {
    res.json({ tail: helpers.readLogTail(350) });
  });

  app.get('/api/guilds', requireAuth, (req, res) => {
    res.json(helpers.buildGuildRows(req.client));
  });

  app.get('/api/analytics', requireAuth, (req, res) => {
    const moduleUsage = {};
    let totalCmds = 0;
    for (const row of helpers.buildGuildRows(req.client)) {
      if (!row.activated) continue;
      const stats = moduleLoader.getGuildCommandStats(row.id);
      totalCmds += stats.total;
      for (const [mod, n] of Object.entries(stats.byModule || {})) {
        moduleUsage[mod] = (moduleUsage[mod] || 0) + n;
      }
    }
    const topModules = Object.entries(moduleUsage)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15);
    res.json({
      moduleUsage: topModules,
      totalCmds,
      serverConfigs: helpers.countServerConfigs(),
      ...helpers.getOverviewStats(req.client),
    });
  });

  app.get('/healthz', async (req, res) => {
    const checks = [];
    let overallStatus = 'healthy';

    const dbStart = Date.now();
    try {
      getDb().prepare('SELECT 1').get();
      checks.push({ name: 'database', status: 'pass', latencyMs: Date.now() - dbStart });
    } catch (e) {
      checks.push({ name: 'database', status: 'fail', message: e.message });
      overallStatus = 'unhealthy';
    }

    try {
      const shards = req.client.shard ? req.client.shard.count : 1;
      checks.push({
        name: 'shards',
        status: 'pass',
        details: {
          count: shards,
          ids: req.client.shard ? Array.from({ length: shards }, (_, i) => i) : [0],
        },
      });
    } catch (e) {
      checks.push({ name: 'shards', status: 'warn', message: e.message });
      if (overallStatus === 'healthy') overallStatus = 'degraded';
    }

    const mem = process.memoryUsage();
    const memUsagePercent = (mem.heapUsed / mem.heapLimit) * 100;
    checks.push({
      name: 'memory',
      status: memUsagePercent > 90 ? 'fail' : memUsagePercent > 75 ? 'warn' : 'pass',
      details: {
        heapUsedMB: Math.round(mem.heapUsed / 1024 / 1024),
        heapLimitMB: Math.round(mem.heapLimit / 1024 / 1024),
        usagePercent: Math.round(memUsagePercent),
      },
    });
    if (memUsagePercent > 90 && overallStatus === 'healthy') overallStatus = 'degraded';

    const uptime = process.uptime();
    checks.push({
      name: 'uptime',
      status: 'pass',
      details: { seconds: Math.floor(uptime), human: formatUptime(uptime) },
    });

    const LavalinkStatus = req.client.lavalink?.getStatus?.() || 'unknown';
    checks.push({
      name: 'lavalink',
      status: LavalinkStatus === 'connected' ? 'pass' : 'warn',
      details: { status: LavalinkStatus },
    });

    const cooldownStats = cooldownManager.getStats();
    checks.push({ name: 'cooldowns', status: 'pass', details: cooldownStats });

    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.status(overallStatus === 'healthy' ? 200 : overallStatus === 'degraded' ? 200 : 503).json({
      status: overallStatus,
      timestamp: new Date().toISOString(),
      uptime,
      checks,
    });
  });

  app.get('/metrics', async (req, res) => {
    const dbStart = Date.now();
    let dbLatency = 0;
    try {
      getDb().prepare('SELECT 1').get();
      dbLatency = Date.now() - dbStart;
    } catch {
      dbLatency = -1;
    }

    const mem = process.memoryUsage();
    const stats = helpers.getOverviewStats(req.client);
    const cooldownStats = cooldownManager.getStats();

    let shardInfo = '';
    if (req.client.shard) {
      for (let i = 0; i < req.client.shard.count; i++) {
        const shard = req.client.ws?.shards?.get(i);
        const latency = shard?.ping ?? -1;
        const guilds = req.client.guilds.cache.filter(g => g.shardId === i).size;
        shardInfo += `sc_systems_shard_info{shard="${i}",status="${shard ? 'connected' : 'disconnected'}"} ${latency}\n`;
        shardInfo += `sc_systems_shard_guilds{shard="${i}"} ${guilds}\n`;
      }
    } else {
      const latency = req.client.ws?.ping ?? -1;
      shardInfo += `sc_systems_shard_info{shard="0",status="connected"} ${latency}\n`;
      shardInfo += `sc_systems_shard_guilds{shard="0"} ${req.client.guilds.cache.size}\n`;
    }

    let moduleUsageMetrics = '';
    for (const [mod, count] of Object.entries(stats.moduleUsage || {})) {
      moduleUsageMetrics += `sc_systems_module_commands{module="${mod}"} ${count}\n`;
    }

    const metrics = `# HELP sc_systems_commands_total Total commands executed
# TYPE sc_systems_commands_total counter
sc_systems_commands_total ${stats.commandsTotal || 0}
# HELP sc_systems_errors_total Total errors
# TYPE sc_systems_errors_total counter
sc_systems_errors_total ${stats.errorsTotal || 0}
# HELP sc_systems_guilds Total guilds
# TYPE sc_systems_guilds gauge
sc_systems_guilds ${stats.guilds || 0}
# HELP sc_systems_users Total users
# TYPE sc_systems_users gauge
sc_systems_users ${stats.users || 0}
# HELP sc_systems_voice_connections Active voice connections
# TYPE sc_systems_voice_connections gauge
sc_systems_voice_connections ${stats.voiceConnections || 0}
# HELP sc_systems_queue_depth Music queue depth
# TYPE sc_systems_queue_depth gauge
sc_systems_queue_depth ${stats.queueDepth || 0}
# HELP sc_systems_db_latency_ms Database query latency in ms
# TYPE sc_systems_db_latency_ms gauge
sc_systems_db_latency_ms ${dbLatency}
# HELP sc_systems_memory_heap_used_bytes Heap used bytes
# TYPE sc_systems_memory_heap_used_bytes gauge
sc_systems_memory_heap_used_bytes ${mem.heapUsed}
# HELP sc_systems_memory_heap_limit_bytes Heap limit bytes
# TYPE sc_systems_memory_heap_limit_bytes gauge
sc_systems_memory_heap_limit_bytes ${mem.heapLimit}
# HELP sc_systems_uptime_seconds Process uptime in seconds
# TYPE sc_systems_uptime_seconds gauge
sc_systems_uptime_seconds ${Math.floor(process.uptime())}
# HELP sc_systems_cooldown_buckets Active cooldown buckets
# TYPE sc_systems_cooldown_buckets gauge
sc_systems_cooldown_buckets ${cooldownStats.totalBuckets}
# HELP sc_systems_shard_info Shard status (1=connected, 0=disconnected)
# TYPE sc_systems_shard_info gauge
${shardInfo}
# HELP sc_systems_module_commands Commands per module
# TYPE sc_systems_module_commands counter
${moduleUsageMetrics}
`;

    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(metrics);
  });

  app.get('/', requireAuth, (req, res) => {
    let recentPolicy = [];
    try {
      recentPolicy = getDb()
        .prepare('SELECT event, detail, created_at FROM policy_log ORDER BY id DESC LIMIT 5')
        .all();
    } catch {
      /* */
    }
    render(res, 'home', {
      page: 'home',
      title: 'Overview',
      subtitle: 'Ultimate Purpose Discord Bot · control center',
      stats: helpers.getOverviewStats(req.client),
      recentPolicy,
    });
  });

  app.get('/analytics', requireAuth, (req, res) => {
    const moduleUsage = {};
    for (const row of helpers.buildGuildRows(req.client)) {
      if (!row.activated) continue;
      const stats = moduleLoader.getGuildCommandStats(row.id);
      for (const [mod, n] of Object.entries(stats.byModule || {})) {
        moduleUsage[mod] = (moduleUsage[mod] || 0) + n;
      }
    }
    const topModules = Object.entries(moduleUsage).sort((a, b) => b[1] - a[1]);
    render(res, 'analytics', {
      page: 'analytics',
      title: 'Analytics',
      subtitle: 'Command usage & activation metrics',
      stats: helpers.getOverviewStats(req.client),
      topModules,
      servers: helpers.buildGuildRows(req.client),
    });
  });

  app.get('/keys', requireAuth, (req, res) => {
    render(res, 'keys', {
      page: 'keys',
      title: 'Activation Keys',
      subtitle: 'Full bot or module-only · free keys only',
      keys: helpers.enrichKeys(keySystem.getKeys()),
      moduleIds: helpers.listModuleIds(),
    });
  });

  app.post('/keys/create', requireAuth, (req, res) => {
    const max = parseInt(req.body.max_servers, 10) || 1;
    let modules = 'all';
    if (req.body.modules === 'pick') {
      const list = req.body.modules_list;
      const arr = Array.isArray(list) ? list : list ? [list] : [];
      modules = arr.length ? arr.join(',') : 'all';
    }
    const result = keySystem.createKey({
      maxServers: max,
      expiresAt: req.body.expires || null,
      description: req.body.description || '',
      modules,
    });
    if (!result.ok) {
      flash(req, 'error', result.violations.join(' '));
      return res.redirect('/keys');
    }
    flash(req, 'success', `Key created: ${result.code}`);
    res.redirect('/keys');
  });

  app.post('/keys/disable', requireAuth, (req, res) => {
    keySystem.deactivateKey(String(req.body.code).trim().toUpperCase());
    flash(req, 'success', 'Key disabled');
    res.redirect('/keys');
  });

  app.get('/modules', requireAuth, (req, res) => {
    render(res, 'modules', {
      page: 'modules',
      title: 'Global Modules',
      subtitle: 'Hot-reload · affects all servers',
      modules: configManager.cache.modules?.modules || {},
    });
  });

  app.post('/modules/toggle', requireAuth, async (req, res) => {
    const { name, enabled } = req.body;
    const mods = configManager.cache.modules;
    if (mods.modules[name]) {
      mods.modules[name].enabled = enabled === 'true';
      configManager.writeYaml(path.join(CONFIG, 'modules.yml'), mods);
      configManager.loadAll();
      await moduleLoader.reloadAll(req.client);
      flash(req, 'success', `${name} → ${enabled === 'true' ? 'ON' : 'OFF'}`);
    }
    res.redirect('/modules');
  });

  app.get('/servers', requireAuth, (req, res) => {
    render(res, 'servers', {
      page: 'servers',
      title: 'Servers',
      subtitle: `${req.client.guilds.cache.size} guilds · per-server command slots`,
      servers: helpers.buildGuildRows(req.client),
    });
  });

  app.get('/servers/:id/export', requireAuth, (req, res) => {
    const YAML = require('yaml');
    const sc = configManager.getServerConfig(req.params.id);
    res.setHeader('Content-Type', 'application/x-yaml');
    res.setHeader('Content-Disposition', `attachment; filename="server-${req.params.id}.yml"`);
    res.send(YAML.stringify(sc));
  });

  app.get('/servers/:id', requireAuth, (req, res) => {
    const guild = req.client.guilds.cache.get(req.params.id);
    if (!guild) return res.status(404).send('Guild not found');
    const sc = configManager.getServerConfig(guild.id);
    const cmdStats = moduleLoader.getGuildCommandStats(guild.id);
    render(res, 'server-detail', {
      page: 'servers',
      title: guild.name,
      subtitle: `ID ${guild.id}`,
      guild: {
        id: guild.id,
        name: guild.name,
        icon: guild.iconURL({ size: 128 }),
        members: guild.memberCount,
      },
      config: sc,
      moduleIds: helpers.listModuleIds(),
      cmdStats,
      moduleDescriptions: configManager.cache.modules?.modules || {},
    });
  });

  app.post('/servers/:id', requireAuth, async (req, res) => {
    const sc = configManager.getServerConfig(req.params.id);
    sc.language = req.body.language || sc.language;
    sc.prefix = { enabled: req.body.prefix_enabled === 'on', char: req.body.prefix_char || '!' };
    sc.setup_channel_id = req.body.setup_channel_id || null;
    sc.modules = sc.modules || {};

    const setModCfg = (id, key, val) => {
      sc.modules[id] = sc.modules[id] || { config: {} };
      sc.modules[id].config = sc.modules[id].config || {};
      if (val !== undefined && val !== '') sc.modules[id].config[key] = val;
    };

    setModCfg('modlog', 'channel_id', req.body.modlog_channel);
    setModCfg('welcome', 'channel_id', req.body.welcome_channel);
    setModCfg('welcome', 'leave_channel_id', req.body.leave_channel);
    setModCfg('welcome', 'message', req.body.welcome_message);
    setModCfg('tickets', 'support_role_id', req.body.ticket_support_role);
    setModCfg('tickets', 'transcript_channel_id', req.body.ticket_transcript_channel);
    setModCfg('starboard', 'channel_id', req.body.starboard_channel);
    setModCfg('automod', 'enabled', req.body.automod_enabled === 'on' ? true : undefined);

    if (req.body.modules) {
      for (const id of helpers.listModuleIds()) {
        sc.modules[id] = { ...(sc.modules[id] || {}), enabled: req.body[`mod_${id}`] === 'on' };
      }
    }
    configManager.saveServerConfig(req.params.id, sc);
    await moduleLoader.registerGuildCommands(req.client, req.params.id).catch(() => {});
    flash(req, 'success', 'Server saved & commands synced');
    res.redirect(`/servers/${req.params.id}`);
  });

  app.get('/logs', requireAuth, (req, res) => {
    let policy = [];
    try {
      policy = getDb().prepare('SELECT * FROM policy_log ORDER BY id DESC LIMIT 50').all();
    } catch {
      /* */
    }
    let modlog = [];
    try {
      modlog = getDb().prepare('SELECT * FROM modlog_entries ORDER BY id DESC LIMIT 30').all();
    } catch {
      /* */
    }
    render(res, 'logs', {
      page: 'logs',
      title: 'Logs',
      subtitle: 'Bot log · policy · modlog',
      tail: helpers.readLogTail(300),
      policy,
      modlog,
    });
  });

  app.get('/settings', requireAuth, (req, res) => {
    const checklist = helpers.getSetupChecklist();
    render(res, 'settings', {
      page: 'settings',
      title: 'Settings',
      subtitle: 'Setup checklist & environment',
      checklist,
      stats: helpers.getOverviewStats(req.client),
      config: configManager.cache.config,
    });
  });

  app.get('/social', requireAuth, (req, res) => {
    render(res, 'social', {
      page: 'social',
      title: 'Social / RSS',
      subtitle: 'Manage RSS feeds across all servers',
      feeds: helpers.listSocialFeeds(req.client),
      guilds: helpers.buildGuildRows(req.client).filter(g => g.activated),
    });
  });

  app.post('/social/add', requireAuth, async (req, res) => {
    const guildId = req.body.guild_id;
    const url = String(req.body.url || '').trim();
    const channelId = req.body.channel_id;
    if (!guildId || !url || !channelId) {
      flash(req, 'error', 'Guild, URL and channel required.');
      return res.redirect('/social');
    }
    if (!/^https?:\/\//i.test(url)) {
      flash(req, 'error', 'Invalid RSS URL.');
      return res.redirect('/social');
    }
    try {
      const Parser = require('rss-parser');
      await new Parser().parseURL(url);
    } catch {
      flash(req, 'error', 'Could not parse RSS feed.');
      return res.redirect('/social');
    }
    getDb()
      .prepare('INSERT INTO social_feeds (guild_id, url, channel_id, last_guid) VALUES (?,?,?,?)')
      .run(guildId, url, channelId, null);
    flash(req, 'success', 'RSS feed added.');
    res.redirect('/social');
  });

  app.post('/social/remove', requireAuth, (req, res) => {
    getDb().prepare('DELETE FROM social_feeds WHERE id=?').run(parseInt(req.body.id, 10));
    flash(req, 'success', 'Feed removed.');
    res.redirect('/social');
  });

  app.get('/broadcast', requireAuth, (req, res) => {
    const activated = helpers.buildGuildRows(req.client).filter(s => s.activated).length;
    render(res, 'broadcast', {
      page: 'broadcast',
      title: 'Broadcast',
      subtitle: `Send to setup channel on ${activated} activated servers`,
      activatedCount: activated,
    });
  });

  app.post('/broadcast', requireAuth, async (req, res) => {
    let sent = 0;
    for (const [, guild] of req.client.guilds.cache) {
      if (!keySystem.isGuildActivated(guild.id)) continue;
      const sc = configManager.getServerConfig(guild.id);
      const chId = sc.setup_channel_id || configManager.cache.config?.admin?.broadcast_channel_id;
      const ch = chId ? guild.channels.cache.get(chId) : guild.systemChannel;
      if (ch?.isTextBased()) {
        await ch.send({ content: req.body.message }).catch(() => {});
        sent++;
      }
    }
    flash(req, 'success', `Broadcast sent to ${sent} servers`);
    res.redirect('/broadcast');
  });

  app.get('/activities', requireAuth, (req, res) => {
    const file = path.join(CONFIG, 'activities.yml');
    render(res, 'activities', {
      page: 'activities',
      title: 'Activities',
      subtitle: 'Rotating bot presence · hot-reload every ~3s',
      raw: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '',
    });
  });

  app.post('/activities', requireAuth, (req, res) => {
    fs.writeFileSync(path.join(CONFIG, 'activities.yml'), req.body.content, 'utf8');
    configManager.loadAll();
    flash(req, 'success', 'Activities saved (hot-reload active)');
    res.redirect('/activities');
  });

  app.post('/sync-commands', requireAuth, async (req, res) => {
    await moduleLoader.syncAllGuildCommands(req.client);
    flash(req, 'success', 'All guild commands synced');
    res.redirect(req.headers.referer || '/');
  });

  const port = dashCfg.port || 3921;
  const host = dashCfg.host || '127.0.0.1';
  app.listen(port, host, () => {
    logger.info(`Dashboard http://${host}:${port}`);
  });
}

module.exports = { launch };
