const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ComponentType, ChannelType, AttachmentBuilder } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { parseEmojiInput, reactionKey } = require("../../core/emojiKey");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_TABLE = "reaction_roles";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'reaction',
        config TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_rr_guild_msg ON ${DB_TABLE} (guild_id, message_id);
    `);
  } catch (e) {
    logger.error("Failed to init reactionroles database", { err: e.message });
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("reactionrole")
        .setDescription("Manage reaction roles (buttons, select menus, reactions)")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(s =>
          s.setName("create-reaction")
            .setDescription("Create reaction-based role")
            .addChannelOption(o => o.setName("channel").setDescription("Channel with message").setRequired(true).addChannelTypes(ChannelType.GuildText))
            .addStringOption(o => o.setName("message_id").setDescription("Message ID").setRequired(true))
            .addStringOption(o => o.setName("emoji").setDescription("Emoji (name or :name:id)").setRequired(true))
            .addRoleOption(o => o.setName("role").setDescription("Role to give").setRequired(true)))
        .addSubcommand(s =>
          s.setName("create-button")
            .setDescription("Create button-based role")
            .addChannelOption(o => o.setName("channel").setDescription("Channel to send").setRequired(true).addChannelTypes(ChannelType.GuildText))
            .addStringOption(o => o.setName("title").setDescription("Embed title").setRequired(true))
            .addStringOption(o => o.setName("description").setDescription("Embed description"))
            .addStringOption(o => o.setName("color").setDescription("Embed color (hex)"))
            .addStringOption(o => o.setName("button_label").setDescription("Button label").setRequired(true))
            .addStringOption(o => o.setName("button_style").setDescription("Button style").addChoices(
              { name: "Primary (Blurple)", value: "1" },
              { name: "Secondary (Gray)", value: "2" },
              { name: "Success (Green)", value: "3" },
              { name: "Danger (Red)", value: "4" },
              { name: "Link", value: "5" }
            ))
            .addRoleOption(o => o.setName("role").setDescription("Role to give").setRequired(true)))
        .addSubcommand(s =>
          s.setName("create-select")
            .setDescription("Create select menu roles")
            .addChannelOption(o => o.setName("channel").setDescription("Channel to send").setRequired(true).addChannelTypes(ChannelType.GuildText))
            .addStringOption(o => o.setName("title").setDescription("Embed title").setRequired(true))
            .addStringOption(o => o.setName("description").setDescription("Embed description"))
            .addStringOption(o => o.setName("placeholder").setDescription("Select placeholder"))
            .addStringOption(o => o.setName("min_values").setDescription("Min selections (1-25)").setMinValue(1).setMaxValue(25))
            .addStringOption(o => o.setName("max_values").setDescription("Max selections (1-25)").setMinValue(1).setMaxValue(25))
            .addRoleOption(o => o.setName("role1").setDescription("Role 1").setRequired(true))
            .addStringOption(o => o.setName("label1").setDescription("Label 1").setRequired(true))
            .addStringOption(o => o.setName("emoji1").setDescription("Emoji 1"))
            .addStringOption(o => o.setName("description1").setDescription("Description 1"))
            .addRoleOption(o => o.setName("role2").setDescription("Role 2"))
            .addStringOption(o => o.setName("label2").setDescription("Label 2"))
            .addStringOption(o => o.setName("emoji2").setDescription("Emoji 2"))
            .addStringOption(o => o.setName("description2").setDescription("Description 2"))
            .addRoleOption(o => o.setName("role3").setDescription("Role 3"))
            .addStringOption(o => o.setName("label3").setDescription("Label 3"))
            .addStringOption(o => o.setName("emoji3").setDescription("Emoji 3"))
            .addStringOption(o => o.setName("description3").setDescription("Description 3"))
            .addRoleOption(o => o.setName("role4").setDescription("Role 4"))
            .addStringOption(o => o.setName("label4").setDescription("Label 4"))
            .addStringOption(o => o.setName("emoji4").setDescription("Emoji 4"))
            .addStringOption(o => o.setName("description4").setDescription("Description 4"))
            .addRoleOption(o => o.setName("role5").setDescription("Role 5"))
            .addStringOption(o => o.setName("label5").setDescription("Label 5"))
            .addStringOption(o => o.setName("emoji5").setDescription("Emoji 5"))
            .addStringOption(o => o.setName("description5").setDescription("Description 5")))
        .addSubcommand(s =>
          s.setName("edit")
            .setDescription("Edit existing reaction role")
            .addStringOption(o => o.setName("id").setDescription("Reaction role ID").setRequired(true))
            .addStringOption(o => o.setName("title").setDescription("New embed title"))
            .addStringOption(o => o.setName("description").setDescription("New embed description"))
            .addStringOption(o => o.setName("placeholder").setDescription("New select placeholder")))
        .addSubcommand(s =>
          s.setName("delete")
            .setDescription("Delete a reaction role")
            .addStringOption(o => o.setName("id").setDescription("Reaction role ID").setRequired(true)))
        .addSubcommand(s =>
          s.setName("list")
            .setDescription("List all reaction roles"))
        .addSubcommand(s =>
          s.setName("sync")
            .setDescription("Sync a message with database")
            .addChannelOption(o => o.setName("channel").setDescription("Channel").setRequired(true).addChannelTypes(ChannelType.GuildText))
            .addStringOption(o => o.setName("message_id").setDescription("Message ID").setRequired(true))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "reactionroles");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "create-reaction") {
            const channel = interaction.options.getChannel("channel");
            const msgId = interaction.options.getString("message_id");
            const { key: emojiKey, display } = parseEmojiInput(interaction.options.getString("emoji"));
            const role = interaction.options.getRole("role");

            const msg = await channel.messages.fetch(msgId).catch(() => null);
            if (!msg) return interaction.reply({ content: "❌ Message not found", ephemeral: true });

            await msg.react(display).catch(() => {});

            getDb().prepare(`INSERT INTO ${DB_TABLE} (guild_id, message_id, channel_id, type, config, created_at) VALUES (?, ?, ?, 'reaction', ?, ?)`)
              .run(guildId, msgId, channel.id, JSON.stringify({ emoji: emojiKey, role_id: role.id }), Date.now());

            return interaction.reply({ content: `✅ Reaction role: ${display} → ${role}`, ephemeral: true });
          }

          if (sub === "create-button") {
            const channel = interaction.options.getChannel("channel");
            const title = interaction.options.getString("title");
            const description = interaction.options.getString("description");
            const color = interaction.options.getString("color") || "#5865F2";
            const label = interaction.options.getString("button_label");
            const style = parseInt(interaction.options.getString("button_style") || "1");
            const role = interaction.options.getRole("role");

            const embed = new EmbedBuilder().setTitle(title).setColor(color);
            if (description) embed.setDescription(description);

            const button = new ButtonBuilder()
              .setCustomId(`rr_button_${Date.now()}`)
              .setLabel(label)
              .setStyle(style);

            const row = new ActionRowBuilder().addComponents(button);
            const msg = await channel.send({ embeds: [embed], components: [row] });

            const buttonId = button.data.custom_id;
            getDb().prepare(`INSERT INTO ${DB_TABLE} (guild_id, message_id, channel_id, type, config, created_at) VALUES (?, ?, ?, 'button', ?, ?)`)
              .run(guildId, msg.id, channel.id, JSON.stringify({ button_id: buttonId, role_id: role.id }), Date.now());

            return interaction.reply({ content: `✅ Button role created: ${label} → ${role}`, ephemeral: true });
          }

          if (sub === "create-select") {
            const channel = interaction.options.getChannel("channel");
            const title = interaction.options.getString("title");
            const description = interaction.options.getString("description");
            const placeholder = interaction.options.getString("placeholder") || "Select roles...";
            const minValues = parseInt(interaction.options.getString("min_values") || "1");
            const maxValues = parseInt(interaction.options.getString("max_values") || "1");

            const options = [];
            for (let i = 1; i <= 5; i++) {
              const role = interaction.options.getRole(`role${i}`);
              const label = interaction.options.getString(`label${i}`);
              const emoji = interaction.options.getString(`emoji${i}`);
              const desc = interaction.options.getString(`description${i}`);
              if (role && label) {
                const { key: emojiKey, display } = parseEmojiInput(emoji || "⭐");
                options.push({ role_id: role.id, label, emoji: display, description: desc, value: `rr_select_${i}` });
              }
            }

            if (options.length < 2) {
              return interaction.reply({ content: "❌ Need at least 2 roles for select menu", ephemeral: true });
            }

            const embed = new EmbedBuilder().setTitle(title).setColor("#5865F2");
            if (description) embed.setDescription(description);

            const select = new StringSelectMenuBuilder()
              .setCustomId(`rr_select_${Date.now()}`)
              .setPlaceholder(placeholder)
              .setMinValues(minValues)
              .setMaxValues(maxValues)
              .addOptions(options.map(o => ({
                label: o.label,
                value: o.value,
                description: o.description,
                emoji: o.emoji,
              })));

            const row = new ActionRowBuilder().addComponents(select);
            const msg = await channel.send({ embeds: [embed], components: [row] });

            const selectId = select.data.custom_id;
            getDb().prepare(`INSERT INTO ${DB_TABLE} (guild_id, message_id, channel_id, type, config, created_at) VALUES (?, ?, ?, 'select', ?, ?)`)
              .run(guildId, msg.id, channel.id, JSON.stringify({ select_id: selectId, options: options.map(o => ({ role_id: o.role_id, value: o.value })) }), Date.now());

            return interaction.reply({ content: `✅ Select menu created with ${options.length} roles`, ephemeral: true });
          }

          if (sub === "edit") {
            const id = interaction.options.getString("id");
            const title = interaction.options.getString("title");
            const description = interaction.options.getString("description");
            const placeholder = interaction.options.getString("placeholder");

            const row = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!row) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            const config = JSON.parse(row.config);
            const channel = interaction.guild.channels.cache.get(row.channel_id);
            if (!channel) return interaction.reply({ content: "❌ Channel not found", ephemeral: true });

            const msg = await channel.messages.fetch(row.message_id).catch(() => null);
            if (!msg) return interaction.reply({ content: "❌ Message not found", ephemeral: true });

            if (row.type === "button" || row.type === "select") {
              const embed = new EmbedBuilder()
                .setTitle(title || msg.embeds[0]?.title || "Roles")
                .setColor("#5865F2");
              if (description) embed.setDescription(description);

              let component;
              if (row.type === "button") {
                component = new ActionRowBuilder().addComponents(
                  new ButtonBuilder()
                    .setCustomId(config.button_id)
                    .setLabel(msg.components[0]?.components[0]?.data?.label || "Role")
                    .setStyle(ButtonStyle.Primary)
                );
              } else {
                component = new ActionRowBuilder().addComponents(
                  new StringSelectMenuBuilder()
                    .setCustomId(config.select_id)
                    .setPlaceholder(placeholder || "Select roles...")
                    .setMinValues(1)
                    .setMaxValues(1)
                    .addOptions(config.options.map(o => ({
                      label: msg.components[0]?.components[0]?.options?.find(opt => opt.value === o.value)?.label || o.value,
                      value: o.value,
                    })))
                );
              }

              await msg.edit({ embeds: [embed], components: [component] });

              const newConfig = {
                ...config,
                ...(title && { embed_title: title }),
                ...(description && { embed_description: description }),
              };
              getDb().prepare(`UPDATE ${DB_TABLE} SET config = ? WHERE id = ?`).run(JSON.stringify(newConfig), id);
              return interaction.reply({ content: "✅ Updated", ephemeral: true });
            }
          }

          if (sub === "delete") {
            const id = interaction.options.getString("id");
            const row = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!row) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            getDb().prepare(`DELETE FROM ${DB_TABLE} WHERE id = ?`).run(id);
            return interaction.reply({ content: "✅ Deleted", ephemeral: true });
          }

          if (sub === "list") {
            const rows = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? ORDER BY created_at DESC`).all(guildId);
            if (!rows.length) return interaction.reply({ content: "No reaction roles", ephemeral: true });

            const embed = new EmbedBuilder()
              .setTitle("Reaction Roles")
              .setColor("#5865F2")
              .setDescription(rows.map(r => {
                const cfg = JSON.parse(r.config);
                const typeLabel = r.type === "reaction" ? "🔘 Reaction" : r.type === "button" ? "🔘 Button" : "📋 Select";
                const roleInfo = r.type === "reaction" ? `<@&${cfg.role_id}>` : cfg.options ? cfg.options.map(o => `<@&${o.role_id}>`).join(", ") : `<@&${cfg.role_id}>`;
                return `\`#${r.id}\` ${typeLabel} in <#${r.channel_id}> - ${roleInfo}`;
              }).join("\n"));
            return interaction.reply({ embeds: [embed], ephemeral: true });
          }

          if (sub === "sync") {
            const channel = interaction.options.getChannel("channel");
            const msgId = interaction.options.getString("message_id");
            const msg = await channel.messages.fetch(msgId).catch(() => null);
            if (!msg) return interaction.reply({ content: "❌ Message not found", ephemeral: true });

            const row = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE message_id = ? AND guild_id = ?`).get(msgId, guildId);
            if (!row) {
              if (msg.components.length) {
                for (const component of msg.components) {
                  for (const btn of component.components) {
                    if (btn.type === ComponentType.Button) {
                      const roleId = promptForRole(interaction, "Enter role ID for button " + btn.data.custom_id);
                      if (roleId) {
                        getDb().prepare(`INSERT INTO ${DB_TABLE} (guild_id, message_id, channel_id, type, config, created_at) VALUES (?, ?, ?, 'button', ?, ?)`)
                          .run(guildId, msgId, channel.id, JSON.stringify({ button_id: btn.data.custom_id, role_id: roleId }), Date.now());
                      }
                    }
                  }
                }
              }
              return interaction.reply({ content: "✅ Synced new message", ephemeral: true });
            }
            return interaction.reply({ content: "✅ Already synced", ephemeral: true });
          }
        } catch (e) {
          logger.error("Reaction role command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

function promptForRole(interaction, text) {
  return null;
}

function registerEvents(client) {
  initDatabase();

  const handleButton = async (interaction) => {
    if (!interaction.isButton()) return;
    if (!interaction.customId.startsWith("rr_button_")) return;

    const guildId = interaction.guildId;
    const row = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND type = 'button' AND json_extract(config, '$.button_id') = ?`).get(guildId, interaction.customId);
    if (!row) return;

    const config = JSON.parse(row.config);
    const roleId = config.role_id;
    const member = interaction.member;
    const hasRole = member.roles.cache.has(roleId);

    if (hasRole) {
      await member.roles.remove(roleId).catch(() => {});
      return interaction.reply({ content: `✅ Removed role <@&${roleId}>`, ephemeral: true });
    } else {
      await member.roles.add(roleId).catch(() => {});
      return interaction.reply({ content: `✅ Added role <@&${roleId}>`, ephemeral: true });
    }
  };

  const handleSelect = async (interaction) => {
    if (!interaction.isStringSelectMenu()) return;
    if (!interaction.customId.startsWith("rr_select_")) return;

    const guildId = interaction.guildId;
    const row = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND type = 'select' AND json_extract(config, '$.select_id') = ?`).get(guildId, interaction.customId);
    if (!row) return;

    const config = JSON.parse(row.config);
    const selectedValues = interaction.values;
    const member = interaction.member;

    const roleMap = new Map(config.options.map(o => [o.value, o.role_id]));

    const added = [];
    const removed = [];

    for (const value of selectedValues) {
      const roleId = roleMap.get(value);
      if (roleId && !member.roles.cache.has(roleId)) {
        await member.roles.add(roleId).catch(() => {});
        added.push(`<@&${roleId}>`);
      }
    }

    for (const option of config.options) {
      if (!selectedValues.includes(option.value) && member.roles.cache.has(option.role_id)) {
        await member.roles.remove(option.role_id).catch(() => {});
        removed.push(`<@&${option.role_id}>`);
      }
    }

    let reply = "";
    if (added.length) reply += `✅ Added: ${added.join(", ")}\n`;
    if (removed.length) reply += `❌ Removed: ${removed.join(", ")}`;
    if (!reply) reply = "No changes";

    return interaction.reply({ content: reply, ephemeral: true });
  };

  const handleReaction = async (reaction, user, add) => {
    if (user.bot || !reaction.message.guild) return;
    const g = moduleGuard(reaction.message.guild.id, "reactionroles");
    if (!g.ok) return;
    if (reaction.partial) await reaction.fetch().catch(() => null);

    const guildId = reaction.message.guild.id;
    const key = reactionKey(reaction.message.id, reaction.emoji);
    const row = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND type = 'reaction' AND json_extract(config, '$.emoji') = ? AND message_id = ?`).get(guildId, key, reaction.message.id);
    if (!row) return;

    const config = JSON.parse(row.config);
    const roleId = config.role_id;
    const member = await reaction.message.guild.members.fetch(user.id).catch(() => null);
    if (!member) return;

    if (add) await member.roles.add(roleId).catch(() => {});
    else await member.roles.remove(roleId).catch(() => {});
  };

  client.on("interactionCreate", async (i) => {
    if (i.isButton()) await handleButton(i);
    else if (i.isStringSelectMenu()) await handleSelect(i);
  });

  client.on("messageReactionAdd", (r, u) => handleReaction(r, u, true));
  client.on("messageReactionRemove", (r, u) => handleReaction(r, u, false));
}

module.exports = { id: "reactionroles", getSlashCommands, registerEvents };