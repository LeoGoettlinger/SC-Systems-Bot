const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelType, AttachmentBuilder } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");
const { createCanvas, registerFont } = require("@napi-rs/canvas");
const path = require("path");
const fs = require("fs");

const DB_TABLE = "analytics_snapshots";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        date TEXT NOT NULL,
        member_count INTEGER NOT NULL DEFAULT 0,
        joins INTEGER NOT NULL DEFAULT 0,
        leaves INTEGER NOT NULL DEFAULT 0,
        bans INTEGER NOT NULL DEFAULT 0,
        messages INTEGER NOT NULL DEFAULT 0,
        voice_minutes INTEGER NOT NULL DEFAULT 0,
        active_users INTEGER NOT NULL DEFAULT 0,
        new_invites INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        UNIQUE(guild_id, date)
      );
      CREATE INDEX IF NOT EXISTS idx_an_guild ON ${DB_TABLE} (guild_id);
    `);
  } catch (e) {
    logger.error("Failed to init analytics database", { err: e.message });
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("analytics")
        .setDescription("Server analytics & statistics")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(s =>
          s.setName("overview")
            .setDescription("Show server overview")
            .addStringOption(o => o.setName("timeframe").setDescription("Timeframe").addChoices(
              { name: "Today", value: "today" },
              { name: "7 Days", value: "week" },
              { name: "30 Days", value: "month" },
              { name: "90 Days", value: "quarter" },
              { name: "All Time", value: "all" }
            )))
        .addSubcommand(s =>
          s.setName("growth")
            .setDescription("Show growth chart")
            .addStringOption(o => o.setName("type").setDescription("Chart type").setRequired(true).addChoices(
              { name: "Members", value: "members" },
              { name: "Messages", value: "messages" },
              { name: "Voice Activity", value: "voice" },
              { name: "Joins/Leaves", value: "joins_leaves" }
            ))
            .addStringOption(o => o.setName("timeframe").setDescription("Timeframe").addChoices(
              { name: "7 Days", value: "week" },
              { name: "30 Days", value: "month" },
              { name: "90 Days", value: "quarter" }
            )))
        .addSubcommand(s =>
          s.setName("activity")
            .setDescription("Show activity breakdown")
            .addStringOption(o => o.setName("timeframe").setDescription("Timeframe").addChoices(
              { name: "Today", value: "today" },
              { name: "7 Days", value: "week" },
              { name: "30 Days", value: "month" }
            )))
        .addSubcommand(s =>
          s.setName("top")
            .setDescription("Show top users/channels")
            .addStringOption(o => o.setName("type").setDescription("Type").setRequired(true).addChoices(
              { name: "Messengers", value: "messages" },
              { name: "Voice Users", value: "voice" },
              { name: "Inviters", value: "invites" },
              { name: "Channels", value: "channels" }
            ))
            .addIntegerOption(o => o.setName("limit").setDescription("Limit").setMinValue(1).setMaxValue(50).setRequired(false))
            .addStringOption(o => o.setName("timeframe").setDescription("Timeframe").addChoices(
              { name: "7 Days", value: "week" },
              { name: "30 Days", value: "month" },
              { name: "All Time", value: "all" }
            )))
        .addSubcommand(s =>
          s.setName("export")
            .setDescription("Export analytics data")
            .addStringOption(o => o.setName("format").setDescription("Format").setRequired(true).addChoices(
              { name: "JSON", value: "json" },
              { name: "CSV", value: "csv" }
            ))
            .addStringOption(o => o.setName("timeframe").setDescription("Timeframe").addChoices(
              { name: "7 Days", value: "week" },
              { name: "30 Days", value: "month" },
              { name: "90 Days", value: "quarter" },
              { name: "All Time", value: "all" }
            ))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "analytics");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "overview") {
            const timeframe = interaction.options.getString("timeframe") || "week";
            const days = timeframe === "today" ? 1 : timeframe === "week" ? 7 : timeframe === "month" ? 30 : timeframe === "quarter" ? 90 : 365;
            const data = await getOverviewData(guildId, days);
            const embed = createOverviewEmbed(interaction.guild, data, timeframe);
            return interaction.reply({ embeds: [embed], ephemeral: true });
          }

          if (sub === "growth") {
            const type = interaction.options.getString("type");
            const timeframe = interaction.options.getString("timeframe") || "month";
            const days = timeframe === "week" ? 7 : timeframe === "month" ? 30 : 90;
            await interaction.deferReply({ ephemeral: true });
            const buffer = await generateGrowthChart(guildId, type, days);
            const file = new AttachmentBuilder(buffer, { name: `growth_${type}.png` });
            return interaction.editReply({ files: [file] });
          }

          if (sub === "activity") {
            const timeframe = interaction.options.getString("timeframe") || "week";
            const days = timeframe === "today" ? 1 : timeframe === "week" ? 7 : 30;
            const data = await getActivityData(guildId, days);
            const embed = createActivityEmbed(interaction.guild, data, timeframe);
            return interaction.reply({ embeds: [embed], ephemeral: true });
          }

          if (sub === "top") {
            const type = interaction.options.getString("type");
            const limit = interaction.options.getInteger("limit") || 10;
            const timeframe = interaction.options.getString("timeframe") || "week";
            const days = timeframe === "week" ? 7 : timeframe === "month" ? 30 : 9999;
            const data = await getTopData(guildId, type, limit, days);
            const embed = createTopEmbed(interaction.guild, data, type, timeframe);
            return interaction.reply({ embeds: [embed], ephemeral: true });
          }

          if (sub === "export") {
            const format = interaction.options.getString("format");
            const timeframe = interaction.options.getString("timeframe") || "month";
            const days = timeframe === "week" ? 7 : timeframe === "month" ? 30 : timeframe === "quarter" ? 90 : 9999;
            const data = await getExportData(guildId, days);
            const content = format === "json" ? JSON.stringify(data, null, 2) : convertToCSV(data);
            const file = new AttachmentBuilder(Buffer.from(content), { name: `analytics_${timeframe}.${format}` });
            return interaction.reply({ content: "✅ Export ready", files: [file], ephemeral: true });
          }
        } catch (e) {
          logger.error("Analytics command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

async function getOverviewData(guildId, days) {
  const db = getDb();
  const since = Date.now() - days * 86400000;

  const snapshots = db.prepare(`
    SELECT * FROM ${DB_TABLE}
    WHERE guild_id = ? AND date >= date('now', ?)
    ORDER BY date ASC
  `).all(guildId, `-${days} days`);

  const totals = snapshots.reduce((acc, s) => {
    acc.joins += s.joins;
    acc.leaves += s.leaves;
    acc.messages += s.messages;
    acc.voice_minutes += s.voice_minutes;
    acc.active_users = Math.max(acc.active_users, s.active_users);
    return acc;
  }, { joins: 0, leaves: 0, messages: 0, voice_minutes: 0, active_users: 0 });

  const latest = snapshots[snapshots.length - 1] || {};
  const previous = snapshots[0] || {};

  const memberDiff = (latest.member_count || 0) - (previous.member_count || 0);
  const growthRate = previous.member_count ? ((memberDiff / previous.member_count) * 100).toFixed(2) : 0;

  return {
    current_members: latest.member_count || 0,
    member_diff: memberDiff,
    growth_rate: growthRate,
    joins: totals.joins,
    leaves: totals.leaves,
    net_growth: totals.joins - totals.leaves,
    messages: totals.messages,
    voice_hours: Math.floor(totals.voice_minutes / 60),
    active_users: totals.active_users,
    avg_daily_messages: Math.floor(totals.messages / days),
    avg_daily_voice: Math.floor(totals.voice_minutes / days),
    snapshots_count: snapshots.length,
  };
}

function createOverviewEmbed(guild, data, timeframe) {
  const embed = new EmbedBuilder()
    .setTitle(`📊 ${guild.name} Analytics - ${timeframe.charAt(0).toUpperCase() + timeframe.slice(1)}`)
    .setColor("#5865F2")
    .setThumbnail(guild.iconURL())
    .addFields(
      { name: "👥 Members", value: data.current_members.toLocaleString(), inline: true },
      { name: "📈 Growth", value: `${data.member_diff >= 0 ? "+" : ""}${data.member_diff} (${data.growth_rate}%)`, inline: true },
      { name: "🔄 Net", value: data.net_growth.toLocaleString(), inline: true },
      { name: "📥 Joins", value: data.joins.toLocaleString(), inline: true },
      { name: "📤 Leaves", value: data.leaves.toLocaleString(), inline: true },
      { name: "💬 Messages", value: data.messages.toLocaleString(), inline: true },
      { name: "🎙 Voice Hours", value: data.voice_hours.toLocaleString(), inline: true },
      { name: "👤 Active Users", value: data.active_users.toLocaleString(), inline: true },
      { name: "📊 Avg Daily Messages", value: data.avg_daily_messages.toLocaleString(), inline: true },
      { name: "🎧 Avg Daily Voice Min", value: data.avg_daily_voice.toLocaleString(), inline: true },
    )
    .setFooter({ text: `Based on ${data.snapshots_count} daily snapshots` })
    .setTimestamp();
  return embed;
}

async function getActivityData(guildId, days) {
  const db = getDb();
  const since = Date.now() - days * 86400000;

  const byHour = db.prepare(`
    SELECT
      CAST(strftime('%H', datetime(created_at / 1000, 'unixepoch')) AS INTEGER) as hour,
      COUNT(*) as count
    FROM message_stats
    WHERE guild_id = ? AND created_at > ?
    GROUP BY hour
    ORDER BY hour
  `).all(guildId, since);

  const byDay = db.prepare(`
    SELECT
      date(datetime(created_at / 1000, 'unixepoch')) as day,
      COUNT(*) as count
    FROM message_stats
    WHERE guild_id = ? AND created_at > ?
    GROUP BY day
    ORDER BY day
  `).all(guildId, since);

  const channelActivity = db.prepare(`
    SELECT channel_id, COUNT(*) as count
    FROM message_stats
    WHERE guild_id = ? AND created_at > ?
    GROUP BY channel_id
    ORDER BY count DESC
    LIMIT 10
  `).all(guildId, since);

  return { byHour, byDay, channelActivity };
}

function createActivityEmbed(guild, data, timeframe) {
  const embed = new EmbedBuilder()
    .setTitle(`📈 Activity Breakdown - ${timeframe}`)
    .setColor("#5865F2")
    .setThumbnail(guild.iconURL());

  if (data.byDay.length) {
    const chart = createTextChart(data.byDay.map(d => ({ label: d.day.slice(5), value: d.count })));
    embed.addFields({ name: "Daily Messages", value: `\`\`\`${chart}\`\`\``, inline: false });
  }

  if (data.byHour.length) {
    const peakHour = data.byHour.reduce((max, h) => h.count > max.count ? h : max, data.byHour[0]);
    embed.addFields({ name: "Peak Hour", value: `${peakHour.hour}:00 (${peakHour.count} msgs)`, inline: true });
  }

  if (data.channelActivity.length) {
    const lines = data.channelActivity.slice(0, 5).map((c, i) => `${i + 1}. <#${c.channel_id}> - ${c.count.toLocaleString()}`);
    embed.addFields({ name: "Top Channels", value: lines.join("\n"), inline: false });
  }

  return embed;
}

