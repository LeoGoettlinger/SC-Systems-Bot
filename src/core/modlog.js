const { EmbedBuilder } = require("discord.js");
const configManager = require("./configManager");
const { getDb } = require("./database");

async function sendModLog(guild, action, details, color = 0xed4245) {
  const cfg = configManager.getModuleConfig(guild.id, "modlog");
  const chId = cfg.channel_id || configManager.getModuleConfig(guild.id, "logging")?.channel_id;
  const ch = guild.channels.cache.get(chId);
  if (!ch?.isTextBased()) return;
  const embed = new EmbedBuilder().setTitle(action).setDescription(details).setColor(color).setTimestamp();
  await ch.send({ embeds: [embed] }).catch(() => {});
  try {
    getDb()
      .prepare("INSERT INTO modlog_entries (guild_id, action, detail, created_at) VALUES (?,?,?,?)")
      .run(guild.id, action, details.slice(0, 500), Date.now());
  } catch {
    /* table optional */
  }
}

module.exports = { sendModLog };
