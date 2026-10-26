const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle, AttachmentBuilder } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_CUSTOM_COMMANDS = "custom_commands";
const DB_AUTO_RESPONDER = "auto_responder";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_CUSTOM_COMMANDS} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        response TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'text',
        embed_data TEXT,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        uses INTEGER NOT NULL DEFAULT 0,
        UNIQUE(guild_id, name)
      );
      CREATE INDEX IF NOT EXISTS idx_cc_guild ON ${DB_CUSTOM_COMMANDS} (guild_id);

      CREATE TABLE IF NOT EXISTS ${DB_AUTO_RESPONDER} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        trigger_type TEXT NOT NULL,
        trigger_value TEXT NOT NULL,
        response TEXT NOT NULL,
        response_type TEXT NOT NULL DEFAULT 'text',
        embed_data TEXT,
        case_sensitive INTEGER NOT NULL DEFAULT 0,
        exact_match INTEGER NOT NULL DEFAULT 0,
        delete_trigger INTEGER NOT NULL DEFAULT 0,
        cooldown INTEGER NOT NULL DEFAULT 0,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        uses INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_ar_guild ON ${DB_AUTO_RESPONDER} (guild_id);
    `);
  } catch (e) {
    logger.error("Failed to init customcommands database", { err: e.message });
  }
}

const VARIABLES = {
  "{user}": (msg) => msg.author.toString(),
  "{user.name}": (msg) => msg.author.username,
  "{user.tag}": (msg) => msg.author.tag,
  "{user.id}": (msg) => msg.author.id,
  "{user.avatar}": (msg) => msg.author.displayAvatarURL({ size: 256 }),
  "{server}": (msg) => msg.guild.name,
  "{server.id}": (msg) => msg.guild.id,
  "{server.icon}": (msg) => msg.guild.iconURL({ size: 256 }) || "",
  "{server.membercount}": (msg) => msg.guild.memberCount.toLocaleString(),
  "{channel}": (msg) => `<#${msg.channel.id}>`,
  "{channel.id}": (msg) => msg.channel.id,
  "{channel.name}": (msg) => msg.channel.name,
  "{random.user}": (msg) => msg.guild.members.cache.random()?.user?.toString() || "someone",
  "{random.number}": () => Math.floor(Math.random() * 1000).toString(),
  "{date}": () => new Date().toLocaleDateString(),
  "{time}": () => new Date().toLocaleTimeString(),
};

