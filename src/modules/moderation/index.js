const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
} = require("discord.js");
const { getDb } = require("../../core/database");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { parseDuration } = require("../../core/helpers");
const { sendModLog } = require("../../core/modlog");

function mod() {
  return new SlashCommandBuilder()
    .setName("mod")
    .setDescription("Moderation (merged: ModerationBot, discord-js-bot, Multipurpose, Red)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addSubcommand((s) =>
      s.setName("ban").addUserOption((o) => o.setName("user").setRequired(true)).addStringOption((o) => o.setName("reason"))
    )
    .addSubcommand((s) =>
      s.setName("unban").addStringOption((o) => o.setName("userid").setRequired(true))
    )
    .addSubcommand((s) =>
      s.setName("kick").addUserOption((o) => o.setName("user").setRequired(true)).addStringOption((o) => o.setName("reason"))
    )
    .addSubcommand((s) =>
      s
        .setName("softban")
        .addUserOption((o) => o.setName("user").setRequired(true))
        .addIntegerOption((o) => o.setName("days").setMinValue(1).setMaxValue(7))
    )
    .addSubcommand((s) =>
      s.setName("warn").addUserOption((o) => o.setName("user").setRequired(true)).addStringOption((o) => o.setName("reason").setRequired(true))
    )
    .addSubcommand((s) =>
      s.setName("warnings").addUserOption((o) => o.setName("user").setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName("timeout")
        .addUserOption((o) => o.setName("user").setRequired(true))
        .addStringOption((o) => o.setName("duration"))
        .addStringOption((o) => o.setName("reason"))
    )
    .addSubcommand((s) =>
      s.setName("untimeout").addUserOption((o) => o.setName("user").setRequired(true))
    )
    .addSubcommand((s) =>
      s.setName("purge").addIntegerOption((o) => o.setName("amount").setRequired(true).setMinValue(1).setMaxValue(100))
    )
    .addSubcommand((s) =>
      s.setName("lock").addChannelOption((o) => o.setName("channel"))
    )
    .addSubcommand((s) =>
      s.setName("unlock").addChannelOption((o) => o.setName("channel"))
    )
    .addSubcommand((s) =>
      s
        .setName("slowmode")
        .addIntegerOption((o) => o.setName("seconds").setRequired(true).setMinValue(0).setMaxValue(21600))
        .addChannelOption((o) => o.setName("channel"))
    )
    .addSubcommand((s) =>
      s
        .setName("nick")
        .addUserOption((o) => o.setName("user").setRequired(true))
        .addStringOption((o) => o.setName("name").setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName("deafen")
        .addUserOption((o) => o.setName("user").setRequired(true))
    )
    .addSubcommand((s) =>
      s.setName("undeafen").addUserOption((o) => o.setName("user").setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName("nuke")
        .setDescription("Clone & purge channel (discord-js-bot)")
        .addChannelOption((o) => o.setName("channel"))
    );
}

function getSlashCommands() {
  return [
    {
      data: mod(),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "moderation");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sub = interaction.options.getSubcommand();
        const cfg = configManager.getModuleConfig(interaction.guildId, "moderation");
        const db = getDb();

        if (sub === "ban") {
          const user = interaction.options.getUser("user");
          const reason = interaction.options.getString("reason") || "No reason";
          const member = await interaction.guild.members.fetch(user.id).catch(() => null);
          if (member && !member.bannable) {
            return interaction.reply({ content: "I cannot ban this user (role hierarchy).", ephemeral: true });
          }
          await interaction.guild.members.ban(user.id, { reason });
          db.prepare("INSERT INTO warnings (guild_id, user_id, moderator_id, reason, created_at) VALUES (?,?,?,?,?)").run(
            interaction.guildId,
            user.id,
            interaction.user.id,
            `BAN: ${reason}`,
            Date.now()
          );
          await sendModLog(interaction.guild, "Ban", `${user.tag} – ${reason}`);
          return interaction.reply({ content: `Banned **${user.tag}**` });
        }
        if (sub === "unban") {
          const id = interaction.options.getString("userid");
          await interaction.guild.members.unban(id).catch(() => null);
          await sendModLog(interaction.guild, "Unban", id);
          return interaction.reply({ content: `Unbanned \`${id}\`` });
        }
        if (sub === "kick") {
          const member = interaction.options.getMember("user");
          const reason = interaction.options.getString("reason") || "";
          await member.kick(reason);
          await sendModLog(interaction.guild, "Kick", `${member.user.tag} – ${reason}`);
          return interaction.reply({ content: `Kicked **${member.user.tag}**` });
        }
        if (sub === "softban") {
          const user = interaction.options.getUser("user");
          const days = interaction.options.getInteger("days") || 1;
          await interaction.guild.members.ban(user.id, { deleteMessageSeconds: days * 86400 });
          await interaction.guild.members.unban(user.id);
          await sendModLog(interaction.guild, "Softban", user.tag);
          return interaction.reply({ content: `Softbanned **${user.tag}**` });
        }
        if (sub === "warn") {
          const user = interaction.options.getUser("user");
          const reason = interaction.options.getString("reason");
          db.prepare("INSERT INTO warnings (guild_id, user_id, moderator_id, reason, created_at) VALUES (?,?,?,?,?)").run(
            interaction.guildId,
            user.id,
            interaction.user.id,
            reason,
            Date.now()
          );
          const count = db.prepare("SELECT COUNT(*) as c FROM warnings WHERE guild_id=? AND user_id=?").get(interaction.guildId, user.id).c;
          await sendModLog(interaction.guild, "Warn", `${user.tag}: ${reason}`, 0xfee75c);
          let extra = count >= (cfg.warn_limit || 3) ? " ⚠️ limit reached" : "";
          return interaction.reply({ content: `Warned **${user.tag}** (${count})${extra}` });
        }
        if (sub === "warnings") {
          const user = interaction.options.getUser("user");
          const rows = db
            .prepare("SELECT reason, created_at FROM warnings WHERE guild_id=? AND user_id=? ORDER BY id DESC LIMIT 15")
            .all(interaction.guildId, user.id);
          const lines = rows.map((r, i) => `${i + 1}. ${r.reason}`);
          return interaction.reply({ content: lines.length ? lines.join("\n") : "None.", ephemeral: true });
        }
        if (sub === "timeout" || sub === "untimeout") {
          const member = interaction.options.getMember("user");
          if (sub === "untimeout") {
            await member.timeout(null);
            await sendModLog(interaction.guild, "Untimeout", member.user.tag, 0x57f287);
            return interaction.reply({ content: `Timeout removed.` });
          }
          const dur = parseDuration(interaction.options.getString("duration") || cfg.mute_default || "10m");
          await member.timeout(dur, interaction.options.getString("reason") || "");
          await sendModLog(interaction.guild, "Timeout", `${member.user.tag} – ${dur}ms`);
          return interaction.reply({ content: `Timed out **${member.user.tag}**` });
        }
        if (sub === "purge") {
          const amount = interaction.options.getInteger("amount");
          await interaction.channel.bulkDelete(amount, true);
          return interaction.reply({ content: `Deleted ${amount}.`, ephemeral: true });
        }
        if (sub === "lock" || sub === "unlock") {
          const ch = interaction.options.getChannel("channel") || interaction.channel;
          await ch.permissionOverwrites.edit(interaction.guild.id, {
            SendMessages: sub === "lock" ? false : null,
          });
          return interaction.reply({ content: `${sub === "lock" ? "Locked" : "Unlocked"} ${ch}` });
        }
        if (sub === "slowmode") {
          const sec = interaction.options.getInteger("seconds");
          const ch = interaction.options.getChannel("channel") || interaction.channel;
          await ch.setRateLimitPerUser(sec);
          return interaction.reply({ content: `Slowmode ${sec}s` });
        }
        if (sub === "nick") {
          const member = interaction.options.getMember("user");
          const name = interaction.options.getString("name");
          await member.setNickname(name);
          return interaction.reply({ content: `Nickname set.` });
        }
        if (sub === "deafen" || sub === "undeafen") {
          const member = interaction.options.getMember("user");
          if (!member.voice.channel) return interaction.reply({ content: "Not in voice.", ephemeral: true });
          await member.voice.setDeaf(sub === "deafen");
          return interaction.reply({ content: sub === "deafen" ? "Deafened." : "Undeafened." });
        }
        if (sub === "nuke") {
          const ch = interaction.options.getChannel("channel") || interaction.channel;
          if (ch.type !== ChannelType.GuildText) return interaction.reply({ content: "Text channel only.", ephemeral: true });
          const pos = ch.position;
          const clone = await ch.clone({ reason: `Nuked by ${interaction.user.tag}` });
          await ch.delete();
          await clone.setPosition(pos);
          return interaction.reply({ content: `Nuked → ${clone}` });
        }
      },
    },
  ];
}

function getPrefixCommands() {
  return {
    ban: async (msg, args) => {
      const g = moduleGuard(msg.guild.id, "moderation");
      if (!g.ok) return msg.reply(g.message);
      const user = msg.mentions.users.first();
      if (!user) return msg.reply("Mention user.");
      await msg.guild.members.ban(user.id, { reason: args.slice(1).join(" ") });
      return msg.reply(`Banned ${user.tag}`);
    },
  };
}

module.exports = { id: "moderation", getSlashCommands, getPrefixCommands };
