const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelType } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const i18n = require("../../core/i18n");
const { createCanvas, loadImage, registerFont } = require("@napi-rs/canvas");
const path = require("path");
const fs = require("fs");

const WELCOME_DEFAULTS = {
  channel_id: null,
  message: "Welcome {user} to **{server}**!",
  leave_channel_id: null,
  leave_message: "{user} left **{server}**.",
  autorole_id: null,
  dm_message: "",
  dm_enabled: false,
  image_enabled: false,
  image_background: null,
  image_avatar_border: "#5865F2",
  image_text_color: "#FFFFFF",
  image_text_outline: "#000000",
  image_welcome_text: "Welcome to {server}!",
  image_username_text: "{user}",
  image_member_count: true,
  image_avatar_size: 128,
  image_avatar_x: 0,
  image_avatar_y: 0,
};

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("welcome")
        .setDescription("Welcome & leave messages with custom images")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(s =>
          s.setName("set")
            .setDescription("Configure welcome message")
            .addChannelOption(o => o.setName("channel").setDescription("Welcome channel").setRequired(true).addChannelTypes(ChannelType.GuildText))
            .addStringOption(o => o.setName("message").setDescription("Message (use {user}, {server}, {count})")))
        .addSubcommand(s =>
          s.setName("leave")
            .setDescription("Configure leave message")
            .addChannelOption(o => o.setName("channel").setDescription("Leave channel").addChannelTypes(ChannelType.GuildText))
            .addStringOption(o => o.setName("message").setDescription("Message (use {user}, {server})")))
        .addSubcommand(s =>
          s.setName("autorole")
            .setDescription("Set auto-role for new members")
            .addRoleOption(o => o.setName("role").setDescription("Role to give (leave empty to disable)")))
        .addSubcommand(s =>
          s.setName("dm")
            .setDescription("Configure DM welcome")
            .addBooleanOption(o => o.setName("enabled").setDescription("Enable DM welcome").setRequired(true))
            .addStringOption(o => o.setName("message").setDescription("DM message (use {user}, {server})")))
        .addSubcommand(s =>
          s.setName("image")
            .setDescription("Configure welcome image")
            .addBooleanOption(o => o.setName("enabled").setDescription("Enable welcome images").setRequired(true))
            .addAttachmentOption(o => o.setName("background").setDescription("Background image (PNG/JPG)"))
            .addStringOption(o => o.setName("welcome_text").setDescription("Welcome text (use {server})"))
            .addStringOption(o => o.setName("username_text").setDescription("Username text (use {user})"))
            .addStringOption(o => o.setName("avatar_border").setDescription("Avatar border color (hex)"))
            .addStringOption(o => o.setName("text_color").setDescription("Text color (hex)"))
            .addStringOption(o => o.setName("text_outline").setDescription("Text outline color (hex)"))
            .addBooleanOption(o => o.setName("show_count").setDescription("Show member count"))
            .addIntegerOption(o => o.setName("avatar_size").setDescription("Avatar size (32-512)").setMinValue(32).setMaxValue(512)))
        .addSubcommand(s => s.setName("preview").setDescription("Preview welcome message"))
        .addSubcommand(s => s.setName("preview-image").setDescription("Preview welcome image"))
        .addSubcommand(s => s.setName("test").setDescription("Test welcome (simulate join)")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "welcome");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sc = configManager.getServerConfig(interaction.guildId);
        sc.modules = sc.modules || {};
        sc.modules.welcome = sc.modules.welcome || { config: {} };
        const c = sc.modules.welcome.config;
        const sub = interaction.options.getSubcommand();

        if (sub === "autorole") {
          const role = interaction.options.getRole("role");
          c.autorole_id = role?.id || null;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: role ? `✅ Auto-role set to @${role.name}` : "✅ Auto-role disabled", ephemeral: true });
        }

        if (sub === "leave") {
          const ch = interaction.options.getChannel("channel");
          if (ch) c.leave_channel_id = ch.id;
          if (interaction.options.getString("message")) c.leave_message = interaction.options.getString("message");
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "✅ Leave message configured", ephemeral: true });
        }

        if (sub === "dm") {
          c.dm_enabled = interaction.options.getBoolean("enabled");
          if (interaction.options.getString("message")) c.dm_message = interaction.options.getString("message");
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: `✅ DM welcome ${c.dm_enabled ? "enabled" : "disabled"}`, ephemeral: true });
        }

        if (sub === "image") {
          c.image_enabled = interaction.options.getBoolean("enabled");
          const bg = interaction.options.getAttachment("background");
          if (bg) {
            const validTypes = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
            if (!validTypes.includes(bg.contentType)) {
              return interaction.reply({ content: "❌ Invalid image format. Use PNG, JPG, or WebP", ephemeral: true });
            }
            if (bg.size > 5 * 1024 * 1024) {
              return interaction.reply({ content: "❌ Image too large. Max 5MB", ephemeral: true });
            }
            c.image_background = bg.url;
          }
          if (interaction.options.getString("welcome_text")) c.image_welcome_text = interaction.options.getString("welcome_text");
          if (interaction.options.getString("username_text")) c.image_username_text = interaction.options.getString("username_text");
          if (interaction.options.getString("avatar_border")) c.image_avatar_border = interaction.options.getString("avatar_border");
          if (interaction.options.getString("text_color")) c.image_text_color = interaction.options.getString("text_color");
          if (interaction.options.getString("text_outline")) c.image_text_outline = interaction.options.getString("text_outline");
          if (interaction.options.getBoolean("show_count") !== null) c.image_member_count = interaction.options.getBoolean("show_count");
          if (interaction.options.getInteger("avatar_size")) c.image_avatar_size = interaction.options.getInteger("avatar_size");
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "✅ Welcome image configured", ephemeral: true });
        }

        if (sub === "preview") {
          const text = (c.message || "Welcome {user} to **{server}**!")
            .replace("{user}", interaction.user.toString())
            .replace("{server}", interaction.guild.name)
            .replace("{count}", interaction.guild.memberCount.toLocaleString());
          const embed = new EmbedBuilder().setDescription(text).setColor(0x57F287).setThumbnail(interaction.user.displayAvatarURL());
          return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        if (sub === "preview-image") {
          await interaction.deferReply({ ephemeral: true });
          try {
            const buffer = await generateWelcomeImage(interaction.guild, interaction.user, c);
            const attachment = new AttachmentBuilder(buffer, { name: "welcome.png" });
            return interaction.editReply({ files: [attachment] });
          } catch (e) {
            return interaction.editReply({ content: `❌ Error: ${e.message}` });
          }
        }

        if (sub === "test") {
          await handleMemberJoin(interaction.guild, interaction.user);
          return interaction.reply({ content: "✅ Welcome test sent", ephemeral: true });
        }

        const ch = interaction.options.getChannel("channel");
        c.channel_id = ch.id;
        c.message = interaction.options.getString("message") || "Welcome {user} to **{server}**!";
        configManager.saveServerConfig(interaction.guildId, sc);
        return interaction.reply({ content: "✅ Welcome configured", ephemeral: true });
      },
    },
  ];
}

