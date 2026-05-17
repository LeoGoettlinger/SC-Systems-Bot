const { SlashCommandBuilder } = require("discord.js");
const { getDb } = require("../../core/database");
const { moduleGuard } = require("../../core/moduleUtils");

const inviteCache = new Map();

function onLoad(client) {
  client.guilds.cache.forEach(async (guild) => {
    const invites = await guild.invites.fetch().catch(() => null);
    if (invites) inviteCache.set(guild.id, new Map(invites.map((i) => [i.code, i.uses])));
  });
}

function registerEvents(client) {
  client.on("inviteCreate", async (invite) => {
    const map = inviteCache.get(invite.guild.id) || new Map();
    map.set(invite.code, invite.uses || 0);
    inviteCache.set(invite.guild.id, map);
  });
  client.on("guildMemberAdd", async (member) => {
    const g = moduleGuard(member.guild.id, "invites");
    if (!g.ok) return;
    const newInvites = await member.guild.invites.fetch().catch(() => null);
    if (!newInvites) return;
    const old = inviteCache.get(member.guild.id) || new Map();
    const used = newInvites.find((i) => (old.get(i.code) || 0) < i.uses);
    if (used?.inviter) {
      const db = getDb();
      const ex = db.prepare("SELECT uses FROM invites WHERE guild_id=? AND user_id=?").get(member.guild.id, used.inviter.id);
      if (ex) db.prepare("UPDATE invites SET uses=uses+1 WHERE guild_id=? AND user_id=?").run(member.guild.id, used.inviter.id);
      else db.prepare("INSERT INTO invites (guild_id, user_id, uses) VALUES (?,?,1)").run(member.guild.id, used.inviter.id);
    }
    inviteCache.set(member.guild.id, new Map(newInvites.map((i) => [i.code, i.uses])));
  });
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder().setName("invites").setDescription("Invite leaderboard"),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "invites");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const rows = getDb()
          .prepare("SELECT user_id, uses FROM invites WHERE guild_id=? ORDER BY uses DESC LIMIT 10")
          .all(interaction.guildId);
        const lines = rows.map((r, i) => `${i + 1}. <@${r.user_id}> – ${r.uses}`);
        return interaction.reply({ content: lines.length ? lines.join("\n") : "No invite data." });
      },
    },
  ];
}

module.exports = { id: "invites", onLoad, registerEvents, getSlashCommands };
