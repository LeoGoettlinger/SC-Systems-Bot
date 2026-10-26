const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, StringSelectMenuBuilder, AttachmentBuilder } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");
const ms = require("ms");
const crypto = require("crypto");

const DB_TABLE = "giveaways";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        message_id TEXT NOT NULL UNIQUE,
        prize TEXT NOT NULL,
        description TEXT,
        winners_count INTEGER NOT NULL DEFAULT 1,
        start_time INTEGER NOT NULL,
        end_time INTEGER NOT NULL,
        ended INTEGER NOT NULL DEFAULT 0,
        hosted_by TEXT NOT NULL,
        required_role TEXT,
        required_level INTEGER DEFAULT 0,
        required_messages INTEGER DEFAULT 0,
        required_voice_time INTEGER DEFAULT 0,
        required_invites INTEGER DEFAULT 0,
        blacklisted_roles TEXT DEFAULT '[]',
        bonus_entries TEXT DEFAULT '[]',
        winners TEXT DEFAULT '[]',
        embed_color TEXT DEFAULT '#5865F2',
        button_emoji TEXT DEFAULT '🎉',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_gw_guild ON ${DB_TABLE} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_gw_ended ON ${DB_TABLE} (ended);
    `);
  } catch (e) {
    logger.error("Failed to init giveaways database", { err: e.message });
  }
}

function parseDuration(str) {
  const parsed = ms(str);
  if (!parsed) throw new Error("Invalid duration format. Use: 1h, 30m, 1d, 2w, etc.");
  return parsed;
}

function formatDuration(ms) {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${Math.floor(ms / 1000)}s`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)}m`;
  if (ms < 86400000) return `${Math.floor(ms / 3600000)}h`;
  return `${Math.floor(ms / 86400000)}d`;
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("giveaway")
        .setDescription("Advanced giveaway system")
        .addSubcommand(s =>
          s.setName("create")
            .setDescription("Create a new giveaway")
            .addChannelOption(o => o.setName("channel").setDescription("Channel to host").setRequired(true).addChannelTypes(ChannelType.GuildText))
            .addStringOption(o => o.setName("prize").setDescription("Prize name").setRequired(true))
            .addStringOption(o => o.setName("description").setDescription("Giveaway description"))
            .addStringOption(o => o.setName("duration").setDescription("Duration (e.g. 1h, 30m, 1d, 2w)").setRequired(true))
            .addIntegerOption(o => o.setName("winners").setDescription("Number of winners").setMinValue(1).setMaxValue(50).setRequired(false))
            .addRoleOption(o => o.setName("required_role").setDescription("Required role to enter"))
            .addIntegerOption(o => o.setName("required_level").setDescription("Required level (leveling module)").setMinValue(0))
            .addIntegerOption(o => o.setName("required_messages").setDescription("Required message count").setMinValue(0))
            .addIntegerOption(o => o.setName("required_voice_time").setDescription("Required voice time (minutes)").setMinValue(0))
            .addIntegerOption(o => o.setName("required_invites").setDescription("Required invite count").setMinValue(0))
            .addStringOption(o => o.setName("blacklisted_roles").setDescription("Blacklisted role IDs (comma separated)"))
            .addStringOption(o => o.setName("bonus_entries").setDescription("Bonus entries: role:multiplier,role:multiplier"))
            .addStringOption(o => o.setName("color").setDescription("Embed color (hex)").setRequired(false))
            .addStringOption(o => o.setName("emoji").setDescription("Button emoji").setRequired(false)))
        .addSubcommand(s =>
          s.setName("end")
            .setDescription("End a giveaway early")
            .addStringOption(o => o.setName("message_id").setDescription("Giveaway message ID").setRequired(true)))
        .addSubcommand(s =>
          s.setName("reroll")
            .setDescription("Reroll winners")
            .addStringOption(o => o.setName("message_id").setDescription("Giveaway message ID").setRequired(true))
            .addIntegerOption(o => o.setName("count").setDescription("Number of winners to reroll").setMinValue(1).setMaxValue(50)))
        .addSubcommand(s =>
          s.setName("delete")
            .setDescription("Delete a giveaway")
            .addStringOption(o => o.setName("message_id").setDescription("Giveaway message ID").setRequired(true)))
        .addSubcommand(s =>
          s.setName("list")
            .setDescription("List active giveaways")
            .addBooleanOption(o => o.setName("ended").setDescription("Show ended giveaways")))
        .addSubcommand(s =>
          s.setName("info")
            .setDescription("Show giveaway info")
            .addStringOption(o => o.setName("message_id").setDescription("Giveaway message ID").setRequired(true))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "giveaways");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: "❌ Need Manage Server permission", ephemeral: true });
        }

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "create") {
            const channel = interaction.options.getChannel("channel");
            const prize = interaction.options.getString("prize");
            const description = interaction.options.getString("description") || "";
            const durationStr = interaction.options.getString("duration");
            const winners = interaction.options.getInteger("winners") || 1;
            const requiredRole = interaction.options.getRole("required_role")?.id;
            const requiredLevel = interaction.options.getInteger("required_level") || 0;
            const requiredMessages = interaction.options.getInteger("required_messages") || 0;
            const requiredVoiceTime = interaction.options.getInteger("required_voice_time") || 0;
            const requiredInvites = interaction.options.getInteger("required_invites") || 0;
            const blacklistedRolesStr = interaction.options.getString("blacklisted_roles") || "";
            const bonusEntriesStr = interaction.options.getString("bonus_entries") || "";
            const color = interaction.options.getString("color") || "#5865F2";
            const buttonEmoji = interaction.options.getString("emoji") || "🎉";

            const duration = parseDuration(durationStr);
            const startTime = Date.now();
            const endTime = startTime + duration;

            const blacklistedRoles = blacklistedRolesStr.split(",").map(r => r.trim()).filter(Boolean);
            const bonusEntries = {};
            if (bonusEntriesStr) {
              for (const entry of bonusEntriesStr.split(",")) {
                const [roleId, mult] = entry.split(":").map(s => s.trim());
                if (roleId && mult) bonusEntries[roleId] = parseFloat(mult) || 1;
              }
            }

            const msg = await channel.send({ content: "🎉 **Giveaway Starting...**" });
            const messageId = msg.id;

            getDb().prepare(`
              INSERT INTO ${DB_TABLE} (guild_id, channel_id, message_id, prize, description, winners_count, start_time, end_time, hosted_by, required_role, required_level, required_messages, required_voice_time, required_invites, blacklisted_roles, bonus_entries, embed_color, button_emoji, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(guildId, channel.id, messageId, prize, description, winners, startTime, endTime, interaction.user.id, requiredRole, requiredLevel, requiredMessages, requiredVoiceTime, requiredInvites, JSON.stringify(blacklistedRoles), JSON.stringify(bonusEntries), color, buttonEmoji, startTime);

            await updateGiveawayMessage(interaction.client, guildId, messageId);
            startGiveawayTimer(interaction.client, guildId, messageId, endTime);

            return interaction.reply({ content: `✅ Giveaway created in ${channel}! Ends ${formatDuration(duration)} from now.`, ephemeral: true });
          }

          if (sub === "end") {
            const msgId = interaction.options.getString("message_id");
            const gw = getGiveaway(guildId, msgId);
            if (!gw) return interaction.reply({ content: "❌ Giveaway not found", ephemeral: true });
            if (gw.ended) return interaction.reply({ content: "❌ Already ended", ephemeral: true });

            await endGiveaway(interaction.client, guildId, msgId);
            return interaction.reply({ content: "✅ Giveaway ended", ephemeral: true });
          }

          if (sub === "reroll") {
            const msgId = interaction.options.getString("message_id");
            const count = interaction.options.getInteger("count") || 1;
            const gw = getGiveaway(guildId, msgId);
            if (!gw) return interaction.reply({ content: "❌ Giveaway not found", ephemeral: true });
            if (!gw.ended) return interaction.reply({ content: "❌ Giveaway not ended yet", ephemeral: true });

            await rerollGiveaway(interaction.client, guildId, msgId, count);
            return interaction.reply({ content: `✅ Rerolled ${count} winner(s)`, ephemeral: true });
          }

          if (sub === "delete") {
            const msgId = interaction.options.getString("message_id");
            const gw = getGiveaway(guildId, msgId);
            if (!gw) return interaction.reply({ content: "❌ Giveaway not found", ephemeral: true });

            getDb().prepare(`DELETE FROM ${DB_TABLE} WHERE message_id = ? AND guild_id = ?`).run(msgId, guildId);
            try {
              const channel = interaction.client.channels.cache.get(gw.channel_id);
              const msg = await channel?.messages.fetch(msgId).catch(() => null);
              await msg?.delete().catch(() => {});
            } catch {}
            return interaction.reply({ content: "✅ Giveaway deleted", ephemeral: true });
          }

          if (sub === "list") {
            const showEnded = interaction.options.getBoolean("ended") || false;
            const gws = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND ended = ? ORDER BY end_time ASC`).all(guildId, showEnded ? 1 : 0);
            if (!gws.length) return interaction.reply({ content: showEnded ? "No ended giveaways" : "No active giveaways", ephemeral: true });

            const lines = gws.map(gw => {
              const ch = interaction.guild.channels.cache.get(gw.channel_id);
              const status = gw.ended ? "🔴 Ended" : (Date.now() > gw.end_time ? "⏳ Ending..." : "🟢 Active");
              return `\`${gw.message_id}\` ${status} | ${gw.prize} | ${ch ? `<#${gw.channel_id}>` : "Unknown"} | Ends: <t:${Math.floor(gw.end_time / 1000)}:R>`;
            });
            return interaction.reply({ content: lines.join("\n"), ephemeral: true });
          }

          if (sub === "info") {
            const msgId = interaction.options.getString("message_id");
            const gw = getGiveaway(guildId, msgId);
            if (!gw) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            const entries = await countEntries(guildId, msgId);
            const winners = gw.winners ? JSON.parse(gw.winners) : [];
            const embed = new EmbedBuilder()
              .setTitle(gw.prize)
              .setColor(gw.embed_color)
              .addFields(
                { name: "Status", value: gw.ended ? "Ended" : (Date.now() > gw.end_time ? "Ending..." : "Active"), inline: true },
                { name: "Winners", value: gw.winners_count.toString(), inline: true },
                { name: "Entries", value: entries.toString(), inline: true },
                { name: "Hosted by", value: `<@${gw.hosted_by}>`, inline: true },
                { name: "Ends", value: `<t:${Math.floor(gw.end_time / 1000)}:R>`, inline: true },
              );
            if (gw.description) embed.setDescription(gw.description);
            if (gw.required_role) embed.addFields({ name: "Required Role", value: `<@&${gw.required_role}>`, inline: true });
            if (gw.required_level > 0) embed.addFields({ name: "Required Level", value: gw.required_level.toString(), inline: true });
            if (gw.required_messages > 0) embed.addFields({ name: "Required Messages", value: gw.required_messages.toString(), inline: true });
            if (gw.required_voice_time > 0) embed.addFields({ name: "Required Voice Time", value: `${gw.required_voice_time}min`, inline: true });
            if (gw.required_invites > 0) embed.addFields({ name: "Required Invites", value: gw.required_invites.toString(), inline: true });
            if (winners.length) embed.addFields({ name: "Winners", value: winners.map(w => `<@${w}>`).join(", "), inline: false });

            return interaction.reply({ embeds: [embed], ephemeral: true });
          }
        } catch (e) {
          logger.error("Giveaway command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

function getGiveaway(guildId, messageId) {
  return getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND message_id = ?`).get(guildId, messageId);
}

async function countEntries(guildId, messageId) {
  try {
    const entries = getDb().prepare(`SELECT * FROM giveaway_entries WHERE guild_id = ? AND giveaway_id = ?`).all(guildId, messageId);
    let total = 0;
    for (const entry of entries) {
      const bonus = entry.bonus_multiplier || 1;
      total += bonus;
    }
    return total;
  } catch {
    return 0;
  }
}

async function updateGiveawayMessage(client, guildId, messageId) {
  const gw = getGiveaway(guildId, messageId);
  if (!gw) return;

  const channel = client.channels.cache.get(gw.channel_id);
  if (!channel) return;

  const msg = await channel.messages.fetch(messageId).catch(() => null);
  if (!msg) return;

  const now = Date.now();
  const timeLeft = gw.end_time - now;
  const ended = gw.ended || timeLeft <= 0;
  const entries = await countEntries(guildId, messageId);

  const embed = new EmbedBuilder()
    .setTitle(gw.prize)
    .setColor(gw.embed_color)
    .setFooter({ text: `Hosted by ${client.users.cache.get(gw.hosted_by)?.tag || "Unknown"} | ${entries} entries` })
    .setTimestamp(gw.end_time);

  if (gw.description) embed.setDescription(gw.description);

  if (ended) {
    embed.setTitle(`🎉 ${gw.prize} (ENDED)`);
    const winners = gw.winners ? JSON.parse(gw.winners) : [];
    if (winners.length) {
      embed.addFields({ name: "Winners", value: winners.map(w => `<@${w}>`).join(", ") });
    } else {
      embed.addFields({ name: "Winners", value: "No valid entries" });
    }
  } else {
    embed.addFields(
      { name: "Time Remaining", value: formatDuration(timeLeft), inline: true },
      { name: "Winners", value: gw.winners_count.toString(), inline: true },
      { name: "Entries", value: entries.toString(), inline: true }
    );
    if (gw.required_role) embed.addFields({ name: "Required Role", value: `<@&${gw.required_role}>`, inline: true });
    if (gw.required_level > 0) embed.addFields({ name: "Required Level", value: gw.required_level.toString(), inline: true });
    if (gw.required_messages > 0) embed.addFields({ name: "Required Messages", value: gw.required_messages.toString(), inline: true });
    if (gw.required_voice_time > 0) embed.addFields({ name: "Required Voice Time", value: `${gw.required_voice_time}min`, inline: true });
    if (gw.required_invites > 0) embed.addFields({ name: "Required Invites", value: gw.required_invites.toString(), inline: true });
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`gw_enter_${messageId}`)
      .setLabel(ended ? "Ended" : "Enter Giveaway")
      .setStyle(ButtonStyle.Success)
      .setEmoji(gw.button_emoji)
      .setDisabled(ended)
  );

  try {
    await msg.edit({ embeds: [embed], components: ended ? [] : [row] });
  } catch {}
}

function startGiveawayTimer(client, guildId, messageId, endTime) {
  const delay = endTime - Date.now();
  if (delay <= 0) {
    setImmediate(() => endGiveaway(client, guildId, messageId));
    return;
  }
  setTimeout(() => endGiveaway(client, guildId, messageId), delay);
}

async function endGiveaway(client, guildId, messageId) {
  const gw = getGiveaway(guildId, messageId);
  if (!gw || gw.ended) return;

  const entries = await getEligibleEntries(guildId, messageId, gw);
  const winnersCount = Math.min(gw.winners_count, entries.length);

  let winners = [];
  if (entries.length > 0) {
    const shuffled = [...entries].sort(() => Math.random() - 0.5);
    winners = shuffled.slice(0, winnersCount).map(e => e.user_id);
  }

  getDb().prepare(`UPDATE ${DB_TABLE} SET ended = 1, winners = ? WHERE message_id = ? AND guild_id = ?`).run(JSON.stringify(winners), messageId, guildId);

  await updateGiveawayMessage(client, guildId, messageId);

  const channel = client.channels.cache.get(gw.channel_id);
  if (channel && winners.length > 0) {
    const winnerMentions = winners.map(w => `<@${w}>`).join(", ");
    const embed = new EmbedBuilder()
      .setTitle("🎉 Giveaway Ended!")
      .setDescription(`${gw.prize}\n\n**Winners:** ${winnerMentions}`)
      .setColor(gw.embed_color)
      .setTimestamp();
    await channel.send({ content: winnerMentions, embeds: [embed] }).catch(() => {});
  }
}

async function getEligibleEntries(guildId, messageId, gw) {
  const db = getDb();
  const rawEntries = db.prepare(`SELECT * FROM giveaway_entries WHERE guild_id = ? AND giveaway_id = ?`).all(guildId, messageId);
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return [];

  const eligible = [];

  for (const entry of rawEntries) {
    const member = await guild.members.fetch(entry.user_id).catch(() => null);
    if (!member) continue;

    if (gw.blacklisted_roles) {
      const blacklisted = JSON.parse(gw.blacklisted_roles);
      if (member.roles.cache.some(r => blacklisted.includes(r.id))) continue;
    }

    if (gw.required_role && !member.roles.cache.has(gw.required_role)) continue;

    if (gw.required_level > 0) {
      const levelRow = db.prepare("SELECT level FROM leveling WHERE guild_id = ? AND user_id = ?").get(guildId, entry.user_id);
      if (!levelRow || levelRow.level < gw.required_level) continue;
    }

    if (gw.required_messages > 0) {
      const msgRow = db.prepare("SELECT count FROM message_stats WHERE guild_id = ? AND user_id = ?").get(guildId, entry.user_id);
      if (!msgRow || msgRow.count < gw.required_messages) continue;
    }

    if (gw.required_voice_time > 0) {
      const voiceRow = db.prepare("SELECT voice_time FROM voice_stats WHERE guild_id = ? AND user_id = ?").get(guildId, entry.user_id);
      if (!voiceRow || voiceRow.voice_time < gw.required_voice_time * 60000) continue;
    }

    if (gw.required_invites > 0) {
      const inviteRow = db.prepare("SELECT uses FROM invites WHERE guild_id = ? AND user_id = ?").get(guildId, entry.user_id);
      if (!inviteRow || inviteRow.uses < gw.required_invites) continue;
    }

    eligible.push(entry);
  }

  return eligible;
}

async function rerollGiveaway(client, guildId, messageId, count) {
  const gw = getGiveaway(guildId, messageId);
  if (!gw || !gw.ended) return;

  const entries = await getEligibleEntries(guildId, messageId, gw);
  const previousWinners = gw.winners ? JSON.parse(gw.winners) : [];
  const available = entries.filter(e => !previousWinners.includes(e.user_id));

  if (available.length === 0) return;

  const shuffled = [...available].sort(() => Math.random() - 0.5);
  const newWinners = shuffled.slice(0, count).map(e => e.user_id);
  const allWinners = [...previousWinners, ...newWinners];

  getDb().prepare(`UPDATE ${DB_TABLE} SET winners = ? WHERE message_id = ? AND guild_id = ?`).run(JSON.stringify(allWinners), messageId, guildId);

  await updateGiveawayMessage(client, guildId, messageId);

  const channel = client.channels.cache.get(gw.channel_id);
  if (channel && newWinners.length > 0) {
    const winnerMentions = newWinners.map(w => `<@${w}>`).join(", ");
    const embed = new EmbedBuilder()
      .setTitle("🔄 Giveaway Rerolled!")
      .setDescription(`${gw.prize}\n\n**New Winners:** ${winnerMentions}`)
      .setColor(gw.embed_color);
    await channel.send({ content: winnerMentions, embeds: [embed] }).catch(() => {});
  }
}

function registerEvents(client) {
  initDatabase();

  const activeGiveaways = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE ended = 0`).all();
  for (const gw of activeGiveaways) {
    startGiveawayTimer(client, gw.guild_id, gw.message_id, gw.end_time);
  }

  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isButton()) return;
    if (!interaction.customId.startsWith("gw_enter_")) return;

    const messageId = interaction.customId.replace("gw_enter_", "");
    const gw = getGiveaway(interaction.guildId, messageId);
    if (!gw || gw.ended) return interaction.reply({ content: "❌ Giveaway ended", ephemeral: true });

    const guild = interaction.guild;
    const member = interaction.member;
    const userId = interaction.user.id;

    if (gw.blacklisted_roles) {
      const blacklisted = JSON.parse(gw.blacklisted_roles);
      if (member.roles.cache.some(r => blacklisted.includes(r.id))) {
        return interaction.reply({ content: "❌ You are blacklisted from this giveaway", ephemeral: true });
      }
    }

    if (gw.required_role && !member.roles.cache.has(gw.required_role)) {
      return interaction.reply({ content: "❌ You don't have the required role", ephemeral: true });
    }

    if (gw.required_level > 0) {
      const levelRow = getDb().prepare("SELECT level FROM leveling WHERE guild_id = ? AND user_id = ?").get(guildId, userId);
      if (!levelRow || levelRow.level < gw.required_level) {
        return interaction.reply({ content: `❌ Need level ${gw.required_level}`, ephemeral: true });
      }
    }

    if (gw.required_messages > 0) {
      const msgRow = getDb().prepare("SELECT count FROM message_stats WHERE guild_id = ? AND user_id = ?").get(guildId, userId);
      if (!msgRow || msgRow.count < gw.required_messages) {
        return interaction.reply({ content: `❌ Need ${gw.required_messages} messages`, ephemeral: true });
      }
    }

    if (gw.required_voice_time > 0) {
      const voiceRow = getDb().prepare("SELECT voice_time FROM voice_stats WHERE guild_id = ? AND user_id = ?").get(guildId, userId);
      if (!voiceRow || voiceRow.voice_time < gw.required_voice_time * 60000) {
        return interaction.reply({ content: `❌ Need ${gw.required_voice_time}min voice time`, ephemeral: true });
      }
    }

    if (gw.required_invites > 0) {
      const inviteRow = getDb().prepare("SELECT uses FROM invites WHERE guild_id = ? AND user_id = ?").get(guildId, userId);
      if (!inviteRow || inviteRow.uses < gw.required_invites) {
        return interaction.reply({ content: `❌ Need ${gw.required_invites} invites`, ephemeral: true });
      }
    }

    const existing = getDb().prepare(`SELECT * FROM giveaway_entries WHERE guild_id = ? AND giveaway_id = ? AND user_id = ?`).get(guildId, messageId, userId);
    if (existing) {
      return interaction.reply({ content: "✅ Already entered!", ephemeral: true });
    }

    let bonusMultiplier = 1;
    if (gw.bonus_entries) {
      const bonuses = JSON.parse(gw.bonus_entries);
      for (const [roleId, mult] of Object.entries(bonuses)) {
        if (member.roles.cache.has(roleId)) {
          bonusMultiplier = Math.max(bonusMultiplier, mult);
        }
      }
    }

    getDb().prepare(`INSERT INTO giveaway_entries (guild_id, giveaway_id, user_id, bonus_multiplier, created_at) VALUES (?, ?, ?, ?, ?)`).run(guildId, messageId, userId, bonusMultiplier, Date.now());

    const entries = await countEntries(guildId, messageId);
    const embed = interaction.message.embeds[0];
    if (embed) {
      const newEmbed = EmbedBuilder.from(embed);
      const fields = newEmbed.data.fields || [];
      const entriesField = fields.find(f => f.name === "Entries");
      if (entriesField) entriesField.value = entries.toString();
      await interaction.update({ embeds: [newEmbed] }).catch(() => {});
    } else {
      await updateGiveawayMessage(client, guildId, messageId);
    }

    return interaction.reply({ content: `✅ Entered! (${bonusMultiplier}x entries)`, ephemeral: true });
  });
}

module.exports = { id: "giveaways", getSlashCommands, registerEvents, initDatabase };