async function generateWelcomeImage(guild, user, config) {
  const canvas = createCanvas(1024, 512);
  const ctx = canvas.getContext("2d");

  if (config.image_background) {
    try {
      const bg = await loadImage(config.image_background);
      ctx.drawImage(bg, 0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    } catch {
      ctx.fillStyle = "#2C2F33";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  } else {
    const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    gradient.addColorStop(0, "#2C2F33");
    gradient.addColorStop(1, "#23272A");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  const avatarSize = Math.min(config.image_avatar_size || 128, 256);
  const avatarX = canvas.width / 2 + (config.image_avatar_x || 0);
  const avatarY = canvas.height / 2 + (config.image_avatar_y || 0) - 50;

  try {
    const avatar = await loadImage(user.displayAvatarURL({ extension: "png", size: 512 }));
    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatar, avatarX - avatarSize / 2, avatarY - avatarSize / 2, avatarSize, avatarSize);
    ctx.restore();

    ctx.strokeStyle = config.image_avatar_border || "#5865F2";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarSize / 2 + 2, 0, Math.PI * 2);
    ctx.stroke();
  } catch {
    ctx.fillStyle = "#72767D";
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarSize / 2, 0, Math.PI * 2);
    ctx.fill();
  }

  const textColor = config.image_text_color || "#FFFFFF";
  const outlineColor = config.image_text_outline || "#000000";

  function drawTextWithOutline(text, x, y, font, color, outline) {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 3;
    ctx.textAlign = "center";
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  }

  const welcomeText = (config.image_welcome_text || "Welcome to {server}!")
    .replace("{server}", guild.name)
    .replace("{user}", user.username);

  drawTextWithOutline(welcomeText, canvas.width / 2, avatarY + avatarSize / 2 + 60, "bold 48px sans-serif", textColor, outlineColor);

  const usernameText = (config.image_username_text || "{user}")
    .replace("{user}", user.username)
    .replace("{server}", guild.name);

  drawTextWithOutline(usernameText, canvas.width / 2, avatarY + avatarSize / 2 + 130, "32px sans-serif", textColor, outlineColor);

  if (config.image_member_count !== false) {
    const countText = `Member #${guild.memberCount.toLocaleString()}`;
    drawTextWithOutline(countText, canvas.width / 2, avatarY + avatarSize / 2 + 190, "24px sans-serif", textColor, outlineColor);
  }

  return canvas.toBuffer("image/png");
}

