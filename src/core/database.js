const fs = require('fs');

const Database = require('better-sqlite3');

const { DATA } = require('./paths');
const logger = require('./logger');

let db;
const statementCache = new Map();
const CACHE_MAX_SIZE = 500;

function init(dbPath) {
  if (!fs.existsSync(DATA)) fs.mkdirSync(DATA, { recursive: true });
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('mmap_size = 268435456');
  db.exec(`
    CREATE TABLE IF NOT EXISTS economy (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      balance INTEGER NOT NULL DEFAULT 0,
      last_daily INTEGER DEFAULT 0,
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS leveling (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      xp INTEGER NOT NULL DEFAULT 0,
      level INTEGER NOT NULL DEFAULT 0,
      last_xp INTEGER DEFAULT 0,
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS warnings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      moderator_id TEXT NOT NULL,
      reason TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL UNIQUE,
      owner_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      claimed_by TEXT,
      priority TEXT DEFAULT 'normal',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS birthdays (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      day INTEGER NOT NULL,
      month INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS invites (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      uses INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS policy_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event TEXT NOT NULL,
      detail TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS custom_commands (
      guild_id TEXT NOT NULL,
      name TEXT NOT NULL,
      response TEXT NOT NULL,
      PRIMARY KEY (guild_id, name)
    );
    CREATE TABLE IF NOT EXISTS aliases (
      guild_id TEXT NOT NULL,
      alias TEXT NOT NULL,
      command TEXT NOT NULL,
      PRIMARY KEY (guild_id, alias)
    );
    CREATE TABLE IF NOT EXISTS reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT,
      user_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message TEXT NOT NULL,
      remind_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shop_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      role_id TEXT
    );
    CREATE TABLE IF NOT EXISTS reputation (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS message_stats (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS starboard (
      guild_id TEXT NOT NULL,
      source_message_id TEXT NOT NULL,
      starboard_message_id TEXT NOT NULL,
      PRIMARY KEY (guild_id, source_message_id)
    );
    CREATE TABLE IF NOT EXISTS bank (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      amount INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS modlog_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      action TEXT NOT NULL,
      detail TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS social_feeds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      url TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      last_guid TEXT
    );
  `);
  try {
    db.exec(`ALTER TABLE tickets ADD COLUMN claimed_by TEXT`);
  } catch {
    /* exists */
  }
  try {
    db.exec(`ALTER TABLE tickets ADD COLUMN priority TEXT DEFAULT 'normal'`);
  } catch {
    /* exists */
  }

  precompileStatements();
  logger.info('SQLite database ready', { path: dbPath });
  return db;
}

