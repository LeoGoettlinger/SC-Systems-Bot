const express = require("express");
const session = require("express-session");
const path = require("path");
const fs = require("fs");
const { CONFIG, LOGS } = require("../core/paths");
const configManager = require("../core/configManager");
const keySystem = require("../core/keySystem");
const logger = require("../core/logger");
const moduleLoader = require("../loaders/moduleLoader");
const { getDb } = require("../core/database");

const loginAttempts = new Map();
const MAX_LOGIN_ATTEMPTS = 8;
const LOCKOUT_MS = 15 * 60 * 1000;

const oauth = require("./oauth");

function getPassword() {
  return (
    process.env.DASHBOARD_PASSWORD ||
    configManager.cache.dashboard?.dashboard?.password ||
    "change-me-before-production"
  );
}

function requireAuth(req, res, next) {
  if (oauth.isAuthenticated(req)) return next();
  return res.redirect("/login");
}

function flash(req, type, msg) {
  req.session.flash = { type, msg };
}

function takeFlash(req) {
  const f = req.session.flash;
  delete req.session.flash;
  return f || null;
}

function listModuleIds() {
  return Object.keys(configManager.cache.modules?.modules || {}).sort();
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

function launch(client) {
  const dashCfg = configManager.cache.dashboard?.dashboard || {};
  if (dashCfg.enabled === false) {
    logger.info("Dashboard disabled in config/dashboard.yml");
    return;
  }

  const app = express();
  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "views"));
  app.disable("x-powered-by");
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));
  app.use(express.json({ limit: "1mb" }));
  app.use("/static", express.static(path.join(__dirname, "public")));
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    next();
  });
  app.use(
    session({
      secret: process.env.SESSION_SECRET || `${getPassword()}-sc-systems-v2`,
      resave: false,
      saveUninitialized: false,
      cookie: { maxAge: 7 * 24 * 60 * 60 * 1000, httpOnly: true, sameSite: "lax" },
    })
  );
  app.use((req, res, next) => {
    req.client = client;
    res.locals.flash = takeFlash(req);
    res.locals.user = req.session?.user || null;
    res.locals.oauthEnabled = oauth.getOAuthConfig().enabled && !!process.env.DISCORD_CLIENT_SECRET;
    next();
  });

  oauth.registerOAuthRoutes(app, client);

  app.get("/login", (req, res) => {
    if (oauth.isAuthenticated(req)) return res.redirect("/");
    const errMap = {
      oauth_not_configured: "Discord OAuth not configured (set DISCORD_CLIENT_SECRET).",
      not_authorized: "Your Discord account is not allowed to access this dashboard.",
      oauth_failed: "Discord login failed. Try again or use password.",
      invalid_state: "Invalid OAuth state. Try again.",
    };
    render(res, "login", {
      error: req.query.error ? errMap[req.query.error] || "Login error" : null,
      page: "login",
      oauthEnabled: oauth.getOAuthConfig().enabled && !!process.env.DISCORD_CLIENT_SECRET,
      passwordFallback: oauth.getOAuthConfig().allowPasswordFallback,
    });
  });

  app.post("/login", (req, res) => {
    if (!oauth.getOAuthConfig().allowPasswordFallback) {
      return render(res, "login", { error: "Password login disabled. Use Discord.", page: "login", oauthEnabled: true, passwordFallback: false });
    }
    const ip = req.ip || "local";
    const rate = checkLoginRate(ip);
    if (!rate.ok) {
      const mins = Math.ceil(rate.wait / 60000);
      return render(res, "login", {
        error: `Too many attempts. Wait ${mins} min.`,
        page: "login",
        oauthEnabled: oauth.getOAuthConfig().enabled && !!process.env.DISCORD_CLIENT_SECRET,
        passwordFallback: oauth.getOAuthConfig().allowPasswordFallback,
      });
    }
    if (req.body.password === getPassword()) {
      loginAttempts.delete(ip);
      req.session.authed = true;
      delete req.session.user;
      flash(req, "success", "Welcome back!");
      return res.redirect("/");
    }
    recordLoginFail(ip, rate.rec);
    render(res, "login", {
      error: "Invalid password",
      page: "login",
      oauthEnabled: oauth.getOAuthConfig().enabled && !!process.env.DISCORD_CLIENT_SECRET,
      passwordFallback: oauth.getOAuthConfig().allowPasswordFallback,
    });
  });

  app.post("/logout", requireAuth, (req, res) => {
    req.session.destroy(() => res.redirect("/login"));
  });

  app.get("/api/stats", requireAuth, (req, res) => {
    let activated = 0;
    let cmdTotal = 0;
    for (const [, g] of client.guilds.cache) {
      if (keySystem.isGuildActivated(g.id)) {
        activated++;
        cmdTotal += moduleLoader.getGuildCommandStats(g.id).total;
      }
    }
    res.json({
      guilds: client.guilds.cache.size,
      activated,
      keys: Object.keys(keySystem.getKeys()).length,
      modules: listModuleIds().length,
      ping: client.ws.ping,
      uptime: Math.floor(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
      avgCommandsPerGuild: activated ? Math.round(cmdTotal / activated) : 0,
    });
  });

  app.get("/", requireAuth, (req, res) => {
    let activated = 0;
    for (const [, g] of client.guilds.cache) {
      if (keySystem.isGuildActivated(g.id)) activated++;
    }
    render(res, "home", {
      page: "home",
      query: req.query,
      stats: {
        guilds: client.guilds.cache.size,
        activated,
        keys: Object.keys(keySystem.getKeys()).length,
        modules: listModuleIds().length,
        ping: client.ws.ping,
        uptime: Math.floor(process.uptime()),
        memory: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
      },
    });
  });

  app.get("/keys", requireAuth, (req, res) => {
    render(res, "keys", { page: "keys", keys: keySystem.getKeys(), moduleIds: listModuleIds() });
  });

  app.post("/keys/create", requireAuth, (req, res) => {
    const max = parseInt(req.body.max_servers, 10) || 1;
    let modules = "all";
    if (req.body.modules === "pick") {
      const list = req.body.modules_list;
      const arr = Array.isArray(list) ? list : list ? [list] : [];
      modules = arr.length ? arr.join(",") : "all";
    }
    const result = keySystem.createKey({
      maxServers: max,
      expiresAt: req.body.expires || null,
      description: req.body.description || "",
      modules,
    });
    if (!result.ok) {
      flash(req, "error", result.violations.join(" "));
      return res.redirect("/keys");
    }
    flash(req, "success", `Key created: ${result.code}`);
    res.redirect("/keys");
  });

  app.post("/keys/disable", requireAuth, (req, res) => {
    keySystem.deactivateKey(String(req.body.code).trim().toUpperCase());
    flash(req, "success", "Key disabled");
    res.redirect("/keys");
  });

  app.get("/modules", requireAuth, (req, res) => {
    render(res, "modules", { page: "modules", modules: configManager.cache.modules?.modules || {} });
  });

  app.post("/modules/toggle", requireAuth, async (req, res) => {
    const { name, enabled } = req.body;
    const mods = configManager.cache.modules;
    if (mods.modules[name]) {
      mods.modules[name].enabled = enabled === "true";
      configManager.writeYaml(path.join(CONFIG, "modules.yml"), mods);
      configManager.loadAll();
      await moduleLoader.reloadAll(client);
      flash(req, "success", `${name} → ${enabled === "true" ? "ON" : "OFF"}`);
    }
    res.redirect("/modules");
  });

  app.get("/servers", requireAuth, (req, res) => {
    const list = [];
    for (const [, g] of client.guilds.cache) {
      const sc = configManager.getServerConfig(g.id);
      const cmdStats = moduleLoader.getGuildCommandStats(g.id);
      list.push({
        id: g.id,
        name: g.name,
        members: g.memberCount,
        activated: sc.activated,
        key: sc.activation_key,
        modules: sc.licensed_modules ?? keySystem.getLicensedModules(g.id),
        commands: cmdStats.total,
      });
    }
    list.sort((a, b) => a.name.localeCompare(b.name));
    render(res, "servers", { page: "servers", servers: list });
  });

  app.get("/servers/:id", requireAuth, (req, res) => {
    const guild = client.guilds.cache.get(req.params.id);
    if (!guild) return res.status(404).send("Guild not found");
    const sc = configManager.getServerConfig(guild.id);
    const cmdStats = moduleLoader.getGuildCommandStats(guild.id);
    render(res, "server-detail", {
      page: "servers",
      guild: { id: guild.id, name: guild.name, icon: guild.iconURL() },
      config: sc,
      moduleIds: listModuleIds(),
      cmdStats,
    });
  });

  app.post("/servers/:id", requireAuth, async (req, res) => {
    const sc = configManager.getServerConfig(req.params.id);
    sc.language = req.body.language || sc.language;
    sc.prefix = { enabled: req.body.prefix_enabled === "on", char: req.body.prefix_char || "!" };
    sc.setup_channel_id = req.body.setup_channel_id || null;
    sc.modules = sc.modules || {};

    const setModCfg = (id, key, val) => {
      sc.modules[id] = sc.modules[id] || { config: {} };
      sc.modules[id].config = sc.modules[id].config || {};
      if (val !== undefined && val !== "") sc.modules[id].config[key] = val;
    };

    setModCfg("modlog", "channel_id", req.body.modlog_channel);
    setModCfg("welcome", "channel_id", req.body.welcome_channel);
    setModCfg("welcome", "leave_channel_id", req.body.leave_channel);
    setModCfg("tickets", "support_role_id", req.body.ticket_support_role);
    setModCfg("tickets", "transcript_channel_id", req.body.ticket_transcript_channel);

    if (req.body.modules) {
      for (const id of listModuleIds()) {
        sc.modules[id] = { ...(sc.modules[id] || {}), enabled: req.body[`mod_${id}`] === "on" };
      }
    }
    configManager.saveServerConfig(req.params.id, sc);
    await moduleLoader.registerGuildCommands(client, req.params.id).catch(() => {});
    flash(req, "success", "Server saved & commands synced");
    res.redirect(`/servers/${req.params.id}`);
  });

  app.get("/logs", requireAuth, (req, res) => {
    const logFile = path.join(LOGS, "bot.log");
    let tail = "";
    if (fs.existsSync(logFile)) {
      tail = fs.readFileSync(logFile, "utf8").split("\n").slice(-250).join("\n");
    }
    let policy = [];
    try {
      policy = getDb().prepare("SELECT * FROM policy_log ORDER BY id DESC LIMIT 50").all();
    } catch {
      /* */
    }
    render(res, "logs", { page: "logs", tail, policy });
  });

  app.get("/broadcast", requireAuth, (req, res) => {
    render(res, "broadcast", { page: "broadcast", sent: null });
  });

  app.post("/broadcast", requireAuth, async (req, res) => {
    let sent = 0;
    for (const [, guild] of client.guilds.cache) {
      if (!keySystem.isGuildActivated(guild.id)) continue;
      const sc = configManager.getServerConfig(guild.id);
      const chId = sc.setup_channel_id || configManager.cache.config?.admin?.broadcast_channel_id;
      const ch = chId ? guild.channels.cache.get(chId) : guild.systemChannel;
      if (ch?.isTextBased()) {
        await ch.send({ content: req.body.message }).catch(() => {});
        sent++;
      }
    }
    flash(req, "success", `Broadcast sent to ${sent} servers`);
    res.redirect("/broadcast");
  });

  app.get("/activities", requireAuth, (req, res) => {
    const file = path.join(CONFIG, "activities.yml");
    render(res, "activities", { page: "activities", raw: fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "" });
  });

  app.post("/activities", requireAuth, (req, res) => {
    fs.writeFileSync(path.join(CONFIG, "activities.yml"), req.body.content, "utf8");
    configManager.loadAll();
    flash(req, "success", "Activities saved (hot-reload active)");
    res.redirect("/activities");
  });

  app.post("/sync-commands", requireAuth, async (req, res) => {
    await moduleLoader.syncAllGuildCommands(client);
    flash(req, "success", "All guild commands synced");
    res.redirect("/");
  });

  const port = dashCfg.port || 3921;
  const host = dashCfg.host || "127.0.0.1";
  app.listen(port, host, () => {
    logger.info(`Dashboard http://${host}:${port}`);
  });
}

module.exports = { launch };