async function sendWelcomeDM(member, config) {
  if (!config.dm_enabled || !config.dm_message) return;
  try {
    const text = config.dm_message
      .replace("{user}", member.toString())
      .replace("{server}", member.guild.name);
    await member.send(text).catch(() => {});
  } catch {}
}

async function handleMemberJoin(guild, member) {
  const g = moduleGuard(guild.id, "welcome");
  if (!g.ok) return;

  const cfg = { ...WELCOME_DEFAULTS, ...configManager.getModuleConfig(guild.id, "welcome") };

  if (cfg.channel_id) {
    const ch = guild.channels.cache.get(cfg.channel_id);
    if (ch?.isTextBased()) {
      if (cfg.image_enabled && cfg.image_background) {
        try {
          const buffer = await generateWelcomeImage(guild, member.user, cfg);
          const attachment = new AttachmentBuilder(buffer, { name: "welcome.png" });
          await ch.send({ files: [attachment] }).catch(() => {});
        } catch (e) {
          const text = cfg.message.replace("{user}", member.toString()).replace("{server}", guild.name).replace("{count}", guild.memberCount.toLocaleString());
          const embed = new EmbedBuilder().setDescription(text).setColor(0x57F287).setThumbnail(member.user.displayAvatarURL());
          await ch.send({ embeds: [embed] }).catch(() => {});
        }
      } else {
        const text = cfg.message.replace("{user}", member.toString()).replace("{server}", guild.name).replace("{count}", guild.memberCount.toLocaleString());
        const embed = new EmbedBuilder().setDescription(text).setColor(0x57F287).setThumbnail(member.user.displayAvatarURL());
        await ch.send({ embeds: [embed] }).catch(() => {});
      }
    }

    await sendWelcomeDM(member, cfg);

    if (cfg.autorole_id) {
      const role = guild.roles.cache.get(cfg.autorole_id);
      if (role && guild.members.me.roles.position > role.position) {
        await member.roles.add(role).catch(() => {});
      }
    }
}

function registerEvents(client) {
  client.on("guildMemberAdd", async (member) => {
    await handleMemberJoin(member.guild, member);
  });

  client.on("guildMemberRemove", async (member) => {
    const g = moduleGuard(member.guild.id, "welcome");
    if (!g.ok) return;
    const cfg = configManager.getModuleConfig(member.guild.id, "welcome");
    const ch = member.guild.channels.cache.get(cfg.leave_channel_id || cfg.channel_id);
    if (!ch?.isTextBased()) return;
    const text = (cfg.leave_message || "{user} left **{server}**.")
      .replace("{user}", member.user?.tag || "Someone")
      .replace("{server}", member.guild.name);
    ch.send(text).catch(() => {});
  });
}

module.exports = { id: "welcome", getSlashCommands, registerEvents };