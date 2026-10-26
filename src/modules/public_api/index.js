const express = require("express");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_TABLES = ["reports", "suggestions", "polls", "reputation", "invite_tracking", "reminders", "economy", "custom_commands", "auto_responder", "embed_templates", "automations", "protection", "giveaways", "starboard", "analytics_snapshots", "temp_voice_channels", "voice_stats", "leveling", "message_stats"];

let apiApp = null;
let apiServer = null;

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS api_keys (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        key_hash TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        permissions TEXT NOT NULL DEFAULT 'read',
        rate_limit INTEGER NOT NULL DEFAULT 100,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_used INTEGER,
        expires_at INTEGER,
        enabled INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX IF NOT EXISTS idx_api_guild ON api_keys (guild_id);
      CREATE INDEX IF NOT EXISTS idx_api_key ON api_keys (key_hash);
    `);
  } catch (e) {
    logger.error("Failed to init API keys database", { err: e.message });
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("api")
        .setDescription("Manage Public API keys")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(s =>
          s.setName("create")
            .setDescription("Create an API key")
            .addStringOption(o => o.setName("name").setRequired(true).setDescription("Key name"))
            .addStringOption(o => o.setName("permissions").setDescription("Permissions").addChoices(
              { name: "Read Only", value: "read" },
              { name: "Read + Write", value: "read_write" },
              { name: "Admin", value: "admin" }
            ))
            .addIntegerOption(o => o.setName("rate_limit").setDescription("Requests per minute").setMinValue(10).setMaxValue(10000).setRequired(false))
            .addIntegerOption(o => o.setName("expires_days").setDescription("Expires in days").setMinValue(1).setMaxValue(365).setRequired(false)))
        .addSubcommand(s =>
          s.setName("list")
            .setDescription("List API keys"))
        .addSubcommand(s =>
          s.setName("revoke")
            .setDescription("Revoke an API key")
            .addStringOption(o => o.setName("key").setDescription("API key").setRequired(true))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "public_api");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "create") {
            const name = interaction.options.getString("name");
            const permissions = interaction.options.getString("permissions") || "read";
            const rateLimit = interaction.options.getInteger("rate_limit") || 100;
            const expiresDays = interaction.options.getInteger("expires_days");

            const key = `sc_${require("crypto").randomBytes(32).toString("hex")}`;
            const keyHash = require("crypto").createHash("sha256").update(key).digest("hex");
            const expiresAt = expiresDays ? Date.now() + expiresDays * 86400000 : null;

            getDb().prepare(`
              INSERT INTO api_keys (guild_id, key_hash, name, permissions, rate_limit, created_by, created_at, expires_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(guildId, keyHash, name, permissions, rateLimit, interaction.user.id, Date.now(), expiresAt);

            return interaction.reply({ content: `✅ API key created: \`${key}\`\n⚠️ Save this key - it won't be shown again!`, ephemeral: true });
          }

          if (sub === "list") {
            const keys = getDb().prepare(`SELECT id, name, permissions, rate_limit, created_at, last_used, enabled FROM api_keys WHERE guild_id = ?`).all(guildId);
            if (!keys.length) return interaction.reply({ content: "No API keys", ephemeral: true });

            const lines = keys.map(k => `#${k.id} ${k.name} (${k.permissions}) - ${k.enabled ? "🟢" : "🔴"} - Last used: ${k.last_used ? `<t:${Math.floor(k.last_used / 1000)}:R>` : "Never"}`);
            return interaction.reply({ content: lines.join("\n"), ephemeral: true });
          }

          if (sub === "revoke") {
            const key = interaction.options.getString("key");
            const keyHash = require("crypto").createHash("sha256").update(key).digest("hex");
            getDb().prepare(`UPDATE api_keys SET enabled = 0 WHERE key_hash = ? AND guild_id = ?`).run(keyHash, guildId);
            return interaction.reply({ content: "✅ API key revoked", ephemeral: true });
          }
        } catch (e) {
          logger.error("API error", { err: e.message });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

function startApiServer(port = 3001) {
  if (apiServer) return;

  apiApp = express();
  apiApp.use(express.json());

  apiApp.use((req, res, next) => {
    const key = req.headers["x-api-key"];
    if (!key) return res.status(401).json({ error: "Missing API key" });

    const keyHash = require("crypto").createHash("sha256").update(key).digest("hex");
    const row = getDb().prepare(`SELECT * FROM api_keys WHERE key_hash = ? AND enabled = 1`).get(keyHash);

    if (!row) return res.status(401).json({ error: "Invalid API key" });
    if (row.expires_at && row.expires_at < Date.now()) return res.status(401).json({ error: "API key expired" });

    req.apiKey = row;
    next();
  });

  apiApp.get("/api/v1/guilds/:guildId/reports", (req, res) => {
    const { guildId } = req.params;
    const reports = getDb().prepare(`SELECT * FROM reports WHERE guild_id = ? ORDER BY created_at DESC LIMIT 100`).all(guildId);
    res.json({ success: true, data: reports });
  });

  apiApp.get("/api/v1/guilds/:guildId/suggestions", (req, res) => {
    const { guildId } = req.params;
    const suggestions = getDb().prepare(`SELECT * FROM suggestions WHERE guild_id = ? ORDER BY upvotes DESC LIMIT 100`).all(guildId);
    res.json({ success: true, data: suggestions });
  });

  apiApp.get("/api/v1/guilds/:guildId/economy/:userId", (req, res) => {
    const { guildId, userId } = req.params;
    const eco = getDb().prepare(`SELECT * FROM economy WHERE guild_id = ? AND user_id = ?`).get(guildId, userId);
    res.json({ success: true, data: eco || { balance: 0, bank: 0 } });
  });

  apiApp.get("/api/v1/guilds/:guildId/invites", (req, res) => {
    const { guildId } = req.params;
    const invites = getDb().prepare(`SELECT * FROM invite_tracking WHERE guild_id = ? ORDER BY uses DESC`).all(guildId);
    res.json({ success: true, data: invites });
  });

  apiApp.post("/api/v1/guilds/:guildId/webhook", (req, res) => {
    const { guildId } = req.params;
    const { event, data } = req.body;

    getDb().prepare(`
      INSERT INTO protection_raid_log (guild_id, type, user_id, details, action_taken, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(guildId, "webhook", data.user_id || "system", JSON.stringify(data), event, Date.now());

    res.json({ success: true, received: true });
  });

  apiServer = apiApp.listen(port, () => {
    logger.info(`Public API server listening on port ${port}`);
  });
}

function stopApiServer() {
  if (apiServer) {
    apiServer.close();
    apiServer = null;
    apiApp = null;
  }
}

function registerEvents(client) {
  initDatabase();
  const port = process.env.API_PORT || 3001;
  startApiServer(port);
  logger.info("Public API module loaded");
}

process.on("SIGTERM", stopApiServer);
process.on("SIGINT", stopApiServer);

module.exports = { id: "public_api", getSlashCommands, registerEvents, initDatabase, startApiServer, stopApiServer };