async function getTopData(guildId, type, limit, days) {
  const db = getDb();
  const since = days < 9999 ? Date.now() - days * 86400000 : 0;

  let query, params;
  switch (type) {
    case "messages":
      query = `SELECT user_id, SUM(count) as total FROM message_stats WHERE guild_id = ? ${since ? "AND last_message > ?" : ""} GROUP BY user_id ORDER BY total DESC LIMIT ?`;
      params = [guildId, ...(since ? [since] : []), limit];
      break;
    case "voice":
      query = `SELECT user_id, voice_time FROM voice_stats WHERE guild_id = ? ORDER BY voice_time DESC LIMIT ?`;
      params = [guildId, limit];
      break;
    case "invites":
      query = `SELECT user_id, uses FROM invites WHERE guild_id = ? ORDER BY uses DESC LIMIT ?`;
      params = [guildId, limit];
      break;
    case "channels":
      query = `SELECT channel_id, COUNT(*) as total FROM message_stats WHERE guild_id = ? ${since ? "AND last_message > ?" : ""} GROUP BY channel_id ORDER BY total DESC LIMIT ?`;
      params = [guildId, ...(since ? [since] : []), limit];
      break;
  }
  return db.prepare(query).all(...params);
}

function createTopEmbed(guild, data, type, timeframe) {
  const titles = {
    messages: "💬 Top Messengers",
    voice: "🎙 Top Voice Users",
    invites: "📨 Top Inviters",
    channels: "📋 Top Channels",
  };

  const embed = new EmbedBuilder()
    .setTitle(`${titles[type]} - ${timeframe}`)
    .setColor("#5865F2")
    .setThumbnail(guild.iconURL());

  const lines = data.slice(0, 20).map((d, i) => {
    const id = d.user_id || d.channel_id;
    const val = d.total || d.voice_time || d.uses || d.count;
    const label = type === "voice" ? formatTime(val) : val.toLocaleString();
    return `${i + 1}. ${type === "channels" ? `<#${id}>` : `<@${id}>`} - ${label}`;
  });

  embed.setDescription(lines.join("\n") || "No data");
  return embed;
}

