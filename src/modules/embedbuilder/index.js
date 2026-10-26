const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, AttachmentBuilder } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_TABLE = "embed_templates";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        data TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        uses INTEGER NOT NULL DEFAULT 0,
        UNIQUE(guild_id, name)
      );
      CREATE INDEX IF NOT EXISTS idx_emb_guild ON ${DB_TABLE} (guild_id);
    `);
  } catch (e) {
    logger.error("Failed to init embed builder database", { err: e.message });
  }
}

const EMBED_FIELDS = [
  "title", "description", "url", "color", "timestamp",
  "author.name", "author.icon_url", "author.url",
  "thumbnail.url",
  "image.url",
  "footer.text", "footer.icon_url",
];

function parseEmbedData(data) {
  const embed = new EmbedBuilder();
  if (data.title) embed.setTitle(data.title);
  if (data.description) embed.setDescription(data.description);
  if (data.url) embed.setURL(data.url);
  if (data.color) embed.setColor(data.color);
  if (data.timestamp) embed.setTimestamp(data.timestamp === "now" ? Date.now() : new Date(data.timestamp).getTime());
  if (data.author?.name) embed.setAuthor({ name: data.author.name, iconURL: data.author.icon_url, url: data.author.url });
  if (data.thumbnail?.url) embed.setThumbnail(data.thumbnail.url);
  if (data.image?.url) embed.setImage(data.image.url);
  if (data.footer?.text) embed.setFooter({ text: data.footer.text, iconURL: data.footer.icon_url });
  if (data.fields?.length) {
    embed.addFields(data.fields.map(f => ({
      name: f.name,
      value: f.value,
      inline: f.inline || false,
    })));
  }
  return embed;
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("embed")
        .setDescription("Embed builder & templates")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addSubcommandGroup(g =>
          g.setName("builder")
            .setDescription("Interactive embed builder")
            .addSubcommand(s =>
              s.setName("create")
                .setDescription("Start building an embed")
                .addStringOption(o => o.setName("template").setDescription("Load from template")))
            .addSubcommand(s =>
              s.setName("edit")
                .setDescription("Edit existing embed")
                .addStringOption(o => o.setName("message_id").setDescription("Message ID").setRequired(true))
                .addChannelOption(o => o.setName("channel").setDescription("Channel")))
            .addSubcommand(s =>
              s.setName("preview")
                .setDescription("Preview embed from JSON")
                .addStringOption(o => o.setName("json").setDescription("Embed JSON").setRequired(true))))
        .addSubcommandGroup(g =>
          g.setName("template")
            .setDescription("Manage saved templates")
            .addSubcommand(s =>
              s.setName("save")
                .setDescription("Save current embed as template")
                .addStringOption(o => o.setName("name").setDescription("Template name").setRequired(true))
                .addStringOption(o => o.setName("message_id").setDescription("Message ID to save"))
                .addChannelOption(o => o.setName("channel").setDescription("Channel of message")))
            .addSubcommand(s =>
              s.setName("load")
                .setDescription("Load a template")
                .addStringOption(o => o.setName("name").setDescription("Template name").setRequired(true))
                .addChannelOption(o => o.setName("channel").setDescription("Channel to send to")))
            .addSubcommand(s =>
              s.setName("delete")
                .setDescription("Delete a template")
                .addStringOption(o => o.setName("name").setDescription("Template name").setRequired(true)))
            .addSubcommand(s =>
              s.setName("list")
                .setDescription("List saved templates"))
            .addSubcommand(s =>
              s.setName("info")
                .setDescription("Show template info")
                .addStringOption(o => o.setName("name").setDescription("Template name").setRequired(true))))
        .addSubcommand(s =>
          s.setName("send")
            .setDescription("Send an embed")
            .addStringOption(o => o.setName("json").setDescription("Embed JSON").setRequired(true))
            .addChannelOption(o => o.setName("channel").setDescription("Target channel").setRequired(true).addChannelTypes(ChannelType.GuildText))
            .addBooleanOption(o => o.setName("ping").setDescription("Ping @everyone/@here")))
        .addSubcommand(s =>
          s.setName("json")
            .setDescription("Get embed JSON from message")
            .addStringOption(o => o.setName("message_id").setDescription("Message ID").setRequired(true))
            .addChannelOption(o => o.setName("channel").setDescription("Channel"))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "embedbuilder");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const subGroup = interaction.options.getSubcommandGroup();
        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (subGroup === "builder") {
            if (sub === "create") {
              const templateName = interaction.options.getString("template");
              let embedData = getDefaultEmbed();

              if (templateName) {
                const template = getDb().prepare(`SELECT data FROM ${DB_TABLE} WHERE guild_id = ? AND name = ?`).get(guildId, templateName);
                if (template) embedData = JSON.parse(template.data);
              }

              const embed = parseEmbedData(embedData);
              const components = getBuilderComponents(embedData);
              return interaction.reply({ embeds: [embed], components, ephemeral: true });
            }

            if (sub === "edit") {
              const msgId = interaction.options.getString("message_id");
              const channel = interaction.options.getChannel("channel") || interaction.channel;
              const msg = await channel.messages.fetch(msgId).catch(() => null);
              if (!msg || !msg.embeds.length) return interaction.reply({ content: "❌ No embed found", ephemeral: true });

              const embedData = embedToJson(msg.embeds[0]);
              const embed = parseEmbedData(embedData);
              const components = getBuilderComponents(embedData);
              return interaction.reply({ embeds: [embed], components, ephemeral: true });
            }

            if (sub === "preview") {
              const json = interaction.options.getString("json");
              let embedData;
              try {
                embedData = JSON.parse(json);
              } catch {
                return interaction.reply({ content: "❌ Invalid JSON", ephemeral: true });
              }
              const embed = parseEmbedData(embedData);
              return interaction.reply({ embeds: [embed], ephemeral: true });
            }
          }

          if (subGroup === "template") {
            if (sub === "save") {
              const name = interaction.options.getString("name").toLowerCase();
              const msgId = interaction.options.getString("message_id");
              const channel = interaction.options.getChannel("channel") || interaction.channel;

              let embedData;
              if (msgId) {
                const msg = await channel.messages.fetch(msgId).catch(() => null);
                if (!msg || !msg.embeds.length) return interaction.reply({ content: "❌ No embed found", ephemeral: true });
                embedData = embedToJson(msg.embeds[0]);
              } else if (interaction.message.embeds.length) {
                embedData = embedToJson(interaction.message.embeds[0]);
              } else {
                return interaction.reply({ content: "❌ No embed to save", ephemeral: true });
              }

              getDb().prepare(`
                INSERT OR REPLACE INTO ${DB_TABLE} (guild_id, name, data, created_by, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
              `).run(guildId, name, JSON.stringify(embedData), interaction.user.id, Date.now(), Date.now());

              return interaction.reply({ content: `✅ Template "${name}" saved`, ephemeral: true });
            }

            if (sub === "load") {
              const name = interaction.options.getString("name").toLowerCase();
              const channel = interaction.options.getChannel("channel") || interaction.channel;

              const template = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND name = ?`).get(guildId, name);
              if (!template) return interaction.reply({ content: "❌ Template not found", ephemeral: true });

              const embedData = JSON.parse(template.data);
              const embed = parseEmbedData(embedData);
              await channel.send({ embeds: [embed] });

              getDb().prepare(`UPDATE ${DB_TABLE} SET uses = uses + 1, updated_at = ? WHERE id = ?`).run(Date.now(), template.id);

              return interaction.reply({ content: `✅ Template "${name}" sent to ${channel}`, ephemeral: true });
            }

            if (sub === "delete") {
              const name = interaction.options.getString("name").toLowerCase();
              getDb().prepare(`DELETE FROM ${DB_TABLE} WHERE guild_id = ? AND name = ?`).run(guildId, name);
              return interaction.reply({ content: `✅ Template "${name}" deleted`, ephemeral: true });
            }

            if (sub === "list") {
              const rows = getDb().prepare(`SELECT name, uses, created_at FROM ${DB_TABLE} WHERE guild_id = ? ORDER BY uses DESC`).all(guildId);
              if (!rows.length) return interaction.reply({ content: "No templates", ephemeral: true });

              const lines = rows.map(r => `\`${r.name}\` - ${r.uses} uses - <t:${Math.floor(r.created_at / 1000)}:R>`);
              const embed = new EmbedBuilder().setTitle("Embed Templates").setDescription(lines.join("\n")).setColor("#5865F2");
              return interaction.reply({ embeds: [embed], ephemeral: true });
            }

            if (sub === "info") {
              const name = interaction.options.getString("name").toLowerCase();
              const template = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND name = ?`).get(guildId, name);
              if (!template) return interaction.reply({ content: "❌ Not found", ephemeral: true });

              const embed = new EmbedBuilder()
                .setTitle(`Template: ${template.name}`)
                .setColor("#5865F2")
                .addFields(
                  { name: "Uses", value: template.uses.toString(), inline: true },
                  { name: "Created by", value: `<@${template.created_by}>`, inline: true },
                  { name: "Created", value: `<t:${Math.floor(template.created_at / 1000)}:R>`, inline: true },
                  { name: "Updated", value: `<t:${Math.floor(template.updated_at / 1000)}:R>`, inline: true },
                );
              return interaction.reply({ embeds: [embed], ephemeral: true });
            }
          }

          if (sub === "send") {
            const json = interaction.options.getString("json");
            const channel = interaction.options.getChannel("channel");
            const ping = interaction.options.getBoolean("ping");

            let embedData;
            try {
              embedData = JSON.parse(json);
            } catch {
              return interaction.reply({ content: "❌ Invalid JSON", ephemeral: true });
            }

            const embed = parseEmbedData(embedData);
            const content = ping ? "@everyone" : undefined;

            await channel.send({ content, embeds: [embed] });
            return interaction.reply({ content: `✅ Embed sent to ${channel}`, ephemeral: true });
          }

          if (sub === "json") {
            const msgId = interaction.options.getString("message_id");
            const channel = interaction.options.getChannel("channel") || interaction.channel;
            const msg = await channel.messages.fetch(msgId).catch(() => null);
            if (!msg || !msg.embeds.length) return interaction.reply({ content: "❌ No embed found", ephemeral: true });

            const json = JSON.stringify(embedToJson(msg.embeds[0]), null, 2);
            if (json.length > 1900) {
              const file = new AttachmentBuilder(Buffer.from(json), { name: "embed.json" });
              return interaction.reply({ content: "✅ Embed JSON (file)", files: [file], ephemeral: true });
            }
            return interaction.reply({ content: `\`\`\`json\n${json}\n\`\`\``, ephemeral: true });
          }
        } catch (e) {
          logger.error("Embed builder error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

function getDefaultEmbed() {
  return {
    title: "New Embed",
    description: "Description here...",
    color: "#5865F2",
    fields: [],
  };
}

function getBuilderComponents(embedData) {
  const fields = embedData.fields || [];
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("emb_title").setLabel("Title").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("emb_description").setLabel("Description").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("emb_color").setLabel("Color").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("emb_url").setLabel("URL").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("emb_timestamp").setLabel("Timestamp").setStyle(ButtonStyle.Secondary),
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("emb_author").setLabel("Author").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("emb_thumbnail").setLabel("Thumbnail").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("emb_image").setLabel("Image").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("emb_footer").setLabel("Footer").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("emb_field_add").setLabel("Add Field").setStyle(ButtonStyle.Success),
  );

  const row3 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("emb_field_edit").setLabel("Edit Fields").setStyle(ButtonStyle.Secondary).setDisabled(fields.length === 0),
    new ButtonBuilder().setCustomId("emb_field_clear").setLabel("Clear Fields").setStyle(ButtonStyle.Danger).setDisabled(fields.length === 0),
    new ButtonBuilder().setCustomId("emb_send").setLabel("Send").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("emb_save_template").setLabel("Save Template").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("emb_cancel").setLabel("Cancel").setStyle(ButtonStyle.Danger),
  );

  return [row1, row2, row3];
}