function replaceVariables(text, msg) {
  let result = text;
  for (const [key, fn] of Object.entries(VARIABLES)) {
    result = result.replace(new RegExp(key.replace(/[{}]/g, "\\$&"), "g"), fn(msg));
  }
  return result;
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("customcommand")
        .setDescription("Custom commands & auto-responder")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommandGroup(g =>
          g.setName("command")
            .setDescription("Manage custom commands")
            .addSubcommand(s =>
              s.setName("create")
                .setDescription("Create a custom command")
                .addStringOption(o => o.setName("name").setDescription("Command name (no spaces)").setRequired(true))
                .addStringOption(o => o.setName("type").setDescription("Response type").setRequired(true).addChoices(
                  { name: "Text", value: "text" },
                  { name: "Embed", value: "embed" },
                  { name: "Random (multiple responses)", value: "random" }
                ))
                .addStringOption(o => o.setName("response").setDescription("Response text (use {user}, {server}, etc.)").setRequired(true))
                .addStringOption(o => o.setName("title").setDescription("Embed title"))
                .addStringOption(o => o.setName("description").setDescription("Embed description"))
                .addStringOption(o => o.setName("color").setDescription("Embed color (hex)"))
                .addStringOption(o => o.setName("image").setDescription("Embed image URL"))
                .addStringOption(o => o.setName("thumbnail").setDescription("Embed thumbnail URL"))
                .addStringOption(o => o.setName("footer").setDescription("Embed footer text"))
                .addStringOption(o => o.setName("author").setDescription("Embed author name"))
                .addStringOption(o => o.setName("author_icon").setDescription("Embed author icon URL"))
                .addStringOption(o => o.setName("url").setDescription("Embed URL"))
                .addAttachmentOption(o => o.setName("file").setDescription("File attachment")))
            .addSubcommand(s =>
              s.setName("edit")
                .setDescription("Edit a custom command")
                .addStringOption(o => o.setName("name").setDescription("Command name").setRequired(true))
                .addStringOption(o => o.setName("response").setDescription("New response"))
                .addStringOption(o => o.setName("title").setDescription("New embed title"))
                .addStringOption(o => o.setName("description").setDescription("New embed description"))
                .addStringOption(o => o.setName("color").setDescription("New embed color"))
                .addStringOption(o => o.setName("image").setDescription("New embed image"))
                .addStringOption(o => o.setName("thumbnail").setDescription("New embed thumbnail")))
            .addSubcommand(s =>
              s.setName("delete")
                .setDescription("Delete a custom command")
                .addStringOption(o => o.setName("name").setDescription("Command name").setRequired(true)))
            .addSubcommand(s =>
              s.setName("list")
                .setDescription("List all custom commands")
                .addIntegerOption(o => o.setName("page").setDescription("Page").setMinValue(1)))
            .addSubcommand(s =>
              s.setName("info")
                .setDescription("Show command info")
                .addStringOption(o => o.setName("name").setDescription("Command name").setRequired(true))))
        .addSubcommandGroup(g =>
          g.setName("autoresponder")
            .setDescription("Manage auto-responder")
            .addSubcommand(s =>
              s.setName("create")
                .setDescription("Create an auto-responder")
                .addStringOption(o => o.setName("name").setDescription("Name for this responder").setRequired(true))
                .addStringOption(o => o.setName("trigger_type").setDescription("Trigger type").setRequired(true).addChoices(
                  { name: "Exact Match", value: "exact" },
                  { name: "Contains", value: "contains" },
                  { name: "Starts With", value: "starts_with" },
                  { name: "Ends With", value: "ends_with" },
                  { name: "Regex", value: "regex" }
                ))
                .addStringOption(o => o.setName("trigger").setDescription("Trigger text/pattern").setRequired(true))
                .addStringOption(o => o.setName("response").setDescription("Response text").setRequired(true))
                .addStringOption(o => o.setName("type").setDescription("Response type").addChoices(
                  { name: "Text", value: "text" },
                  { name: "Embed", value: "embed" },
                  { name: "Reply", value: "reply" },
                  { name: "DM", value: "dm" }
                ))
                .addBooleanOption(o => o.setName("case_sensitive").setDescription("Case sensitive"))
                .addBooleanOption(o => o.setName("exact_match").setDescription("Exact match only"))
                .addBooleanOption(o => o.setName("delete_trigger").setDescription("Delete triggering message"))
                .addIntegerOption(o => o.setName("cooldown").setDescription("Cooldown in seconds").setMinValue(0).setMaxValue(3600))
                .addStringOption(o => o.setName("title").setDescription("Embed title"))
                .addStringOption(o => o.setName("description").setDescription("Embed description"))
                .addStringOption(o => o.setName("color").setDescription("Embed color"))
                .addStringOption(o => o.setName("image").setDescription("Embed image"))
                .addChannelOption(o => o.setName("channel").setDescription("Limit to channel"))
                .addRoleOption(o => o.setName("required_role").setDescription("Require role to trigger")))
            .addSubcommand(s =>
              s.setName("edit")
                .setDescription("Edit an auto-responder")
                .addIntegerOption(o => o.setName("id").setDescription("Responder ID").setRequired(true))
                .addStringOption(o => o.setName("name").setDescription("New name"))
                .addStringOption(o => o.setName("trigger").setDescription("New trigger"))
                .addStringOption(o => o.setName("response").setDescription("New response"))
                .addBooleanOption(o => o.setName("enabled").setDescription("Enable/disable")))
            .addSubcommand(s =>
              s.setName("delete")
                .setDescription("Delete an auto-responder")
                .addIntegerOption(o => o.setName("id").setDescription("Responder ID").setRequired(true)))
            .addSubcommand(s =>
              s.setName("list")
                .setDescription("List all auto-responders"))
            .addSubcommand(s =>
              s.setName("toggle")
                .setDescription("Toggle auto-responder")
                .addIntegerOption(o => o.setName("id").setDescription("Responder ID").setRequired(true))
                .addBooleanOption(o => o.setName("enabled").setDescription("Enable/disable").setRequired(true)))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "customcommands");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: "❌ Need Manage Server permission", ephemeral: true });
        }

        const subGroup = interaction.options.getSubcommandGroup();
        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (subGroup === "command") {
            if (sub === "create") {
              const name = interaction.options.getString("name").toLowerCase().replace(/\s/g, "");
              const type = interaction.options.getString("type");
              const response = interaction.options.getString("response");
              const title = interaction.options.getString("title");
              const description = interaction.options.getString("description");
              const color = interaction.options.getString("color") || "#5865F2";
              const image = interaction.options.getString("image");
              const thumbnail = interaction.options.getString("thumbnail");
              const footer = interaction.options.getString("footer");
              const author = interaction.options.getString("author");
              const authorIcon = interaction.options.getString("author_icon");
              const url = interaction.options.getString("url");
              const file = interaction.options.getAttachment("file");

              if (!/^[a-z0-9_-]+$/.test(name)) {
                return interaction.reply({ content: "❌ Name must be alphanumeric with underscores/hyphens only", ephemeral: true });
              }

              const embedData = type === "embed" ? JSON.stringify({
                title, description, color, image, thumbnail, footer, author, authorIcon, url,
              }) : null;

              let responseData = response;
              if (type === "random") {
                responseData = JSON.stringify(response.split("|").map(r => r.trim()));
              }

              getDb().prepare(`
                INSERT OR REPLACE INTO ${DB_CUSTOM_COMMANDS} (guild_id, name, response, type, embed_data, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
              `).run(guildId, name, responseData, type, embedData, interaction.user.id, Date.now());

              return interaction.reply({ content: `✅ Custom command \`${name}\` created (${type})`, ephemeral: true });
            }

            if (sub === "edit") {
              const name = interaction.options.getString("name").toLowerCase();
              const cmd = getDb().prepare(`SELECT * FROM ${DB_CUSTOM_COMMANDS} WHERE guild_id = ? AND name = ?`).get(guildId, name);
              if (!cmd) return interaction.reply({ content: "❌ Command not found", ephemeral: true });

              const response = interaction.options.getString("response");
              const title = interaction.options.getString("title");
              const description = interaction.options.getString("description");
              const color = interaction.options.getString("color");
              const image = interaction.options.getString("image");
              const thumbnail = interaction.options.getString("thumbnail");

              const embedData = cmd.type === "embed" ? JSON.parse(cmd.embed_data || "{}") : null;
              if (embedData) {
                if (title) embedData.title = title;
                if (description) embedData.description = description;
                if (color) embedData.color = color;
                if (image) embedData.image = image;
                if (thumbnail) embedData.thumbnail = thumbnail;
              }

              getDb().prepare(`UPDATE ${DB_CUSTOM_COMMANDS} SET response = ?, embed_data = ? WHERE guild_id = ? AND name = ?`).run(
                response || cmd.response,
                embedData ? JSON.stringify(embedData) : null,
                guildId, name
              );
              return interaction.reply({ content: `✅ Updated \`${name}\``, ephemeral: true });
            }

            if (sub === "delete") {
              const name = interaction.options.getString("name").toLowerCase();
              getDb().prepare(`DELETE FROM ${DB_CUSTOM_COMMANDS} WHERE guild_id = ? AND name = ?`).run(guildId, name);
              return interaction.reply({ content: `✅ Deleted \`${name}\``, ephemeral: true });
            }

            if (sub === "list") {
              const page = interaction.options.getInteger("page") || 1;
              const limit = 20;
              const offset = (page - 1) * limit;
              const rows = getDb().prepare(`SELECT name, type, uses FROM ${DB_CUSTOM_COMMANDS} WHERE guild_id = ? ORDER BY uses DESC LIMIT ? OFFSET ?`).all(guildId, limit, offset);
              if (!rows.length) return interaction.reply({ content: "No custom commands", ephemeral: true });

              const lines = rows.map((r, i) => `${offset + i + 1}. \`${r.name}\` (${r.type}) - ${r.uses} uses`);
              const embed = new EmbedBuilder()
                .setTitle("Custom Commands")
                .setDescription(lines.join("\n"))
                .setColor("#5865F2")
                .setFooter({ text: `Page ${page}` });
              return interaction.reply({ embeds: [embed], ephemeral: true });
            }

            if (sub === "info") {
              const name = interaction.options.getString("name").toLowerCase();
              const cmd = getDb().prepare(`SELECT * FROM ${DB_CUSTOM_COMMANDS} WHERE guild_id = ? AND name = ?`).get(guildId, name);
              if (!cmd) return interaction.reply({ content: "❌ Not found", ephemeral: true });

              const embed = new EmbedBuilder()
                .setTitle(`Custom Command: ${cmd.name}`)
                .setColor("#5865F2")
                .addFields(
                  { name: "Type", value: cmd.type, inline: true },
                  { name: "Uses", value: cmd.uses.toString(), inline: true },
                  { name: "Created by", value: `<@${cmd.created_by}>`, inline: true },
                  { name: "Created", value: `<t:${Math.floor(cmd.created_at / 1000)}:R>`, inline: true },
                );
              if (cmd.type === "embed") {
                const data = JSON.parse(cmd.embed_data || "{}");
                if (data.title) embed.addFields({ name: "Title", value: data.title, inline: true });
                if (data.description) embed.addFields({ name: "Description", value: data.description, inline: false });
              } else if (cmd.type === "random") {
                const responses = JSON.parse(cmd.response);
                embed.addFields({ name: "Responses", value: responses.map((r, i) => `${i + 1}. ${r}`).join("\n"), inline: false });
              } else {
                embed.addFields({ name: "Response", value: cmd.response.substring(0, 1000), inline: false });
              }
              return interaction.reply({ embeds: [embed], ephemeral: true });
            }
          }

          if (subGroup === "autoresponder") {
            if (sub === "create") {
              const name = interaction.options.getString("name");
              const triggerType = interaction.options.getString("trigger_type");
              const trigger = interaction.options.getString("trigger");
              const response = interaction.options.getString("response");
              const type = interaction.options.getString("type") || "text";
              const caseSensitive = interaction.options.getBoolean("case_sensitive") || false;
              const exactMatch = interaction.options.getBoolean("exact_match") || false;
              const deleteTrigger = interaction.options.getBoolean("delete_trigger") || false;
              const cooldown = interaction.options.getInteger("cooldown") || 0;
              const title = interaction.options.getString("title");
              const description = interaction.options.getString("description");
              const color = interaction.options.getString("color") || "#5865F2";
              const image = interaction.options.getString("image");
              const channel = interaction.options.getChannel("channel");
              const requiredRole = interaction.options.getRole("required_role");

              const embedData = type === "embed" ? JSON.stringify({
                title, description, color, image,
              }) : null;

              getDb().prepare(`
                INSERT INTO ${DB_AUTO_RESPONDER} (guild_id, name, trigger_type, trigger_value, response, response_type, embed_data, case_sensitive, exact_match, delete_trigger, cooldown, enabled, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
              `).run(guildId, name, triggerType, trigger, response, type, embedData, caseSensitive ? 1 : 0, exactMatch ? 1 : 0, deleteTrigger ? 1 : 0, cooldown, interaction.user.id, Date.now());

              return interaction.reply({ content: `✅ Auto-responder "${name}" created (${triggerType})`, ephemeral: true });
            }

            if (sub === "edit") {
              const id = interaction.options.getInteger("id");
              const ar = getDb().prepare(`SELECT * FROM ${DB_AUTO_RESPONDER} WHERE id = ? AND guild_id = ?`).get(id, guildId);
              if (!ar) return interaction.reply({ content: "❌ Not found", ephemeral: true });

              const name = interaction.options.getString("name");
              const trigger = interaction.options.getString("trigger");
              const response = interaction.options.getString("response");
              const enabled = interaction.options.getBoolean("enabled");

              getDb().prepare(`
                UPDATE ${DB_AUTO_RESPONDER}
                SET name = ?, trigger_value = ?, response = ?, enabled = ?
                WHERE id = ? AND guild_id = ?
              `).run(
                name || ar.name,
                trigger || ar.trigger_value,
                response || ar.response,
                enabled !== null ? (enabled ? 1 : 0) : ar.enabled,
                id, guildId
              );
              return interaction.reply({ content: `✅ Updated responder #${id}`, ephemeral: true });
            }

            if (sub === "delete") {
              const id = interaction.options.getInteger("id");
              getDb().prepare(`DELETE FROM ${DB_AUTO_RESPONDER} WHERE id = ? AND guild_id = ?`).run(id, guildId);
              return interaction.reply({ content: `✅ Deleted responder #${id}`, ephemeral: true });
            }

            if (sub === "toggle") {
              const id = interaction.options.getInteger("id");
              const enabled = interaction.options.getBoolean("enabled");
              getDb().prepare(`UPDATE ${DB_AUTO_RESPONDER} SET enabled = ? WHERE id = ? AND guild_id = ?`).run(enabled ? 1 : 0, id, guildId);
              return interaction.reply({ content: `✅ Responder #${id} ${enabled ? "enabled" : "disabled"}`, ephemeral: true });
            }

            if (sub === "list") {
              const rows = getDb().prepare(`SELECT * FROM ${DB_AUTO_RESPONDER} WHERE guild_id = ? ORDER BY created_at DESC`).all(guildId);
              if (!rows.length) return interaction.reply({ content: "No auto-responders", ephemeral: true });

              const lines = rows.map(r => {
                const status = r.enabled ? "🟢" : "🔴";
                const triggerPreview = r.trigger_value.length > 30 ? r.trigger_value.substring(0, 30) + "..." : r.trigger_value;
                return `${status} \`#${r.id}\` ${r.name} [${r.trigger_type}] "${triggerPreview}" - ${r.uses} uses`;
              });
              return interaction.reply({ content: lines.join("\n"), ephemeral: true });
            }
          }
        } catch (e) {
          logger.error("Custom command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

async function runCustomCommand(msg, name) {
  const cmd = getDb().prepare(`SELECT * FROM ${DB_CUSTOM_COMMANDS} WHERE guild_id = ? AND name = ?`).get(msg.guild.id, name);
  if (!cmd) return false;

  getDb().prepare(`UPDATE ${DB_CUSTOM_COMMANDS} SET uses = uses + 1 WHERE id = ?`).run(cmd.id);

  const response = replaceVariables(cmd.response, msg);

  try {
    if (cmd.type === "embed") {
      const data = JSON.parse(cmd.embed_data || "{}");
      const embed = new EmbedBuilder()
        .setTitle(replaceVariables(data.title || "", msg))
        .setDescription(replaceVariables(data.description || "", msg))
        .setColor(data.color || "#5865F2")
        .setURL(data.url || null);
      if (data.image) embed.setImage(data.image);
      if (data.thumbnail) embed.setThumbnail(data.thumbnail);
      if (data.footer) embed.setFooter({ text: replaceVariables(data.footer, msg) });
      if (data.author) embed.setAuthor({ name: replaceVariables(data.author, msg), iconURL: data.authorIcon || null });
      await msg.reply({ embeds: [embed] }).catch(() => {});
    } else if (cmd.type === "random") {
      const responses = JSON.parse(cmd.response);
      const randomResponse = replaceVariables(responses[Math.floor(Math.random() * responses.length)], msg);
      await msg.reply(randomResponse).catch(() => {});
    } else {
      await msg.reply(response).catch(() => {});
    }
  } catch (e) {
    logger.error("Custom command execution error", { err: e.message });
  }
  return true;
}

async function checkAutoResponder(msg) {
  if (msg.author.bot || msg.webhookId) return;

  const guildId = msg.guild.id;
  const responders = getDb().prepare(`SELECT * FROM ${DB_AUTO_RESPONDER} WHERE guild_id = ? AND enabled = 1`).all(guildId);
  if (!responders.length) return;

  for (const ar of responders) {
    if (ar.channel_id && ar.channel_id !== msg.channel.id) continue;
    if (ar.required_role && !msg.member?.roles.cache.has(ar.required_role)) continue;

    let matched = false;
    let trigger = ar.case_sensitive ? ar.trigger_value : ar.trigger_value.toLowerCase();
    let content = ar.case_sensitive ? msg.content : msg.content.toLowerCase();

    switch (ar.trigger_type) {
      case "exact":
        matched = content === trigger;
        break;
      case "contains":
        matched = content.includes(trigger);
        break;
      case "starts_with":
        matched = content.startsWith(trigger);
        break;
      case "ends_with":
        matched = content.endsWith(trigger);
        break;
      case "regex":
        try {
          const flags = ar.case_sensitive ? "" : "i";
          matched = new RegExp(trigger, flags).test(msg.content);
        } catch {}
        break;
    }

    if (!matched) continue;

    if (ar.cooldown > 0) {
      const key = `ar_${guildId}_${ar.id}_${msg.author.id}`;
      const lastUsed = global[key] || 0;
      if (Date.now() - lastUsed < ar.cooldown * 1000) continue;
      global[key] = Date.now();
    }

    getDb().prepare(`UPDATE ${DB_AUTO_RESPONDER} SET uses = uses + 1 WHERE id = ?`).run(ar.id);

    const response = replaceVariables(ar.response, msg);

    try {
      if (ar.delete_trigger) await msg.delete().catch(() => {});

      if (ar.response_type === "embed") {
        const data = JSON.parse(ar.embed_data || "{}");
        const embed = new EmbedBuilder()
          .setTitle(replaceVariables(data.title || "", msg))
          .setDescription(replaceVariables(data.description || "", msg))
          .setColor(data.color || "#5865F2")
          .setImage(data.image || null);
        if (ar.response_type === "dm") {
          await msg.author.send({ embeds: [embed] }).catch(() => {});
        } else if (ar.response_type === "reply") {
          await msg.reply({ embeds: [embed] }).catch(() => {});
        } else {
          await msg.channel.send({ embeds: [embed] }).catch(() => {});
        }
      } else {
        if (ar.response_type === "dm") {
          await msg.author.send(response).catch(() => {});
        } else if (ar.response_type === "reply") {
          await msg.reply(response).catch(() => {});
        } else {
          await msg.channel.send(response).catch(() => {});
        }
      }
    } catch (e) {
      logger.error("Auto-responder error", { err: e.message });
    }
  }
}

function registerEvents(client) {
  initDatabase();

  client.on("messageCreate", async (msg) => {
    if (!msg.guild || msg.author.bot || msg.webhookId) return;

    const g = moduleGuard(msg.guild.id, "customcommands");
    if (!g.ok) return;

    await checkAutoResponder(msg);
  });
}

module.exports = { id: "customcommands", getSlashCommands, registerEvents, initDatabase, runCustomCommand };