function precompileStatements() {
  const statements = {
    'economy.upsert':
      'INSERT INTO economy (guild_id, user_id, balance, last_daily) VALUES (?, ?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET balance = excluded.balance, last_daily = excluded.last_daily',
    'economy.get': 'SELECT * FROM economy WHERE guild_id = ? AND user_id = ?',
    'economy.add': 'UPDATE economy SET balance = balance + ? WHERE guild_id = ? AND user_id = ?',
    'economy.set': 'UPDATE economy SET balance = ? WHERE guild_id = ? AND user_id = ?',
    'economy.top':
      'SELECT user_id, balance FROM economy WHERE guild_id = ? ORDER BY balance DESC LIMIT ?',
    'economy.delete': 'DELETE FROM economy WHERE guild_id = ? AND user_id = ?',

    'leveling.upsert':
      'INSERT INTO leveling (guild_id, user_id, xp, level, last_xp) VALUES (?, ?, ?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET xp = excluded.xp, level = excluded.level, last_xp = excluded.last_xp',
    'leveling.get': 'SELECT * FROM leveling WHERE guild_id = ? AND user_id = ?',
    'leveling.addXp':
      'UPDATE leveling SET xp = xp + ?, last_xp = ? WHERE guild_id = ? AND user_id = ?',
    'leveling.setLevel': 'UPDATE leveling SET level = ?, xp = ? WHERE guild_id = ? AND user_id = ?',
    'leveling.top':
      'SELECT user_id, xp, level FROM leveling WHERE guild_id = ? ORDER BY xp DESC LIMIT ?',
    'leveling.delete': 'DELETE FROM leveling WHERE guild_id = ? AND user_id = ?',

    'warnings.add':
      'INSERT INTO warnings (guild_id, user_id, moderator_id, reason, created_at) VALUES (?, ?, ?, ?, ?)',
    'warnings.get':
      'SELECT * FROM warnings WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC',
    'warnings.getById': 'SELECT * FROM warnings WHERE id = ?',
    'warnings.delete': 'DELETE FROM warnings WHERE id = ?',
    'warnings.clear': 'DELETE FROM warnings WHERE guild_id = ? AND user_id = ?',

    'tickets.create':
      "INSERT INTO tickets (guild_id, channel_id, owner_id, status, priority, created_at) VALUES (?, ?, ?, 'open', 'normal', ?)",
    'tickets.getByChannel': 'SELECT * FROM tickets WHERE channel_id = ?',
    'tickets.getByGuild': 'SELECT * FROM tickets WHERE guild_id = ? ORDER BY created_at DESC',
    'tickets.getOpen':
      "SELECT * FROM tickets WHERE guild_id = ? AND status = 'open' ORDER BY created_at DESC",
    'tickets.claim': "UPDATE tickets SET claimed_by = ?, status = 'claimed' WHERE channel_id = ?",
    'tickets.close': "UPDATE tickets SET status = 'closed' WHERE channel_id = ?",
    'tickets.setPriority': 'UPDATE tickets SET priority = ? WHERE channel_id = ?',

    'birthdays.set':
      'INSERT INTO birthdays (guild_id, user_id, day, month) VALUES (?, ?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET day = excluded.day, month = excluded.month',
    'birthdays.get': 'SELECT * FROM birthdays WHERE guild_id = ? AND user_id = ?',
    'birthdays.getTodays': 'SELECT * FROM birthdays WHERE day = ? AND month = ?',
    'birthdays.delete': 'DELETE FROM birthdays WHERE guild_id = ? AND user_id = ?',

    'invites.upsert':
      'INSERT INTO invites (guild_id, user_id, uses) VALUES (?, ?, 1) ON CONFLICT(guild_id, user_id) DO UPDATE SET uses = uses + 1',
    'invites.get': 'SELECT * FROM invites WHERE guild_id = ? AND user_id = ?',
    'invites.getGuild': 'SELECT * FROM invites WHERE guild_id = ? ORDER BY uses DESC',

    'policy_log.add': 'INSERT INTO policy_log (event, detail, created_at) VALUES (?, ?, ?)',

    'custom_commands.set':
      'INSERT INTO custom_commands (guild_id, name, response) VALUES (?, ?, ?) ON CONFLICT(guild_id, name) DO UPDATE SET response = excluded.response',
    'custom_commands.get': 'SELECT * FROM custom_commands WHERE guild_id = ? AND name = ?',
    'custom_commands.list': 'SELECT * FROM custom_commands WHERE guild_id = ?',
    'custom_commands.delete': 'DELETE FROM custom_commands WHERE guild_id = ? AND name = ?',

    'aliases.set':
      'INSERT INTO aliases (guild_id, alias, command) VALUES (?, ?, ?) ON CONFLICT(guild_id, alias) DO UPDATE SET command = excluded.command',
    'aliases.get': 'SELECT * FROM aliases WHERE guild_id = ? AND alias = ?',
    'aliases.list': 'SELECT * FROM aliases WHERE guild_id = ?',
    'aliases.delete': 'DELETE FROM aliases WHERE guild_id = ? AND alias = ?',

    'reminders.add':
      'INSERT INTO reminders (guild_id, user_id, channel_id, message, remind_at) VALUES (?, ?, ?, ?, ?)',
    'reminders.getDue': 'SELECT * FROM reminders WHERE remind_at <= ?',
    'reminders.delete': 'DELETE FROM reminders WHERE id = ?',
    'reminders.getUser':
      'SELECT * FROM reminders WHERE user_id = ? AND guild_id = ? ORDER BY remind_at',

    'shop_items.add': 'INSERT INTO shop_items (guild_id, name, price, role_id) VALUES (?, ?, ?, ?)',
    'shop_items.list': 'SELECT * FROM shop_items WHERE guild_id = ?',
    'shop_items.get': 'SELECT * FROM shop_items WHERE id = ?',
    'shop_items.delete': 'DELETE FROM shop_items WHERE id = ?',

    'reputation.add':
      'INSERT INTO reputation (guild_id, user_id, target_id, created_at) VALUES (?, ?, ?, ?)',
    'reputation.count':
      'SELECT COUNT(*) as count FROM reputation WHERE guild_id = ? AND target_id = ?',
    'reputation.hasGiven':
      'SELECT 1 FROM reputation WHERE guild_id = ? AND user_id = ? AND target_id = ?',

    'message_stats.upsert':
      'INSERT INTO message_stats (guild_id, user_id, count) VALUES (?, ?, 1) ON CONFLICT(guild_id, user_id) DO UPDATE SET count = count + 1',
    'message_stats.get': 'SELECT * FROM message_stats WHERE guild_id = ? AND user_id = ?',
    'message_stats.top':
      'SELECT user_id, count FROM message_stats WHERE guild_id = ? ORDER BY count DESC LIMIT ?',

    'starboard.set':
      'INSERT INTO starboard (guild_id, source_message_id, starboard_message_id) VALUES (?, ?, ?) ON CONFLICT(guild_id, source_message_id) DO UPDATE SET starboard_message_id = excluded.starboard_message_id',
    'starboard.get': 'SELECT * FROM starboard WHERE guild_id = ? AND source_message_id = ?',
    'starboard.delete': 'DELETE FROM starboard WHERE guild_id = ? AND source_message_id = ?',

    'bank.upsert':
      'INSERT INTO bank (guild_id, user_id, amount) VALUES (?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET amount = excluded.amount',
    'bank.get': 'SELECT * FROM bank WHERE guild_id = ? AND user_id = ?',
    'bank.add': 'UPDATE bank SET amount = amount + ? WHERE guild_id = ? AND user_id = ?',

    'modlog.add':
      'INSERT INTO modlog_entries (guild_id, action, detail, created_at) VALUES (?, ?, ?, ?)',
    'modlog.list':
      'SELECT * FROM modlog_entries WHERE guild_id = ? ORDER BY created_at DESC LIMIT ?',

    'social_feeds.add':
      'INSERT INTO social_feeds (guild_id, url, channel_id, last_guid) VALUES (?, ?, ?, ?)',
    'social_feeds.list': 'SELECT * FROM social_feeds WHERE guild_id = ?',
    'social_feeds.updateGuid': 'UPDATE social_feeds SET last_guid = ? WHERE id = ?',
    'social_feeds.delete': 'DELETE FROM social_feeds WHERE id = ?',
  };

  for (const [name, sql] of Object.entries(statements)) {
    try {
      statementCache.set(name, db.prepare(sql));
    } catch (e) {
      logger.warn(`Failed to prepare statement: ${name}`, { error: e.message });
    }
  }
  logger.debug(`Precompiled ${statementCache.size} statements`);
}

function prepare(sql) {
  if (statementCache.has(sql)) {
    return statementCache.get(sql);
  }
  if (statementCache.size >= CACHE_MAX_SIZE) {
    const firstKey = statementCache.keys().next().value;
    statementCache.delete(firstKey);
  }
  const stmt = db.prepare(sql);
  statementCache.set(sql, stmt);
  return stmt;
}

function getStatement(name) {
  return statementCache.get(name);
}

function getDb() {
  if (!db) throw new Error('Database not initialized');
  return db;
}

function getCacheStats() {
  return {
    size: statementCache.size,
    maxSize: CACHE_MAX_SIZE,
    statements: Array.from(statementCache.keys()),
  };
}

module.exports = { init, getDb, prepare, getStatement, getCacheStats };