function embedToJson(embed) {
  const data = {
    title: embed.title,
    description: embed.description,
    url: embed.url,
    color: embed.hexColor,
    timestamp: embed.timestamp,
    author: embed.author ? { name: embed.author.name, icon_url: embed.author.iconURL(), url: embed.author.url } : null,
    thumbnail: embed.thumbnail ? { url: embed.thumbnail.url } : null,
    image: embed.image ? { url: embed.image.url } : null,
    footer: embed.footer ? { text: embed.footer.text, icon_url: embed.footer.iconURL() } : null,
    fields: embed.fields.map(f => ({ name: f.name, value: f.value, inline: f.inline })),
  };
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v != null));
}

function registerEvents(client) {
  initDatabase();

  const pendingEdits = new Map();

  client.on("interactionCreate", async (interaction) => {
    if (interaction.isModalSubmit()) {
      const customId = interaction.customId;
      if (!customId.startsWith("emb_modal_")) return;

      const field = customId.replace("emb_modal_", "");
      const value = interaction.fields.getTextInputValue("value");
      const state = pendingEdits.get(interaction.user.id);
      if (!state) return interaction.reply({ content: "❌ Session expired", ephemeral: true });

      state.embedData[field] = value;
      pendingEdits.set(interaction.user.id, state);

      const embed = parseEmbedData(state.embedData);
      const components = getBuilderComponents(state.embedData);
      return interaction.update({ embeds: [embed], components });
    }

    if (!interaction.isButton()) return;
    if (!interaction.customId.startsWith("emb_")) return;

    const action = interaction.customId.replace("emb_", "");
    let state = pendingEdits.get(interaction.user.id);

    if (action === "cancel") {
      pendingEdits.delete(interaction.user.id);
      return interaction.update({ content: "✅ Cancelled", embeds: [], components: [] });
    }

    if (action === "save_template") {
      const modal = new ModalBuilder()
        .setCustomId("emb_modal_save_template")
        .setTitle("Save as Template")
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId("template_name")
              .setLabel("Template Name")
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
              .setPlaceholder("my-template")
          )
        );
      return interaction.showModal(modal);
    }

    if (action === "send") {
      if (!state) return interaction.reply({ content: "❌ No embed to send", ephemeral: true });
      const modal = new ModalBuilder()
        .setCustomId("emb_modal_send")
        .setTitle("Send Embed")
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId("target_channel")
              .setLabel("Channel ID or #mention")
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
              .setPlaceholder("1234567890 or #general")
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId("ping")
              .setLabel("Ping? (everyone/here/none)")
              .setStyle(TextInputStyle.Short)
              .setRequired(false)
              .setPlaceholder("none")
          )
        );
      return interaction.showModal(modal);
    }

    if (!state) {
      state = { embedData: getDefaultEmbed(), message: interaction.message };
      pendingEdits.set(interaction.user.id, state);
    }

    if (action === "title" || action === "description" || action === "color" || action === "url" || action === "timestamp" ||
        action === "author" || action === "thumbnail" || action === "image" || action === "footer") {
      const modal = new ModalBuilder()
        .setCustomId(`emb_modal_${action}`)
        .setTitle(`Edit ${action.charAt(0).toUpperCase() + action.slice(1)}`)
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId("value")
              .setLabel(`Enter ${action}`)
              .setStyle(TextInputStyle.Paragraph)
              .setRequired(false)
              .setValue(state.embedData[action] || "")
          )
        );
      if (action === "color") {
        modal.components[0].components[0].setPlaceholder("#5865F2 or 5865F2");
      }
      return interaction.showModal(modal);
    }

    if (action === "author") {
      const modal = new ModalBuilder()
        .setCustomId("emb_modal_author")
        .setTitle("Edit Author")
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId("name").setLabel("Name").setStyle(TextInputStyle.Short).setRequired(true).setValue(state.embedData.author?.name || ""),
            new TextInputBuilder().setCustomId("icon_url").setLabel("Icon URL").setStyle(TextInputStyle.Short).setRequired(false).setValue(state.embedData.author?.icon_url || ""),
            new TextInputBuilder().setCustomId("url").setLabel("URL").setStyle(TextInputStyle.Short).setRequired(false).setValue(state.embedData.author?.url || "")
          )
        );
      return interaction.showModal(modal);
    }

    if (action === "thumbnail" || action === "image") {
      const modal = new ModalBuilder()
        .setCustomId(`emb_modal_${action}`)
        .setTitle(`Edit ${action.charAt(0).toUpperCase() + action.slice(1)}`)
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId("url").setLabel("URL").setStyle(TextInputStyle.Short).setRequired(true).setValue(state.embedData[action]?.url || "")
          )
        );
      return interaction.showModal(modal);
    }

    if (action === "footer") {
      const modal = new ModalBuilder()
        .setCustomId("emb_modal_footer")
        .setTitle("Edit Footer")
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId("text").setLabel("Text").setStyle(TextInputStyle.Short).setRequired(true).setValue(state.embedData.footer?.text || ""),
            new TextInputBuilder().setCustomId("icon_url").setLabel("Icon URL").setStyle(TextInputStyle.Short).setRequired(false).setValue(state.embedData.footer?.icon_url || "")
          )
        );
      return interaction.showModal(modal);
    }

    if (action === "field_add") {
      const modal = new ModalBuilder()
        .setCustomId("emb_modal_field_add")
        .setTitle("Add Field")
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId("name").setLabel("Name").setStyle(TextInputStyle.Short).setRequired(true),
            new TextInputBuilder().setCustomId("value").setLabel("Value").setStyle(TextInputStyle.Paragraph).setRequired(true),
            new TextInputBuilder().setCustomId("inline").setLabel("Inline (true/false)").setStyle(TextInputStyle.Short).setRequired(false).setValue("false")
          )
        );
      return interaction.showModal(modal);
    }

    if (action === "field_edit") {
      const fields = state.embedData.fields || [];
      if (!fields.length) return interaction.reply({ content: "No fields to edit", ephemeral: true });

      const select = new StringSelectMenuBuilder()
        .setCustomId("emb_field_select_edit")
        .setPlaceholder("Select field to edit")
        .addOptions(fields.map((f, i) => ({
          label: f.name.substring(0, 100),
          description: f.value.substring(0, 100),
          value: i.toString(),
        })));

      const row = new ActionRowBuilder().addComponents(select);
      return interaction.update({ components: [row] });
    }

    if (action === "field_clear") {
      state.embedData.fields = [];
      pendingEdits.set(interaction.user.id, state);
      const embed = parseEmbedData(state.embedData);
      const components = getBuilderComponents(state.embedData);
      return interaction.update({ embeds: [embed], components });
    }
  });

  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isStringSelectMenu()) return;
    if (!interaction.customId.startsWith("emb_field_select_")) return;

    const action = interaction.customId.replace("emb_field_select_", "");
    const fieldIndex = parseInt(interaction.values[0]);
    const state = pendingEdits.get(interaction.user.id);
    if (!state) return interaction.reply({ content: "❌ Session expired", ephemeral: true });

    const field = state.embedData.fields[fieldIndex];
    if (!field) return interaction.reply({ content: "❌ Field not found", ephemeral: true });

    if (action === "edit") {
      const modal = new ModalBuilder()
        .setCustomId(`emb_modal_field_edit_${fieldIndex}`)
        .setTitle("Edit Field")
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId("name").setLabel("Name").setStyle(TextInputStyle.Short).setRequired(true).setValue(field.name),
            new TextInputBuilder().setCustomId("value").setLabel("Value").setStyle(TextInputStyle.Paragraph).setRequired(true).setValue(field.value),
            new TextInputBuilder().setCustomId("inline").setLabel("Inline (true/false)").setStyle(TextInputStyle.Short).setRequired(false).setValue(field.inline ? "true" : "false")
          )
        );
      return interaction.showModal(modal);
    }

    if (action === "delete") {
      state.embedData.fields.splice(fieldIndex, 1);
      pendingEdits.set(interaction.user.id, state);
      const embed = parseEmbedData(state.embedData);
      const components = getBuilderComponents(state.embedData);
      return interaction.update({ embeds: [embed], components });
    }
  });

  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isModalSubmit()) return;
    const customId = interaction.customId;
    const state = pendingEdits.get(interaction.user.id);
    if (!state) return interaction.reply({ content: "❌ Session expired", ephemeral: true });

    if (customId === "emb_modal_save_template") {
      const name = interaction.fields.getTextInputValue("template_name").toLowerCase();
      const guildId = interaction.guildId;
      getDb().prepare(`
        INSERT OR REPLACE INTO ${DB_TABLE} (guild_id, name, data, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(guildId, name, JSON.stringify(state.embedData), interaction.user.id, Date.now(), Date.now());
      pendingEdits.delete(interaction.user.id);
      return interaction.reply({ content: `✅ Template "${name}" saved`, ephemeral: true });
    }

    if (customId === "emb_modal_send") {
      let channelId = interaction.fields.getTextInputValue("target_channel");
      const ping = interaction.fields.getTextInputValue("ping") || "none";

      if (channelId.startsWith("<#") && channelId.endsWith(">")) {
        channelId = channelId.slice(2, -1);
      }
      const channel = interaction.guild.channels.cache.get(channelId);
      if (!channel?.isTextBased()) return interaction.reply({ content: "❌ Invalid channel", ephemeral: true });

      const embed = parseEmbedData(state.embedData);
      const content = ping === "everyone" ? "@everyone" : ping === "here" ? "@here" : undefined;
      await channel.send({ content, embeds: [embed] });
      pendingEdits.delete(interaction.user.id);
      return interaction.reply({ content: `✅ Sent to ${channel}`, ephemeral: true });
    }

    if (customId.startsWith("emb_modal_field_edit_")) {
      const fieldIndex = parseInt(customId.replace("emb_modal_field_edit_", ""));
      const name = interaction.fields.getTextInputValue("name");
      const value = interaction.fields.getTextInputValue("value");
      const inline = interaction.fields.getTextInputValue("inline") === "true";

      state.embedData.fields[fieldIndex] = { name, value, inline };
      pendingEdits.set(interaction.user.id, state);

      const embed = parseEmbedData(state.embedData);
      const components = getBuilderComponents(state.embedData);
      return interaction.update({ embeds: [embed], components });
    }

    if (customId.startsWith("emb_modal_")) {
      const field = customId.replace("emb_modal_", "");
      const value = interaction.fields.getTextInputValue("value");
      const name = interaction.fields.getTextInputValue("name");
      const icon_url = interaction.fields.getTextInputValue("icon_url");
      const url = interaction.fields.getTextInputValue("url");
      const text = interaction.fields.getTextInputValue("text");

      if (field === "author") {
        state.embedData.author = { name, icon_url: icon_url || null, url: url || null };
      } else if (field === "thumbnail" || field === "image") {
        state.embedData[field] = { url: value };
      } else if (field === "footer") {
        state.embedData.footer = { text, icon_url: icon_url || null };
      } else {
        state.embedData[field] = value;
      }

      pendingEdits.set(interaction.user.id, state);

      const embed = parseEmbedData(state.embedData);
      const components = getBuilderComponents(state.embedData);
      return interaction.update({ embeds: [embed], components });
    }
  });
}

module.exports = { id: "embedbuilder", getSlashCommands, registerEvents, initDatabase, parseEmbedData, embedToJson };