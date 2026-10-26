const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_TABLE = "temp_voice";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        hub_channel_id TEXT NOT NULL,
        category_id TEXT,
        naming_template TEXT DEFAULT '{user}\'s Channel',
        max_channels INTEGER NOT NULL DEFAULT 25,
        default_limit INTEGER NOT NULL DEFAULT 0,
        default_bitrate INTEGER NOT NULL DEFAULT 64000,
        auto_delete INTEGER NOT NULL DEFAULT 1,
        delete_delay INTEGER NOT NULL DEFAULT 10,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(guild_id, hub_channel_id)
      );
      CREATE TABLE IF NOT EXISTS temp_voice_channels (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        hub_id INTEGER NOT NULL,
        channel_id TEXT NOT NULL UNIQUE,
        owner_id TEXT NOT NULL,
        name TEXT NOT NULL,
        locked INTEGER NOT NULL DEFAULT 0,
        hidden INTEGER NOT NULL DEFAULT 0,
        user_limit INTEGER,
        bitrate INTEGER,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (hub_id) REFERENCES ${DB_TABLE}(id)
      );
      CREATE INDEX IF NOT EXISTS idx_tv_guild ON ${DB_TABLE} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_tvc_channel ON temp_voice_channels (channel_id);
    `);
  } catch (e) {
    logger.error("Failed to init temp voice database", { err: e.message });
  }
}

const activeChannels = new Map();

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("tempvoice")
        .setDescription("Temporary voice channels (join-to-create)")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(s =>
          s.setName("setup")
            .setDescription("Configure temp voice hub")
            .addChannelOption(o => o.setName("hub").setDescription("Join-to-create channel").setRequired(true).addChannelTypes(ChannelType.GuildVoice))
            .addChannelOption(o => o.setName("category").setDescription("Category for temp channels").addChannelTypes(ChannelType.GuildCategory))
            .addStringOption(o => o.setName("template").setDescription("Channel name template (use {user}, {count})").setRequired(false))
            .addIntegerOption(o => o.setName("max_channels").setDescription("Max temp channels").setMinValue(1).setMaxValue(50).setRequired(false))
            .addIntegerOption(o => o.setName("default_limit").setDescription("Default user limit (0 = unlimited)").setMinValue(0).setMaxValue(99).setRequired(false))
            .addIntegerOption(o => o.setName("default_bitrate").setDescription("Default bitrate (kbps)").setMinValue(8).setMaxValue(384).setRequired(false))
            .addBooleanOption(o => o.setName("auto_delete").setDescription("Auto-delete empty channels"))
            .addIntegerOption(o => o.setName("delete_delay").setDescription("Delete delay (seconds)").setMinValue(5).setMaxValue(300).setRequired(false)))
        .addSubcommand(s =>
          s.setName("disable")
            .setDescription("Disable temp voice")
            .addChannelOption(o => o.setName("hub").setDescription("Hub channel").setRequired(true).addChannelTypes(ChannelType.GuildVoice)))
        .addSubcommand(s =>
          s.setName("config")
            .setDescription("Show current config")
            .addChannelOption(o => o.setName("hub").setDescription("Hub channel").addChannelTypes(ChannelType.GuildVoice)))
        .addSubcommand(s =>
          s.setName("list")
            .setDescription("List active temp channels")
            .addChannelOption(o => o.setName("hub").setDescription("Hub channel").addChannelTypes(ChannelType.GuildVoice)))
        .addSubcommand(s =>
          s.setName("cleanup")
            .setDescription("Clean up all empty temp channels")
            .addChannelOption(o => o.setName("hub").setDescription("Hub channel").setRequired(true).addChannelTypes(ChannelType.GuildVoice))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "tempvoice");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: "❌ Need Manage Server permission", ephemeral: true });
        }

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "setup") {
            const hub = interaction.options.getChannel("hub");
            const category = interaction.options.getChannel("category");
            const template = interaction.options.getString("template") || "{user}'s Channel";
            const maxChannels = interaction.options.getInteger("max_channels") || 25;
            const defaultLimit = interaction.options.getInteger("default_limit") || 0;
            const defaultBitrate = (interaction.options.getInteger("default_bitrate") || 64) * 1000;
            const autoDelete = interaction.options.getBoolean("auto_delete") !== false;
            const deleteDelay = interaction.options.getInteger("delete_delay") || 10;

            getDb().prepare(`
              INSERT OR REPLACE INTO ${DB_TABLE} (guild_id, hub_channel_id, category_id, naming_template, max_channels, default_limit, default_bitrate, auto_delete, delete_delay, created_by, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(guildId, hub.id, category?.id || null, template, maxChannels, defaultLimit, defaultBitrate, autoDelete ? 1 : 0, deleteDelay, interaction.user.id, Date.now());

            return interaction.reply({ content: `✅ Temp voice hub set up in ${hub}`, ephemeral: true });
          }

          if (sub === "disable") {
            const hub = interaction.options.getChannel("hub");
            getDb().prepare(`DELETE FROM ${DB_TABLE} WHERE guild_id = ? AND hub_channel_id = ?`).run(guildId, hub.id);
            getDb().prepare(`DELETE FROM temp_voice_channels WHERE guild_id = ? AND hub_id = (SELECT id FROM ${DB_TABLE} WHERE hub_channel_id = ?)`).run(guildId, hub.id);

            const channels = activeChannels.get(guildId) || new Map();
            for (const [channelId, data] of channels) {
              if (data.hubId === hub.id) {
                const ch = interaction.guild.channels.cache.get(channelId);
                await ch?.delete("Temp voice disabled").catch(() => {});
              }
            }
            activeChannels.delete(guildId);

            return interaction.reply({ content: `✅ Temp voice disabled for ${hub}`, ephemeral: true });
          }

          if (sub === "config") {
            const hub = interaction.options.getChannel("hub");
            const where = hub ? "AND hub_channel_id = ?" : "";
            const params = hub ? [guildId, hub.id] : [guildId];
            const hubs = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? ${where}`).all(...params);

            if (!hubs.length) return interaction.reply({ content: "No hubs configured", ephemeral: true });

            const lines = hubs.map(h => {
              const hubCh = interaction.guild.channels.cache.get(h.hub_channel_id);
              const cat = h.category_id ? interaction.guild.channels.cache.get(h.category_id) : null;
              return `\`${h.hub_channel_id}\` ${hubCh ? `(${hubCh.name})` : ""} | Template: ${h.naming_template} | Max: ${h.max_channels} | Limit: ${h.default_limit || "∞"} | Bitrate: ${h.default_bitrate / 1000}kbps | Auto-del: ${h.auto_delete ? "Yes" : "No"}`;
            });
            return interaction.reply({ content: lines.join("\n"), ephemeral: true });
          }

          if (sub === "list") {
            const hub = interaction.options.getChannel("hub");
            const hubData = getDb().prepare(`SELECT id FROM ${DB_TABLE} WHERE guild_id = ? AND hub_channel_id = ?`).get(guildId, hub?.id || "");
            if (!hubData) return interaction.reply({ content: "Hub not found", ephemeral: true });

            const channels = getDb().prepare(`SELECT * FROM temp_voice_channels WHERE hub_id = ?`).all(hubData.id);
            if (!channels.length) return interaction.reply({ content: "No active temp channels", ephemeral: true });

            const lines = channels.map(c => {
              const ch = interaction.guild.channels.cache.get(c.channel_id);
              const owner = interaction.guild.members.cache.get(c.owner_id);
              return `${ch ? `🔊 ${ch.name}` : `❌ ${c.name}`} | Owner: ${owner ? owner.user.tag : "Unknown"} | ${c.locked ? "🔒" : "🔓"} ${c.hidden ? "🙈" : ""} | Limit: ${c.user_limit || "∞"}`;
            });
            return interaction.reply({ content: lines.join("\n"), ephemeral: true });
          }

          if (sub === "cleanup") {
            const hub = interaction.options.getChannel("hub");
            const hubData = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND hub_channel_id = ?`).get(guildId, hub.id);
            if (!hubData) return interaction.reply({ content: "Hub not found", ephemeral: true });

            const channels = getDb().prepare(`SELECT * FROM temp_voice_channels WHERE hub_id = ?`).all(hubData.id);
            let deleted = 0;
            for (const c of channels) {
              const ch = interaction.guild.channels.cache.get(c.channel_id);
              if (ch && ch.members.size === 0) {
                await ch.delete("Cleanup").catch(() => {});
                getDb().prepare(`DELETE FROM temp_voice_channels WHERE channel_id = ?`).run(c.channel_id);
                deleted++;
              }
            }
            return interaction.reply({ content: `✅ Cleaned up ${deleted} empty channels`, ephemeral: true });
          }
        } catch (e) {
          logger.error("Temp voice command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
    {
      data: new SlashCommandBuilder()
        .setName("voice")
        .setDescription("Manage your temporary voice channel")
        .addSubcommand(s => s.setName("lock").setDescription("Lock your channel"))
        .addSubcommand(s => s.setName("unlock").setDescription("Unlock your channel"))
        .addSubcommand(s => s.setName("hide").setDescription("Hide your channel"))
        .addSubcommand(s => s.setName("reveal").setDescription("Reveal your channel"))
        .addSubcommand(s =>
          s.setName("name")
            .setDescription("Rename your channel")
            .addStringOption(o => o.setName("name").setDescription("New name").setRequired(true)))
        .addSubcommand(s =>
          s.setName("limit")
            .setDescription("Set user limit")
            .addIntegerOption(o => o.setName("limit").setDescription("Limit (0 = unlimited)").setMinValue(0).setMaxValue(99).setRequired(true)))
        .addSubcommand(s =>
          s.setName("bitrate")
            .setDescription("Set bitrate")
            .addIntegerOption(o => o.setName("bitrate").setDescription("Bitrate (kbps)").setMinValue(8).setMaxValue(384).setRequired(true)))
        .addSubcommand(s =>
          s.setName("kick")
            .setDescription("Kick user from your channel")
            .addUserOption(o => o.setName("user").setRequired(true)))
        .addSubcommand(s =>
          s.setName("ban")
            .setDescription("Ban user from your channel")
            .addUserOption(o => o.setName("user").setRequired(true)))
        .addSubcommand(s =>
          s.setName("unban")
            .setDescription("Unban user from your channel")
            .addUserOption(o => o.setName("user").setRequired(true)))
        .addSubcommand(s =>
          s.setName("transfer")
            .setDescription("Transfer ownership")
            .addUserOption(o => o.setName("user").setRequired(true)))
        .addSubcommand(s => s.setName("claim").setDescription("Claim abandoned channel"))
        .addSubcommand(s => s.setName("panel").setDescription("Show control panel")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "tempvoice");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;
        const member = interaction.member;
        const voiceChannel = member.voice.channel;

        if (!voiceChannel) return interaction.reply({ content: "❌ You're not in a voice channel", ephemeral: true });

        const channelData = getDb().prepare(`SELECT * FROM temp_voice_channels WHERE channel_id = ?`).get(voiceChannel.id);
        if (!channelData) return interaction.reply({ content: "❌ Not a temporary voice channel", ephemeral: true });

        const isOwner = channelData.owner_id === member.id;
        const hasManageChannels = member.permissions.has(PermissionFlagsBits.ManageChannels);

        if (!isOwner && !hasManageChannels && sub !== "claim") {
          return interaction.reply({ content: "❌ You don't own this channel", ephemeral: true });
        }

        try {
          if (sub === "lock") {
            await voiceChannel.permissionOverwrites.edit(interaction.guild.id, { Connect: false });
            getDb().prepare(`UPDATE temp_voice_channels SET locked = 1 WHERE channel_id = ?`).run(voiceChannel.id);
            return interaction.reply({ content: "🔒 Channel locked", ephemeral: true });
          }

          if (sub === "unlock") {
            await voiceChannel.permissionOverwrites.delete(interaction.guild.id);
            getDb().prepare(`UPDATE temp_voice_channels SET locked = 0 WHERE channel_id = ?`).run(voiceChannel.id);
            return interaction.reply({ content: "🔓 Channel unlocked", ephemeral: true });
          }

          if (sub === "hide") {
            await voiceChannel.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: false });
            getDb().prepare(`UPDATE temp_voice_channels SET hidden = 1 WHERE channel_id = ?`).run(voiceChannel.id);
            return interaction.reply({ content: "🙈 Channel hidden", ephemeral: true });
          }

          if (sub === "reveal") {
            await voiceChannel.permissionOverwrites.delete(interaction.guild.id);
            getDb().prepare(`UPDATE temp_voice_channels SET hidden = 0 WHERE channel_id = ?`).run(voiceChannel.id);
            return interaction.reply({ content: "👁 Channel revealed", ephemeral: true });
          }

          if (sub === "name") {
            const newName = interaction.options.getString("name");
            if (newName.length > 100) return interaction.reply({ content: "❌ Name too long (max 100)", ephemeral: true });
            await voiceChannel.setName(newName, `Renamed by ${member.user.tag}`);
            getDb().prepare(`UPDATE temp_voice_channels SET name = ? WHERE channel_id = ?`).run(newName, voiceChannel.id);
            return interaction.reply({ content: `✅ Renamed to **${newName}**`, ephemeral: true });
          }

          if (sub === "limit") {
            const limit = interaction.options.getInteger("limit");
            await voiceChannel.setUserLimit(limit);
            getDb().prepare(`UPDATE temp_voice_channels SET user_limit = ? WHERE channel_id = ?`).run(limit || null, voiceChannel.id);
            return interaction.reply({ content: limit ? `✅ Limit set to ${limit}` : "✅ Limit removed (unlimited)", ephemeral: true });
          }

          if (sub === "bitrate") {
            const bitrate = interaction.options.getInteger("bitrate") * 1000;
            await voiceChannel.setBitrate(bitrate);
            getDb().prepare(`UPDATE temp_voice_channels SET bitrate = ? WHERE channel_id = ?`).run(bitrate, voiceChannel.id);
            return interaction.reply({ content: `✅ Bitrate set to ${interaction.options.getInteger("bitrate")}kbps`, ephemeral: true });
          }

          if (sub === "kick") {
            const user = interaction.options.getUser("user");
            const target = voiceChannel.members.get(user.id);
            if (!target) return interaction.reply({ content: "❌ User not in channel", ephemeral: true });
            await target.voice.disconnect("Kicked by channel owner");
            return interaction.reply({ content: `✅ Kicked ${user.tag}`, ephemeral: true });
          }

          if (sub === "ban") {
            const user = interaction.options.getUser("user");
            await voiceChannel.permissionOverwrites.edit(user.id, { Connect: false, ViewChannel: false });
            return interaction.reply({ content: `✅ Banned ${user.tag}`, ephemeral: true });
          }

          if (sub === "unban") {
            const user = interaction.options.getUser("user");
            await voiceChannel.permissionOverwrites.delete(user.id);
            return interaction.reply({ content: `✅ Unbanned ${user.tag}`, ephemeral: true });
          }

          if (sub === "transfer") {
            const user = interaction.options.getUser("user");
            const target = voiceChannel.members.get(user.id);
            if (!target) return interaction.reply({ content: "❌ User not in channel", ephemeral: true });
            getDb().prepare(`UPDATE temp_voice_channels SET owner_id = ? WHERE channel_id = ?`).run(user.id, voiceChannel.id);
            return interaction.reply({ content: `✅ Transferred ownership to ${user.tag}`, ephemeral: true });
          }

          if (sub === "claim") {
            if (interaction.guild.members.cache.get(channelData.owner_id)?.voice.channelId === voiceChannel.id) {
              return interaction.reply({ content: "❌ Owner is still in channel", ephemeral: true });
            }
            getDb().prepare(`UPDATE temp_voice_channels SET owner_id = ? WHERE channel_id = ?`).run(member.id, voiceChannel.id);
            return interaction.reply({ content: "✅ Channel claimed", ephemeral: true });
          }

          if (sub === "panel") {
            const embed = new EmbedBuilder()
              .setTitle(`🎛️ Voice Channel Control: ${voiceChannel.name}`)
              .setColor("#5865F2")
              .addFields(
                { name: "Owner", value: `<@${channelData.owner_id}>`, inline: true },
                { name: "Status", value: `${channelData.locked ? "🔒 Locked" : "🔓 Unlocked"} ${channelData.hidden ? "🙈 Hidden" : "👁 Visible"}`, inline: true },
                { name: "Limit", value: channelData.user_limit ? `${channelData.user_limit}` : "∞", inline: true },
                { name: "Bitrate", value: `${(channelData.bitrate || 64000) / 1000}kbps`, inline: true },
              );

            const row1 = new ActionRowBuilder().addComponents(
              new ButtonBuilder().setCustomId(`tv_lock_${voiceChannel.id}`).setLabel(channelData.locked ? "Unlock" : "Lock").setStyle(channelData.locked ? ButtonStyle.Success : ButtonStyle.Danger).setEmoji("🔒"),
              new ButtonBuilder().setCustomId(`tv_hide_${voiceChannel.id}`).setLabel(channelData.hidden ? "Reveal" : "Hide").setStyle(channelData.hidden ? ButtonStyle.Success : ButtonStyle.Danger).setEmoji("🙈"),
              new ButtonBuilder().setCustomId(`tv_name_${voiceChannel.id}`).setLabel("Rename").setStyle(ButtonStyle.Primary).setEmoji("✏️"),
              new ButtonBuilder().setCustomId(`tv_limit_${voiceChannel.id}`).setLabel("Limit").setStyle(ButtonStyle.Secondary).setEmoji("👥"),
              new ButtonBuilder().setCustomId(`tv_bitrate_${voiceChannel.id}`).setLabel("Bitrate").setStyle(ButtonStyle.Secondary).setEmoji("📶"),
            );

            const row2 = new ActionRowBuilder().addComponents(
              new ButtonBuilder().setCustomId(`tv_kick_${voiceChannel.id}`).setLabel("Kick User").setStyle(ButtonStyle.Secondary).setEmoji("👢"),
              new ButtonBuilder().setCustomId(`tv_ban_${voiceChannel.id}`).setLabel("Ban User").setStyle(ButtonStyle.Danger).setEmoji("🚫"),
              new ButtonBuilder().setCustomId(`tv_transfer_${voiceChannel.id}`).setLabel("Transfer").setStyle(ButtonStyle.Secondary).setEmoji("👑"),
              new ButtonBuilder().setCustomId(`tv_claim_${voiceChannel.id}`).setLabel("Claim").setStyle(ButtonStyle.Secondary).setEmoji("🏷️"),
              new ButtonBuilder().setCustomId(`tv_delete_${voiceChannel.id}`).setLabel("Delete").setStyle(ButtonStyle.Danger).setEmoji("🗑️"),
            );

            return interaction.reply({ embeds: [embed], components: [row1, row2], ephemeral: true });
          }
        } catch (e) {
          logger.error("Voice command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

function registerEvents(client) {
  initDatabase();

  client.on("voiceStateUpdate", async (oldState, newState) => {
    const guildId = newState.guild?.id || oldState.guild?.id;
    if (!guildId) return;

    const hubs = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ?`).all(guildId);
    if (!hubs.length) return;

    const hub = hubs.find(h => h.hub_channel_id === newState.channelId);
    if (hub && newState.channelId && !oldState.channelId) {
      const count = getDb().prepare(`SELECT COUNT(*) as c FROM temp_voice_channels WHERE hub_id = ?`).get(hub.id).c;
      if (count >= hub.max_channels) {
        return newState.member.voice.disconnect("Max channels reached").catch(() => {});
      }

      const template = hub.naming_template
        .replace("{user}", newState.member.user.username)
        .replace("{count}", (count + 1).toString());

      const overwrites = [
        { id: newState.member.id, allow: ["Connect", "Speak", "ViewChannel", "ManageChannels", "ManageRoles"] },
        { id: guildId, allow: ["ViewChannel"], deny: ["Connect"] },
      ];

      const channel = await newState.guild.channels.create({
        name: template.slice(0, 100),
        type: ChannelType.GuildVoice,
        parent: hub.category_id || null,
        userLimit: hub.default_limit || 0,
        bitrate: hub.default_bitrate || 64000,
        permissionOverwrites: overwrites,
        reason: `Temp voice for ${newState.member.user.tag}`,
      });

      await newState.member.voice.setChannel(channel).catch(() => {});

      getDb().prepare(`
        INSERT INTO temp_voice_channels (guild_id, hub_id, channel_id, owner_id, name, user_limit, bitrate, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(guildId, hub.id, channel.id, newState.member.id, template, hub.default_limit || null, hub.default_bitrate || 64000, Date.now());

      activeChannels.set(channel.id, { hubId: hub.id, ownerId: newState.member.id, guildId });
      logger.info("Temp voice channel created", { guildId, channelId: channel.id, ownerId: newState.member.id });
    }

    if (oldState.channelId) {
      const channelData = getDb().prepare(`SELECT * FROM temp_voice_channels WHERE channel_id = ?`).get(oldState.channelId);
      if (channelData) {
        const channel = oldState.guild.channels.cache.get(oldState.channelId);
        if (channel && channel.members.size === 0) {
          if (channelData.auto_delete !== false) {
            const hub = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ?`).get(channelData.hub_id);
            const delay = (hub?.delete_delay || 10) * 1000;
            setTimeout(async () => {
              const ch = oldState.guild.channels.cache.get(oldState.channelId);
              if (ch && ch.members.size === 0) {
                await ch.delete("Temp voice empty").catch(() => {});
                getDb().prepare(`DELETE FROM temp_voice_channels WHERE channel_id = ?`).run(oldState.channelId);
                activeChannels.delete(oldState.channelId);
              }
            }, delay);
          }
        }
      }
    }
  });

  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isButton()) return;
    const customId = interaction.customId;
    if (!customId.startsWith("tv_")) return;

    const [, action, channelId] = customId.split("_");
    const voiceChannel = interaction.guild.channels.cache.get(channelId);
    if (!voiceChannel) return interaction.reply({ content: "❌ Channel not found", ephemeral: true });

    const channelData = getDb().prepare(`SELECT * FROM temp_voice_channels WHERE channel_id = ?`).get(channelId);
    if (!channelData) return interaction.reply({ content: "❌ Not a temp channel", ephemeral: true });

    const isOwner = channelData.owner_id === interaction.user.id;
    const hasManageChannels = interaction.member.permissions.has(PermissionFlagsBits.ManageChannels);

    if (!isOwner && !hasManageChannels && action !== "claim") {
      return interaction.reply({ content: "❌ You don't own this channel", ephemeral: true });
    }

    try {
      switch (action) {
        case "lock":
          if (channelData.locked) {
            await voiceChannel.permissionOverwrites.delete(interaction.guild.id);
            getDb().prepare(`UPDATE temp_voice_channels SET locked = 0 WHERE channel_id = ?`).run(channelId);
            return interaction.reply({ content: "🔓 Unlocked", ephemeral: true });
          } else {
            await voiceChannel.permissionOverwrites.edit(interaction.guild.id, { Connect: false });
            getDb().prepare(`UPDATE temp_voice_channels SET locked = 1 WHERE channel_id = ?`).run(channelId);
            return interaction.reply({ content: "🔒 Locked", ephemeral: true });
          }
        case "hide":
          if (channelData.hidden) {
            await voiceChannel.permissionOverwrites.delete(interaction.guild.id);
            getDb().prepare(`UPDATE temp_voice_channels SET hidden = 0 WHERE channel_id = ?`).run(channelId);
            return interaction.reply({ content: "👁 Revealed", ephemeral: true });
          } else {
            await voiceChannel.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: false });
            getDb().prepare(`UPDATE temp_voice_channels SET hidden = 1 WHERE channel_id = ?`).run(channelId);
            return interaction.reply({ content: "🙈 Hidden", ephemeral: true });
          }
        case "name":
          const modal = new ModalBuilder()
            .setCustomId(`tv_modal_name_${channelId}`)
            .setTitle("Rename Channel")
            .addComponents(
              new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId("name").setLabel("New Name").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100).setValue(voiceChannel.name)
              )
            );
          return interaction.showModal(modal);
        case "limit":
          const limitModal = new ModalBuilder()
            .setCustomId(`tv_modal_limit_${channelId}`)
            .setTitle("Set User Limit")
            .addComponents(
              new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId("limit").setLabel("Limit (0 = unlimited)").setStyle(TextInputStyle.Short).setRequired(true).setValue(channelData.user_limit?.toString() || "0")
              )
            );
          return interaction.showModal(limitModal);
        case "bitrate":
          const bitrateModal = new ModalBuilder()
            .setCustomId(`tv_modal_bitrate_${channelId}`)
            .setTitle("Set Bitrate")
            .addComponents(
              new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId("bitrate").setLabel("Bitrate (kbps)").setStyle(TextInputStyle.Short).setRequired(true).setValue((channelData.bitrate / 1000).toString())
              )
            );
          return interaction.showModal(bitrateModal);
        case "kick":
          const kickSelect = new StringSelectMenuBuilder()
            .setCustomId(`tv_select_kick_${channelId}`)
            .setPlaceholder("Select user to kick")
            .addOptions(voiceChannel.members.filter(m => m.id !== interaction.user.id).map(m => ({
              label: m.user.tag,
              value: m.id,
            })).slice(0, 25));
          if (!kickSelect.options.length) return interaction.reply({ content: "No one to kick", ephemeral: true });
          return interaction.reply({ components: [new ActionRowBuilder().addComponents(kickSelect)], ephemeral: true });
        case "ban":
          const banSelect = new StringSelectMenuBuilder()
            .setCustomId(`tv_select_ban_${channelId}`)
            .setPlaceholder("Select user to ban")
            .addOptions(voiceChannel.members.filter(m => m.id !== interaction.user.id).map(m => ({
              label: m.user.tag,
              value: m.id,
            })).slice(0, 25));
          if (!banSelect.options.length) return interaction.reply({ content: "No one to ban", ephemeral: true });
          return interaction.reply({ components: [new ActionRowBuilder().addComponents(banSelect)], ephemeral: true });
        case "transfer":
          const transferSelect = new StringSelectMenuBuilder()
            .setCustomId(`tv_select_transfer_${channelId}`)
            .setPlaceholder("Select new owner")
            .addOptions(voiceChannel.members.filter(m => m.id !== interaction.user.id).map(m => ({
              label: m.user.tag,
              value: m.id,
            })).slice(0, 25));
          if (!transferSelect.options.length) return interaction.reply({ content: "No one to transfer to", ephemeral: true });
          return interaction.reply({ components: [new ActionRowBuilder().addComponents(transferSelect)], ephemeral: true });
        case "claim":
          if (interaction.guild.members.cache.get(channelData.owner_id)?.voice.channelId === channelId) {
            return interaction.reply({ content: "❌ Owner is still in channel", ephemeral: true });
          }
          getDb().prepare(`UPDATE temp_voice_channels SET owner_id = ? WHERE channel_id = ?`).run(interaction.user.id, channelId);
          return interaction.reply({ content: "✅ Channel claimed", ephemeral: true });
        case "delete":
          await voiceChannel.delete("Deleted by owner").catch(() => {});
          getDb().prepare(`DELETE FROM temp_voice_channels WHERE channel_id = ?`).run(channelId);
          activeChannels.delete(channelId);
          return interaction.reply({ content: "✅ Channel deleted", ephemeral: true });
      }
    } catch (e) {
      logger.error("Voice button error", { err: e.message, stack: e.stack });
      return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
    }
  });

  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isStringSelectMenu()) return;
    const customId = interaction.customId;
    if (!customId.startsWith("tv_select_")) return;

    const [, selectAction, channelId] = customId.split("_");
    const targetId = interaction.values[0];
    const target = interaction.guild.members.cache.get(targetId);
    const voiceChannel = interaction.guild.channels.cache.get(channelId);

    if (!target || !voiceChannel) return interaction.reply({ content: "❌ Not found", ephemeral: true });

    try {
      if (selectAction === "kick") {
        await target.voice.disconnect(`Kicked by ${interaction.user.tag}`);
        return interaction.reply({ content: `✅ Kicked ${target.user.tag}`, ephemeral: true });
      }
      if (selectAction === "ban") {
        await voiceChannel.permissionOverwrites.edit(targetId, { Connect: false, ViewChannel: false });
        return interaction.reply({ content: `✅ Banned ${target.user.tag}`, ephemeral: true });
      }
      if (selectAction === "transfer") {
        getDb().prepare(`UPDATE temp_voice_channels SET owner_id = ? WHERE channel_id = ?`).run(targetId, channelId);
        return interaction.reply({ content: `✅ Transferred to ${target.user.tag}`, ephemeral: true });
      }
    } catch (e) {
      logger.error("Voice select error", { err: e.message });
      return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
    }
  });

  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isModalSubmit()) return;
    const customId = interaction.customId;

    if (customId.startsWith("tv_modal_name_")) {
      const channelId = customId.replace("tv_modal_name_", "");
      const name = interaction.fields.getTextInputValue("name");
      const voiceChannel = interaction.guild.channels.cache.get(channelId);
      if (voiceChannel) {
        await voiceChannel.setName(name.slice(0, 100), `Renamed by ${interaction.user.tag}`);
        getDb().prepare(`UPDATE temp_voice_channels SET name = ? WHERE channel_id = ?`).run(name, channelId);
        return interaction.reply({ content: `✅ Renamed to **${name}**`, ephemeral: true });
      }
    }

    if (customId.startsWith("tv_modal_limit_")) {
      const channelId = customId.replace("tv_modal_limit_", "");
      const limit = parseInt(interaction.fields.getTextInputValue("limit")) || 0;
      const voiceChannel = interaction.guild.channels.cache.get(channelId);
      if (voiceChannel) {
        await voiceChannel.setUserLimit(limit);
        getDb().prepare(`UPDATE temp_voice_channels SET user_limit = ? WHERE channel_id = ?`).run(limit || null, channelId);
        return interaction.reply({ content: limit ? `✅ Limit set to ${limit}` : "✅ Limit removed", ephemeral: true });
      }
    }

    if (customId.startsWith("tv_modal_bitrate_")) {
      const channelId = customId.replace("tv_modal_bitrate_", "");
      const bitrate = parseInt(interaction.fields.getTextInputValue("bitrate")) * 1000;
      const voiceChannel = interaction.guild.channels.cache.get(channelId);
      if (voiceChannel) {
        await voiceChannel.setBitrate(bitrate);
        getDb().prepare(`UPDATE temp_voice_channels SET bitrate = ? WHERE channel_id = ?`).run(bitrate, channelId);
        return interaction.reply({ content: `✅ Bitrate set to ${interaction.fields.getTextInputValue("bitrate")}kbps`, ephemeral: true });
      }
    }
  });
}

module.exports = { id: "tempvoice", getSlashCommands, registerEvents, initDatabase };