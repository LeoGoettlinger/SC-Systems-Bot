const { getDb } = require('./database');
const configManager = require('./configManager');
const { moduleGuard } = require('./moduleUtils');

function xpForLevel(l) {
  return 5 * l * l + 50 * l + 100;
}

async function applyLevelRoles(member, level) {
  const roles = configManager.getModuleConfig(member.guild.id, 'leveling').level_roles || {};
  for (const [lvl, roleId] of Object.entries(roles)) {
    if (level >= parseInt(lvl, 10)) await member.roles.add(roleId).catch(() => {});
  }
}

function trackMessage(msg) {
  const db = getDb();
  const statsOk = moduleGuard(msg.guild.id, 'stats').ok;
  const levelOk = moduleGuard(msg.guild.id, 'leveling').ok;

  if (statsOk) {
    const ex = db
      .prepare('SELECT count FROM message_stats WHERE guild_id=? AND user_id=?')
      .get(msg.guild.id, msg.author.id);
    if (ex)
      db.prepare('UPDATE message_stats SET count=count+1 WHERE guild_id=? AND user_id=?').run(
        msg.guild.id,
        msg.author.id
      );
    else
      db.prepare('INSERT INTO message_stats (guild_id, user_id, count) VALUES (?,?,1)').run(
        msg.guild.id,
        msg.author.id
      );
  }

  if (!levelOk) return;

  const cfg = configManager.getModuleConfig(msg.guild.id, 'leveling');
  let row = db
    .prepare('SELECT * FROM leveling WHERE guild_id=? AND user_id=?')
    .get(msg.guild.id, msg.author.id);
  const now = Date.now();
  if (row && now - row.last_xp < (cfg.cooldown_seconds || 60) * 1000) return;

  const add =
    Math.floor(Math.random() * ((cfg.xp_max || 25) - (cfg.xp_min || 15) + 1)) + (cfg.xp_min || 15);
  if (!row) {
    db.prepare(
      'INSERT INTO leveling (guild_id, user_id, xp, level, last_xp) VALUES (?,?,?,?,?)'
    ).run(msg.guild.id, msg.author.id, add, 0, now);
    return;
  }

  let xp = row.xp + add;
  let level = row.level;
  while (xp >= xpForLevel(level + 1)) {
    xp -= xpForLevel(level + 1);
    level++;
    if (cfg.level_up_message !== false) {
      msg.channel.send(`🎉 ${msg.author} → level **${level}**!`).catch(() => {});
    }
    applyLevelRoles(msg.member, level);
  }
  db.prepare('UPDATE leveling SET xp=?, level=?, last_xp=? WHERE guild_id=? AND user_id=?').run(
    xp,
    level,
    now,
    msg.guild.id,
    msg.author.id
  );
}

function registerMessageTracking(client) {
  client.on('messageCreate', msg => {
    if (!msg.guild || msg.author.bot) return;
    if (!moduleGuard(msg.guild.id, 'stats').ok && !moduleGuard(msg.guild.id, 'leveling').ok) return;
    trackMessage(msg);
  });
}

module.exports = { registerMessageTracking, xpForLevel, trackMessage };