async function getExportData(guildId, days) {
  const db = getDb();
  const snapshots = db.prepare(`
    SELECT * FROM ${DB_TABLE}
    WHERE guild_id = ? AND date >= date('now', ?)
    ORDER BY date ASC
  `).all(guildId, `-${days} days`);
  return snapshots;
}

function convertToCSV(data) {
  if (!data.length) return "";
  const headers = Object.keys(data[0]).join(",");
  const rows = data.map(d => Object.values(d).map(v => `"${v}"`).join(","));
  return [headers, ...rows].join("\n");
}

async function generateGrowthChart(guildId, type, days) {
  const db = getDb();
  const snapshots = db.prepare(`
    SELECT date, member_count, joins, leaves, messages, voice_minutes
    FROM ${DB_TABLE}
    WHERE guild_id = ? AND date >= date('now', ?)
    ORDER BY date ASC
  `).all(guildId, `-${days} days`);

  const canvas = createCanvas(1000, 500);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#2C2F33";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const padding = 60;
  const chartWidth = canvas.width - padding * 2;
  const chartHeight = canvas.height - padding * 2;

  ctx.strokeStyle = "#4F545C";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 5; i++) {
    const y = padding + (chartHeight / 5) * i;
    ctx.beginPath();
    ctx.moveTo(padding, y);
    ctx.lineTo(canvas.width - padding, y);
    ctx.stroke();
  }

  const dataMap = {
    members: snapshots.map(s => s.member_count),
    messages: snapshots.map(s => s.messages),
    voice: snapshots.map(s => s.voice_minutes / 60),
    joins_leaves: snapshots.map(s => ({ joins: s.joins, leaves: s.leaves })),
  };

  const values = dataMap[type];
  if (!values.length) return canvas.toBuffer("image/png");

  let maxVal, minVal;
  if (type === "joins_leaves") {
    maxVal = Math.max(...values.map(v => Math.max(v.joins, v.leaves)));
    minVal = 0;
  } else {
    maxVal = Math.max(...values);
    minVal = Math.min(...values);
  }
  const range = maxVal - minVal || 1;

  ctx.strokeStyle = type === "joins_leaves" ? "#57F287" : "#5865F2";
  ctx.lineWidth = 3;
  ctx.beginPath();

  values.forEach((v, i) => {
    const x = padding + (chartWidth / (values.length - 1 || 1)) * i;
    let y;
    if (type === "joins_leaves") {
      y = padding + chartHeight - ((v.joins - minVal) / range) * chartHeight;
    } else {
      y = padding + chartHeight - ((v - minVal) / range) * chartHeight;
    }
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  if (type === "joins_leaves") {
    ctx.strokeStyle = "#ED4245";
    ctx.beginPath();
    values.forEach((v, i) => {
      const x = padding + (chartWidth / (values.length - 1 || 1)) * i;
      const y = padding + chartHeight - ((v.leaves - minVal) / range) * chartHeight;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "14px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`${type.charAt(0).toUpperCase() + type.slice(1)} Growth (${days}d)`, canvas.width / 2, 30);

  ctx.fillStyle = "#B9BBBE";
  ctx.font = "12px sans-serif";
  ctx.textAlign = "right";
  for (let i = 0; i <= 5; i++) {
    const val = minVal + (range / 5) * (5 - i);
    const y = padding + (chartHeight / 5) * i + 4;
    ctx.fillText(Math.round(val).toLocaleString(), padding - 10, y);
  }

  ctx.textAlign = "center";
  ctx.fillStyle = "#72767D";
  snapshots.forEach((s, i) => {
    if (i % Math.max(1, Math.ceil(snapshots.length / 10)) === 0) {
      const x = padding + (chartWidth / (values.length - 1 || 1)) * i;
      ctx.fillText(s.date.slice(5), x, canvas.height - padding + 20);
    }
  });

  if (type === "joins_leaves") {
    ctx.fillStyle = "#57F287";
    ctx.fillText("Joins", canvas.width - padding - 80, padding + 20);
    ctx.fillStyle = "#ED4245";
    ctx.fillText("Leaves", canvas.width - padding - 80, padding + 40);
  }

  return canvas.toBuffer("image/png");
}

function createTextChart(data) {
  const max = Math.max(...data.map(d => d.value));
  const height = 10;
  return data.map(d => {
    const bar = "█".repeat(Math.max(1, Math.round((d.value / max) * height)));
    return `${d.label} ${bar} ${d.value}`;
  }).join("\n");
}

function formatTime(ms) {
  if (ms < 60000) return `${Math.floor(ms / 1000)}s`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)}m`;
  if (ms < 86400000) return `${Math.floor(ms / 3600000)}h ${Math.floor((ms % 3600000) / 60000)}m`;
  return `${Math.floor(ms / 86400000)}d ${Math.floor((ms % 86400000) / 3600000)}h`;
}

function recordAnalytics(guildId) {
  const db = getDb();
  const today = new Date().toISOString().split("T")[0];
  const memberCount = db.prepare("SELECT COUNT(DISTINCT user_id) as cnt FROM message_stats WHERE guild_id = ? AND date(last_message / 1000, 'unixepoch') = date('now')").get(guildId)?.cnt || 0;

  db.prepare(`
    INSERT INTO ${DB_TABLE} (guild_id, date, member_count, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id, date) DO UPDATE SET
      member_count = excluded.member_count,
      joins = joins + COALESCE(excluded.joins, 0),
      leaves = leaves + COALESCE(excluded.leaves, 0),
      messages = messages + COALESCE(excluded.messages, 0),
      voice_minutes = voice_minutes + COALESCE(excluded.voice_minutes, 0),
      active_users = GREATEST(active_users, excluded.active_users)
  `).run(guildId, today, memberCount, Date.now());
}

function incrementAnalytics(guildId, field, amount = 1) {
  const db = getDb();
  const today = new Date().toISOString().split("T")[0];
  db.prepare(`
    INSERT INTO ${DB_TABLE} (guild_id, date, ${field}, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id, date) DO UPDATE SET
      ${field} = ${field} + excluded.${field}
  `).run(guildId, today, amount, Date.now());
}

function registerEvents(client) {
  initDatabase();

  setInterval(() => {
    for (const [guildId] of client.guilds.cache) {
      recordAnalytics(guildId);
    }
  }, 3600000);

  client.on("guildMemberAdd", (member) => {
    incrementAnalytics(member.guild.id, "joins");
  });

  client.on("guildMemberRemove", (member) => {
    incrementAnalytics(member.guild.id, "leaves");
  });

  client.on("messageCreate", (msg) => {
    if (msg.guild && !msg.author.bot) {
      incrementAnalytics(msg.guild.id, "messages");
      const db = getDb();
      db.prepare(`
        INSERT INTO message_stats (guild_id, user_id, channel_id, count, last_message)
        VALUES (?, ?, ?, 1, ?)
        ON CONFLICT(guild_id, user_id) DO UPDATE SET
          count = count + 1,
          last_message = excluded.last_message
      `).run(msg.guild.id, msg.author.id, msg.channel.id, Date.now());
    }
  });

  client.on("voiceStateUpdate", (oldState, newState) => {
    if (newState.guild && newState.channelId && !oldState.channelId) {
      incrementAnalytics(newState.guild.id, "voice_minutes", 1);
      const db = getDb();
      db.prepare(`
        INSERT INTO voice_stats (guild_id, user_id, voice_time, last_voice)
        VALUES (?, ?, 60000, ?)
        ON CONFLICT(guild_id, user_id) DO UPDATE SET
          voice_time = voice_time + 60000,
          last_voice = excluded.last_voice
      `).run(newState.guild.id, newState.member?.user?.id, Date.now());
    }
  });
}

module.exports = { id: "analytics", getSlashCommands, registerEvents, initDatabase, incrementAnalytics, recordAnalytics };