const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { getDb } = require("../../core/database");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function xpForLevel(l) {
  return 5 * l * l + 50 * l + 100;
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("level")
        .setDescription("Leveling & role rewards (Multipurpose ranking port)")
        .addSubcommand((s) => s.setName("rank").addUserOption((o) => o.setName("user")))
        .addSubcommand((s) => s.setName("leaderboard"))
        .addSubcommand((s) =>
          s
            .setName("setrole")
            .setDescription("Role at level (admin)")
            .addIntegerOption((o) => o.setName("level").setRequired(true).setMinValue(1))
            .addRoleOption((o) => o.setName("role").setRequired(true))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "leveling");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sub = interaction.options.getSubcommand();
        const db = getDb();

        if (sub === "setrole") {
          if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
            return interaction.reply({ content: "Admin only.", ephemeral: true });
          }
          const sc = configManager.getServerConfig(interaction.guildId);
          sc.modules = sc.modules || {};
          sc.modules.leveling = sc.modules.leveling || { config: { level_roles: {} } };
          sc.modules.leveling.config.level_roles = sc.modules.leveling.config.level_roles || {};
          sc.modules.leveling.config.level_roles[interaction.options.getInteger("level")] = interaction.options.getRole("role").id;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "Level role saved.", ephemeral: true });
        }

        const uid = interaction.options.getUser("user")?.id || interaction.user.id;
        if (sub === "rank") {
          const row = db.prepare("SELECT * FROM leveling WHERE guild_id=? AND user_id=?").get(interaction.guildId, uid) || { xp: 0, level: 0 };
          return interaction.reply({ content: `<@${uid}> – Level **${row.level}** | XP **${row.xp}** / ${xpForLevel(row.level + 1)}` });
        }
        const rows = db.prepare("SELECT user_id, xp, level FROM leveling WHERE guild_id=? ORDER BY xp DESC LIMIT 15").all(interaction.guildId);
        const lines = rows.map((r, i) => `${i + 1}. <@${r.user_id}> L${r.level} (${r.xp} XP)`);
        return interaction.reply({ content: lines.length ? lines.join("\n") : "No data." });
      },
    },
  ];
}

async function applyLevelRoles(member, level) {
  const roles = configManager.getModuleConfig(member.guild.id, "leveling").level_roles || {};
  for (const [lvl, roleId] of Object.entries(roles)) {
    if (level >= parseInt(lvl, 10)) await member.roles.add(roleId).catch(() => {});
  }
}

function registerEvents(client) {
  client.on("messageCreate", async (msg) => {
    if (!msg.guild || msg.author.bot) return;
    const g = moduleGuard(msg.guild.id, "leveling");
    if (!g.ok) return;
    const cfg = configManager.getModuleConfig(msg.guild.id, "leveling");
    const db = getDb();
    let row = db.prepare("SELECT * FROM leveling WHERE guild_id=? AND user_id=?").get(msg.guild.id, msg.author.id);
    const now = Date.now();
    if (row && now - row.last_xp < (cfg.cooldown_seconds || 60) * 1000) return;
    const add = Math.floor(Math.random() * ((cfg.xp_max || 25) - (cfg.xp_min || 15) + 1)) + (cfg.xp_min || 15);
    if (!row) {
      db.prepare("INSERT INTO leveling (guild_id, user_id, xp, level, last_xp) VALUES (?,?,?,?,?)").run(
        msg.guild.id,
        msg.author.id,
        add,
        0,
        now
      );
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
      await applyLevelRoles(msg.member, level);
    }
    db.prepare("UPDATE leveling SET xp=?, level=?, last_xp=? WHERE guild_id=? AND user_id=?").run(
      xp,
      level,
      now,
      msg.guild.id,
      msg.author.id
    );
  });
}

module.exports = { id: "leveling", getSlashCommands, registerEvents };
