const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");
const fs = require("fs");
const path = require("path");

const DB_TABLE = "backups";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        data TEXT NOT NULL,
        size INTEGER NOT NULL,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER,
        UNIQUE(guild_id, name)
      );
      CREATE INDEX IF NOT EXISTS idx_bk_guild ON ${DB_TABLE} (guild_id);
    `);
  } catch (e) {
    logger.error("Failed to init backup database", { err: e.message });
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("backup")
        .setDescription("Server backup & restore system")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(s =>
          s.setName("create")
            .setDescription("Create a new backup")
            .addStringOption(o => o.setName("name").setDescription("Backup name").setRequired(true))
            .addStringOption(o => o.setName("type").setDescription("What to backup").setRequired(true).addChoices(
              { name: "Full Backup", value: "full" },
              { name: "Channels Only", value: "channels" },
              { name: "Roles Only", value: "roles" },
              { name: "Emojis Only", value: "emojis" },
              { name: "Settings Only", value: "settings" },
              { name: "Modules Config", value: "modules" }
            ))
            .addStringOption(o => o.setName("description").setDescription("Description")))
        .addSubcommand(s =>
          s.setName("restore")
            .setDescription("Restore from backup")
            .addStringOption(o => o.setName("name").setDescription("Backup name").setRequired(true))
            .addBooleanOption(o => o.setName("confirm").setDescription("Confirm restore (will overwrite)").setRequired(true)))
        .addSubcommand(s =>
          s.setName("delete")
            .setDescription("Delete a backup")
            .addStringOption(o => o.setName("name").setDescription("Backup name").setRequired(true)))
        .addSubcommand(s =>
          s.setName("list")
            .setDescription("List all backups"))
        .addSubcommand(s =>
          s.setName("info")
            .setDescription("Show backup details")
            .addStringOption(o => o.setName("name").setDescription("Backup name").setRequired(true)))
        .addSubcommand(s =>
          s.setName("schedule")
            .setDescription("Configure automatic backups")
            .addBooleanOption(o => o.setName("enabled").setDescription("Enable scheduled backups").setRequired(true))
            .addStringOption(o => o.setName("cron").setDescription("Cron expression (e.g. '0 3 * * *' for daily 3AM)").setRequired(false))
            .addStringOption(o => o.setName("type").setDescription("Backup type").addChoices(
              { name: "Full", value: "full" },
              { name: "Channels", value: "channels" },
              { name: "Roles", value: "roles" },
              { name: "Settings", value: "settings" }
            ))
            .addIntegerOption(o => o.setName("retention_days").setDescription("Days to keep").setMinValue(1).setMaxValue(90).setRequired(false))
            .addChannelOption(o => o.setName("log_channel").setDescription("Log channel").addChannelTypes(ChannelType.GuildText)))
        .addSubcommand(s =>
          s.setName("export")
            .setDescription("Export backup as file")
            .addStringOption(o => o.setName("name").setDescription("Backup name").setRequired(true)))
        .addSubcommand(s =>
          s.setName("import")
            .setDescription("Import backup from file")
            .addAttachmentOption(o => o.setName("file").setDescription("Backup JSON file").setRequired(true))
            .addStringOption(o => o.setName("name").setDescription("Name for imported backup"))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "backup");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
          return interaction.reply({ content: "❌ Need Administrator permission", ephemeral: true });
        }

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "create") {
            const name = interaction.options.getString("name").toLowerCase();
            const type = interaction.options.getString("type");
            const description = interaction.options.getString("description") || "";

            const existing = getDb().prepare(`SELECT 1 FROM ${DB_TABLE} WHERE guild_id = ? AND name = ?`).get(guildId, name);
            if (existing) return interaction.reply({ content: "❌ Backup with that name exists", ephemeral: true });

            await interaction.deferReply({ ephemeral: true });
            const data = await createBackup(interaction.guild, type);
            const size = Buffer.byteLength(JSON.stringify(data), "utf8");

            getDb().prepare(`
              INSERT INTO ${DB_TABLE} (guild_id, name, type, data, size, description, created_by, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(guildId, name, type, JSON.stringify(data), size, description, interaction.user.id, Date.now());

            return interaction.editReply({ content: `✅ Backup "${name}" created (${formatBytes(size)})` });
          }

          if (sub === "restore") {
            const name = interaction.options.getString("name");
            const confirm = interaction.options.getBoolean("confirm");

            if (!confirm) return interaction.reply({ content: "❌ Must confirm restore", ephemeral: true });

            const backup = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND name = ?`).get(guildId, name);
            if (!backup) return interaction.reply({ content: "❌ Backup not found", ephemeral: true });

            await interaction.deferReply({ ephemeral: true });
            await restoreBackup(interaction.guild, JSON.parse(backup.data), backup.type);
            return interaction.editReply({ content: `✅ Restored from "${name}"` });
          }

          if (sub === "delete") {
            const name = interaction.options.getString("name");
            getDb().prepare(`DELETE FROM ${DB_TABLE} WHERE guild_id = ? AND name = ?`).run(guildId, name);
            return interaction.reply({ content: `✅ Backup "${name}" deleted`, ephemeral: true });
          }

          if (sub === "list") {
            const backups = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? ORDER BY created_at DESC`).all(guildId);
            if (!backups.length) return interaction.reply({ content: "No backups", ephemeral: true });

            const lines = backups.map(b => {
              const age = Date.now() - b.created_at;
              return `\`${b.name}\` (${b.type}) - ${formatBytes(b.size)} - <t:${Math.floor(b.created_at / 1000)}:R> ${b.description ? `- ${b.description}` : ""}`;
            });
            return interaction.reply({ content: lines.join("\n"), ephemeral: true });
          }

          if (sub === "info") {
            const name = interaction.options.getString("name");
            const backup = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND name = ?`).get(guildId, name);
            if (!backup) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            const data = JSON.parse(backup.data);
            const embed = new EmbedBuilder()
              .setTitle(`Backup: ${backup.name}`)
              .setColor("#5865F2")
              .addFields(
                { name: "Type", value: backup.type, inline: true },
                { name: "Size", value: formatBytes(backup.size), inline: true },
                { name: "Created", value: `<t:${Math.floor(backup.created_at / 1000)}:R>`, inline: true },
                { name: "Created by", value: `<@${backup.created_by}>`, inline: true },
              );

            if (backup.type === "full" || backup.type === "channels") embed.addFields({ name: "Channels", value: `${data.channels?.length || 0}`, inline: true });
            if (backup.type === "full" || backup.type === "roles") embed.addFields({ name: "Roles", value: `${data.roles?.length || 0}`, inline: true });
            if (backup.type === "full" || backup.type === "emojis") embed.addFields({ name: "Emojis", value: `${data.emojis?.length || 0}`, inline: true });
            if (backup.type === "full" || backup.type === "settings") embed.addFields({ name: "Settings", value: data.settings ? "Yes" : "No", inline: true });
            if (backup.type === "full" || backup.type === "modules") embed.addFields({ name: "Modules", value: data.modules ? Object.keys(data.modules).length : 0, inline: true });

            if (backup.description) embed.setDescription(backup.description);
            return interaction.reply({ embeds: [embed], ephemeral: true });
          }

          if (sub === "schedule") {
            const enabled = interaction.options.getBoolean("enabled");
            const cron = interaction.options.getString("cron") || "0 3 * * *";
            const type = interaction.options.getString("type") || "full";
            const retention = interaction.options.getInteger("retention_days") || 30;
            const logChannel = interaction.options.getChannel("log_channel")?.id;

            const sc = configManager.getServerConfig(guildId);
            sc.modules = sc.modules || {};
            sc.modules.backup = sc.modules.backup || { config: {} };
            sc.modules.backup.config = {
              scheduled_enabled: enabled,
              cron,
              type,
              retention_days: retention,
              log_channel: logChannel,
            };
            configManager.saveServerConfig(guildId, sc);

            return interaction.reply({ content: `✅ Scheduled backups ${enabled ? "enabled" : "disabled"} (${cron})`, ephemeral: true });
          }

          if (sub === "export") {
            const name = interaction.options.getString("name");
            const backup = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND name = ?`).get(guildId, name);
            if (!backup) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            const file = Buffer.from(JSON.stringify({
              name: backup.name,
              type: backup.type,
              data: JSON.parse(backup.data),
              created_at: backup.created_at,
              guild_id: backup.guild_id,
            }, null, 2), "utf8");

            return interaction.reply({ content: `✅ Exported "${name}"`, files: [{ attachment: file, name: `backup-${name}.json` }], ephemeral: true });
          }

          if (sub === "import") {
            const file = interaction.options.getAttachment("file");
            const name = interaction.options.getString("name") || `imported_${Date.now()}`;

            if (!file.name.endsWith(".json")) return interaction.reply({ content: "❌ Must be .json file", ephemeral: true });
            if (file.size > 10 * 1024 * 1024) return interaction.reply({ content: "❌ File too large (max 10MB)", ephemeral: true });

            try {
              const content = await (await fetch(file.url)).text();
              const imported = JSON.parse(content);

              const data = JSON.stringify(imported.data);
              const size = Buffer.byteLength(data, "utf8");

              getDb().prepare(`
                INSERT OR REPLACE INTO ${DB_TABLE} (guild_id, name, type, data, size, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
              `).run(guildId, name, imported.type, data, size, interaction.user.id, Date.now());

              return interaction.reply({ content: `✅ Imported as "${name}"`, ephemeral: true });
            } catch (e) {
              return interaction.reply({ content: `❌ Invalid backup file: ${e.message}`, ephemeral: true });
            }
          }
        } catch (e) {
          logger.error("Backup command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

async function createBackup(guild, type) {
  const data = {};

  if (type === "full" || type === "channels") {
    data.channels = guild.channels.cache
      .filter(c => c.type !== ChannelType.GuildCategory)
      .map(c => ({
        id: c.id,
        name: c.name,
        type: c.type,
        topic: c.topic,
        nsfw: c.nsfw,
        bitrate: c.bitrate,
        user_limit: c.userLimit,
        parent_id: c.parentId,
        position: c.rawPosition,
        permission_overwrites: c.permissionOverwrites.cache.map(o => ({
          id: o.id,
          type: o.type,
          allow: o.allow.toArray(),
          deny: o.deny.toArray(),
        })),
      }));
  }

  if (type === "full" || type === "roles") {
    data.roles = guild.roles.cache
      .filter(r => !r.managed && r.id !== guild.id)
      .map(r => ({
        id: r.id,
        name: r.name,
        color: r.hexColor,
        hoist: r.hoist,
        position: r.rawPosition,
        permissions: r.permissions.toArray(),
        mentionable: r.mentionable,
      }));
  }

  if (type === "full" || type === "emojis") {
    data.emojis = guild.emojis.cache.map(e => ({
      name: e.name,
      animated: e.animated,
      image_url: e.url,
      roles: e.roles.cache.map(r => r.id),
    }));
  }

  if (type === "full" || type === "settings") {
    const sc = configManager.getServerConfig(guild.id);
    data.settings = {
      prefix: sc.prefix,
      language: sc.language,
      modules: sc.modules,
    };
  }

  if (type === "full" || type === "modules") {
    const sc = configManager.getServerConfig(guild.id);
    data.modules = sc.modules || {};
  }

  data.guild_info = {
    id: guild.id,
    name: guild.name,
    icon: guild.iconURL(),
    owner_id: guild.ownerId,
    verification_level: guild.verificationLevel,
    explicit_content_filter: guild.explicitContentFilter,
    default_message_notifications: guild.defaultMessageNotifications,
    system_channel_id: guild.systemChannelId,
    system_channel_flags: guild.systemChannelFlags,
  };

  return data;
}

async function restoreBackup(guild, data, type) {
  if (type === "full" || type === "channels") {
    const categories = guild.channels.cache.filter(c => c.type === ChannelType.GuildCategory);
    const categoryMap = new Map();

    for (const cat of categories.values()) {
      categoryMap.set(cat.name, cat.id);
    }

    for (const chData of data.channels || []) {
      let parentId = chData.parent_id;
      if (parentId && !guild.channels.cache.has(parentId)) {
        const catName = guild.channels.cache.get(chData.parent_id)?.name;
        if (catName && categoryMap.has(catName)) {
          parentId = categoryMap.get(catName);
        } else {
          parentId = null;
        }
      }

      const ch = await guild.channels.create({
        name: chData.name,
        type: chData.type,
        topic: chData.topic,
        nsfw: chData.nsfw,
        bitrate: chData.bitrate,
        userLimit: chData.user_limit,
        parent: parentId,
        position: chData.position,
        permissionOverwrites: chData.permission_overwrites?.map(o => ({
          id: o.id,
          type: o.type,
          allow: o.allow,
          deny: o.deny,
        })) || [],
      }).catch(() => {});

      if (chData.type === ChannelType.GuildCategory && ch) {
        categoryMap.set(chData.name, ch.id);
      }
    }
  }

  if (type === "full" || type === "roles") {
    const existingRoles = new Map(guild.roles.cache.filter(r => !r.managed && r.id !== guild.id).map(r => [r.name, r]));

    for (const roleData of (data.roles || []).sort((a, b) => a.position - b.position)) {
      const existing = existingRoles.get(roleData.name);
      if (existing) {
        await existing.edit({
          name: roleData.name,
          color: roleData.color,
          hoist: roleData.hoist,
          position: roleData.position,
          permissions: roleData.permissions,
          mentionable: roleData.mentionable,
        }).catch(() => {});
      } else {
        await guild.roles.create({
          name: roleData.name,
          color: roleData.color,
          hoist: roleData.hoist,
          position: roleData.position,
          permissions: roleData.permissions,
          mentionable: roleData.mentionable,
        }).catch(() => {});
      }
    }
  }

  if (type === "full" || type === "emojis") {
    for (const emojiData of data.emojis || []) {
      if (!guild.emojis.cache.find(e => e.name === emojiData.name)) {
        try {
          const res = await fetch(emojiData.image_url);
          const buffer = await res.arrayBuffer();
          await guild.emojis.create(Buffer.from(buffer), emojiData.name, { roles: emojiData.roles }).catch(() => {});
        } catch {}
      }
    }
  }

  if (type === "full" || type === "settings") {
    if (data.settings) {
      const sc = configManager.getServerConfig(guild.id);
      sc.prefix = data.settings.prefix || sc.prefix;
      sc.language = data.settings.language || sc.language;
      sc.modules = { ...sc.modules, ...data.settings.modules };
      configManager.saveServerConfig(guild.id, sc);
    }
  }

  if (type === "full" || type === "modules") {
    if (data.modules) {
      const sc = configManager.getServerConfig(guild.id);
      sc.modules = { ...sc.modules, ...data.modules };
      configManager.saveServerConfig(guild.id, sc);
    }
  }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function registerEvents(client) {
  initDatabase();
  logger.info("Backup module loaded");
}

module.exports = { id: "backup", getSlashCommands, registerEvents, initDatabase };