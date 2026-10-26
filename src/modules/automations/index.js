const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelType, RoleSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_TABLE = "automations";

const TRIGGER_TYPES = [
  { id: "message", name: "Message Sent", description: "When a message is sent in a channel" },
  { id: "message_edit", name: "Message Edited", description: "When a message is edited" },
  { id: "message_delete", name: "Message Deleted", description: "When a message is deleted" },
  { id: "reaction_add", name: "Reaction Added", description: "When a reaction is added" },
  { id: "reaction_remove", name: "Reaction Removed", description: "When a reaction is removed" },
  { id: "member_join", name: "Member Joined", description: "When a member joins the server" },
  { id: "member_leave", name: "Member Left", description: "When a member leaves the server" },
  { id: "member_update", name: "Member Updated", description: "When a member is updated (roles, nick, etc.)" },
  { id: "voice_join", name: "Voice Channel Join", description: "When a member joins a voice channel" },
  { id: "voice_leave", name: "Voice Channel Leave", description: "When a member leaves a voice channel" },
  { id: "voice_move", name: "Voice Channel Move", description: "When a member moves voice channels" },
  { id: "role_create", name: "Role Created", description: "When a role is created" },
  { id: "role_delete", name: "Role Deleted", description: "When a role is deleted" },
  { id: "role_update", name: "Role Updated", description: "When a role is updated" },
  { id: "channel_create", name: "Channel Created", description: "When a channel is created" },
  { id: "channel_delete", name: "Channel Deleted", description: "When a channel is deleted" },
  { id: "channel_update", name: "Channel Updated", description: "When a channel is updated" },
  { id: "scheduled", name: "Scheduled", description: "Run on a schedule (cron)" },
  { id: "command", name: "Command Used", description: "When a specific command is used" },
  { id: "webhook", name: "Webhook Received", description: "When a webhook is received" },
];

const ACTION_TYPES = [
  { id: "send_message", name: "Send Message", description: "Send a message to a channel" },
  { id: "send_dm", name: "Send DM", description: "Send a DM to a user" },
  { id: "send_embed", name: "Send Embed", description: "Send an embed to a channel" },
  { id: "add_role", name: "Add Role", description: "Add a role to a member" },
  { id: "remove_role", name: "Remove Role", description: "Remove a role from a member" },
  { id: "timeout", name: "Timeout Member", description: "Timeout a member" },
  { id: "kick", name: "Kick Member", description: "Kick a member" },
  { id: "ban", name: "Ban Member", description: "Ban a member" },
  { id: "create_channel", name: "Create Channel", description: "Create a new channel" },
  { id: "delete_channel", name: "Delete Channel", description: "Delete a channel" },
  { id: "edit_channel", name: "Edit Channel", description: "Edit channel properties" },
  { id: "create_role", name: "Create Role", description: "Create a new role" },
  { id: "delete_role", name: "Delete Role", description: "Delete a role" },
  { id: "webhook", name: "Send Webhook", description: "Send a webhook to external URL" },
  { id: "run_command", name: "Run Command", description: "Execute a bot command" },
  { id: "log", name: "Log to Channel", description: "Log to a specific channel" },
];

const CONDITION_TYPES = [
  { id: "channel", name: "Channel", description: "Match specific channel(s)" },
  { id: "user", name: "User", description: "Match specific user(s)" },
  { id: "role", name: "Role", description: "Match if user has role(s)" },
  { id: "permission", name: "Permission", description: "Match if user has permission(s)" },
  { id: "content", name: "Content", description: "Match message content (regex)" },
  { id: "time", name: "Time", description: "Match time range" },
  { id: "random", name: "Random Chance", description: "Trigger based on probability" },
];

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        trigger_type TEXT NOT NULL,
        trigger_config TEXT NOT NULL DEFAULT '{}',
        conditions TEXT NOT NULL DEFAULT '[]',
        actions TEXT NOT NULL DEFAULT '[]',
        enabled INTEGER NOT NULL DEFAULT 1,
        cooldown INTEGER NOT NULL DEFAULT 0,
        last_run INTEGER,
        run_count INTEGER NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_auto_guild ON ${DB_TABLE} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_auto_trigger ON ${DB_TABLE} (trigger_type);
    `);
  } catch (e) {
    logger.error("Failed to init automations database", { err: e.message });
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("automation")
        .setDescription("Automations & Triggers (If This Then That)")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(s =>
          s.setName("create")
            .setDescription("Create a new automation")
            .addStringOption(o => o.setName("name").setDescription("Automation name").setRequired(true))
            .addStringOption(o => o.setName("description").setDescription("Description"))
            .addStringOption(o => o.setName("trigger").setDescription("Trigger type").setRequired(true).addChoices(
              ...TRIGGER_TYPES.map(t => ({ name: t.name, value: t.id }))
            )))
        .addSubcommand(s =>
          s.setName("edit")
            .setDescription("Edit an automation")
            .addIntegerOption(o => o.setName("id").setDescription("Automation ID").setRequired(true))
            .addStringOption(o => o.setName("name").setDescription("New name"))
            .addStringOption(o => o.setName("description").setDescription("New description"))
            .addBooleanOption(o => o.setName("enabled").setDescription("Enable/disable")))
        .addSubcommand(s =>
          s.setName("delete")
            .setDescription("Delete an automation")
            .addIntegerOption(o => o.setName("id").setDescription("Automation ID").setRequired(true)))
        .addSubcommand(s =>
          s.setName("list")
            .setDescription("List all automations"))
        .addSubcommand(s =>
          s.setName("info")
            .setDescription("Show automation details")
            .addIntegerOption(o => o.setName("id").setDescription("Automation ID").setRequired(true)))
        .addSubcommand(s =>
          s.setName("trigger-config")
            .setDescription("Configure trigger settings")
            .addIntegerOption(o => o.setName("id").setDescription("Automation ID").setRequired(true))
            .addStringOption(o => o.setName("config").setDescription("JSON config").setRequired(true)))
        .addSubcommand(s =>
          s.setName("condition")
            .setDescription("Add/remove condition")
            .addIntegerOption(o => o.setName("id").setDescription("Automation ID").setRequired(true))
            .addStringOption(o => o.setName("action").setDescription("Action").setRequired(true).addChoices(
              { name: "Add", value: "add" },
              { name: "Remove", value: "remove" },
              { name: "Clear", value: "clear" }
            ))
            .addStringOption(o => o.setName("type").setDescription("Condition type").addChoices(
              ...CONDITION_TYPES.map(c => ({ name: c.name, value: c.id }))
            ))
            .addStringOption(o => o.setName("config").setDescription("Condition config (JSON)")))
        .addSubcommand(s =>
          s.setName("action")
            .setDescription("Add/remove action")
            .addIntegerOption(o => o.setName("id").setDescription("Automation ID").setRequired(true))
            .addStringOption(o => o.setName("action").setDescription("Action").setRequired(true).addChoices(
              { name: "Add", value: "add" },
              { name: "Remove", value: "remove" },
              { name: "Clear", value: "clear" }
            ))
            .addStringOption(o => o.setName("type").setDescription("Action type").addChoices(
              ...ACTION_TYPES.map(a => ({ name: a.name, value: a.id }))
            ))
            .addStringOption(o => o.setName("config").setDescription("Action config (JSON)")))
        .addSubcommand(s =>
          s.setName("test")
            .setDescription("Test run an automation")
            .addIntegerOption(o => o.setName("id").setDescription("Automation ID").setRequired(true))
            .addUserOption(o => o.setName("user").setDescription("Test as user"))
            .addChannelOption(o => o.setName("channel").setDescription("Test in channel"))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "automations");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
          return interaction.reply({ content: "❌ Need Administrator permission", ephemeral: true });
        }

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (sub === "create") {
            const name = interaction.options.getString("name");
            const description = interaction.options.getString("description") || "";
            const triggerType = interaction.options.getString("trigger");

            getDb().prepare(`
              INSERT INTO ${DB_TABLE} (guild_id, name, description, trigger_type, trigger_config, conditions, actions, created_by, created_at, updated_at)
              VALUES (?, ?, ?, ?, '{}', '[]', '[]', ?, ?, ?)
            `).run(guildId, name, description, triggerType, interaction.user.id, Date.now(), Date.now());

            return interaction.reply({ content: `✅ Automation "${name}" created with trigger: ${triggerType}`, ephemeral: true });
          }

          if (sub === "edit") {
            const id = interaction.options.getInteger("id");
            const name = interaction.options.getString("name");
            const description = interaction.options.getString("description");
            const enabled = interaction.options.getBoolean("enabled");

            const auto = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!auto) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            getDb().prepare(`
              UPDATE ${DB_TABLE}
              SET name = ?, description = ?, enabled = ?, updated_at = ?
              WHERE id = ? AND guild_id = ?
            `).run(
              name || auto.name,
              description || auto.description,
              enabled !== null ? (enabled ? 1 : 0) : auto.enabled,
              Date.now(),
              id, guildId
            );
            return interaction.reply({ content: `✅ Automation #${id} updated`, ephemeral: true });
          }

          if (sub === "delete") {
            const id = interaction.options.getInteger("id");
            getDb().prepare(`DELETE FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).run(id, guildId);
            return interaction.reply({ content: `✅ Automation #${id} deleted`, ephemeral: true });
          }

          if (sub === "list") {
            const autos = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? ORDER BY created_at DESC`).all(guildId);
            if (!autos.length) return interaction.reply({ content: "No automations", ephemeral: true });

            const triggerMap = Object.fromEntries(TRIGGER_TYPES.map(t => [t.id, t.name]));
            const lines = autos.map(a => {
              const triggerName = triggerMap[a.trigger_type] || a.trigger_type;
              const status = a.enabled ? "🟢" : "🔴";
              return `${status} \`#${a.id}\` ${a.name} [${triggerName}] - ${a.run_count} runs`;
            });
            return interaction.reply({ content: lines.join("\n"), ephemeral: true });
          }

          if (sub === "info") {
            const id = interaction.options.getInteger("id");
            const auto = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!auto) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            const triggerMap = Object.fromEntries(TRIGGER_TYPES.map(t => [t.id, t.name]));
            const triggerName = triggerMap[auto.trigger_type] || auto.trigger_type;
            const conditions = JSON.parse(auto.conditions || "[]");
            const actions = JSON.parse(auto.actions || "[]");
            const triggerConfig = JSON.parse(auto.trigger_config || "{}");

            const embed = new EmbedBuilder()
              .setTitle(`Automation #${auto.id}: ${auto.name}`)
              .setColor(auto.enabled ? "#57F287" : "#ED4245")
              .addFields(
                { name: "Status", value: auto.enabled ? "🟢 Enabled" : "🔴 Disabled", inline: true },
                { name: "Trigger", value: triggerName, inline: true },
                { name: "Runs", value: auto.run_count.toString(), inline: true },
                { name: "Cooldown", value: `${auto.cooldown}s`, inline: true },
                { name: "Last Run", value: auto.last_run ? `<t:${Math.floor(auto.last_run / 1000)}:R>` : "Never", inline: true },
                { name: "Created", value: `<t:${Math.floor(auto.created_at / 1000)}:R>`, inline: true },
              );

            if (auto.description) embed.setDescription(auto.description);
            if (Object.keys(triggerConfig).length) embed.addFields({ name: "Trigger Config", value: `\`\`\`json\n${JSON.stringify(triggerConfig, null, 2)}\n\`\`\``, inline: false });
            if (conditions.length) embed.addFields({ name: "Conditions", value: conditions.map((c, i) => `${i + 1}. ${c.type}: ${JSON.stringify(c.config)}`).join("\n"), inline: false });
            if (actions.length) embed.addFields({ name: "Actions", value: actions.map((a, i) => `${i + 1}. ${a.type}: ${JSON.stringify(a.config)}`).join("\n"), inline: false });

            return interaction.reply({ embeds: [embed], ephemeral: true });
          }

          if (sub === "trigger-config") {
            const id = interaction.options.getInteger("id");
            const configStr = interaction.options.getString("config");
            let config;
            try {
              config = JSON.parse(configStr);
            } catch {
              return interaction.reply({ content: "❌ Invalid JSON", ephemeral: true });
            }
            getDb().prepare(`UPDATE ${DB_TABLE} SET trigger_config = ?, updated_at = ? WHERE id = ? AND guild_id = ?`).run(JSON.stringify(config), Date.now(), id, guildId);
            return interaction.reply({ content: "✅ Trigger config updated", ephemeral: true });
          }

          if (sub === "condition") {
            const id = interaction.options.getInteger("id");
            const action = interaction.options.getString("action");
            const type = interaction.options.getString("type");
            const configStr = interaction.options.getString("config");

            const auto = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!auto) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            const conditions = JSON.parse(auto.conditions || "[]");

            if (action === "add") {
              if (!type || !configStr) return interaction.reply({ content: "❌ Need type and config", ephemeral: true });
              let config;
              try {
                config = JSON.parse(configStr);
              } catch {
                return interaction.reply({ content: "❌ Invalid JSON", ephemeral: true });
              }
              conditions.push({ type, config });
            } else if (action === "remove") {
              const index = parseInt(configStr || "0");
              if (index >= 0 && index < conditions.length) conditions.splice(index, 1);
            } else if (action === "clear") {
              conditions.length = 0;
            }

            getDb().prepare(`UPDATE ${DB_TABLE} SET conditions = ?, updated_at = ? WHERE id = ? AND guild_id = ?`).run(JSON.stringify(conditions), Date.now(), id, guildId);
            return interaction.reply({ content: `✅ Conditions ${action}ed`, ephemeral: true });
          }

          if (sub === "action") {
            const id = interaction.options.getInteger("id");
            const action = interaction.options.getString("action");
            const type = interaction.options.getString("type");
            const configStr = interaction.options.getString("config");

            const auto = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!auto) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            const actions = JSON.parse(auto.actions || "[]");

            if (action === "add") {
              if (!type || !configStr) return interaction.reply({ content: "❌ Need type and config", ephemeral: true });
              let config;
              try {
                config = JSON.parse(configStr);
              } catch {
                return interaction.reply({ content: "❌ Invalid JSON", ephemeral: true });
              }
              actions.push({ type, config });
            } else if (action === "remove") {
              const index = parseInt(configStr || "0");
              if (index >= 0 && index < actions.length) actions.splice(index, 1);
            } else if (action === "clear") {
              actions.length = 0;
            }

            getDb().prepare(`UPDATE ${DB_TABLE} SET actions = ?, updated_at = ? WHERE id = ? AND guild_id = ?`).run(JSON.stringify(actions), Date.now(), id, guildId);
            return interaction.reply({ content: `✅ Actions ${action}ed`, ephemeral: true });
          }

          if (sub === "test") {
            const id = interaction.options.getInteger("id");
            const user = interaction.options.getUser("user") || interaction.user;
            const channel = interaction.options.getChannel("channel") || interaction.channel;

            const auto = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE id = ? AND guild_id = ?`).get(id, guildId);
            if (!auto) return interaction.reply({ content: "❌ Not found", ephemeral: true });

            await interaction.deferReply({ ephemeral: true });
            try {
              await runAutomation(interaction.client, auto, { user, channel, guild: interaction.guild });
              return interaction.editReply({ content: "✅ Test run completed" });
            } catch (e) {
              return interaction.editReply({ content: `❌ Failed: ${e.message}` });
            }
          }
        } catch (e) {
          logger.error("Automation command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

async function runAutomation(client, auto, context = {}) {
  if (!auto.enabled) return;

  const now = Date.now();
  if (auto.cooldown > 0 && auto.last_run && now - auto.last_run < auto.cooldown * 1000) return;

  const conditions = JSON.parse(auto.conditions || "[]");
  for (const condition of conditions) {
    if (!await checkCondition(client, condition, context)) return;
  }

  const actions = JSON.parse(auto.actions || "[]");
  for (const action of actions) {
    try {
      await executeAction(client, action, context);
    } catch (e) {
      logger.error("Automation action failed", { automationId: auto.id, action: action.type, err: e.message });
    }
  }

  getDb().prepare(`UPDATE ${DB_TABLE} SET last_run = ?, run_count = run_count + 1 WHERE id = ?`).run(now, auto.id);
}

async function checkCondition(client, condition, context) {
  switch (condition.type) {
    case "channel":
      return condition.config.channels?.includes(context.channel?.id) ?? true;
    case "user":
      return condition.config.users?.includes(context.user?.id) ?? true;
    case "role":
      if (!context.member) return false;
      return condition.config.roles?.some(r => context.member.roles.cache.has(r)) ?? true;
    case "permission":
      if (!context.member) return false;
      return condition.config.permissions?.some(p => context.member.permissions.has(p)) ?? true;
    case "content":
      if (!context.message?.content) return false;
      try {
        const regex = new RegExp(condition.config.pattern, condition.config.flags || "i");
        return regex.test(context.message.content);
      } catch {
        return false;
      }
    case "time":
      const hour = new Date().getHours();
      return hour >= (condition.config.start || 0) && hour < (condition.config.end || 24);
    case "random":
      return Math.random() < (condition.config.chance || 0.5);
    default:
      return true;
  }
}

async function executeAction(client, action, context) {
  switch (action.type) {
    case "send_message": {
      const channel = client.channels.cache.get(action.config.channel_id) || context.channel;
      if (channel) await channel.send({ content: replaceVars(action.config.content, context) });
      break;
    }
    case "send_dm": {
      const user = context.user || (context.member?.user);
      if (user) await user.send({ content: replaceVars(action.config.content, context) }).catch(() => {});
      break;
    }
    case "send_embed": {
      const channel = client.channels.cache.get(action.config.channel_id) || context.channel;
      if (channel) {
        const embed = new EmbedBuilder()
          .setTitle(replaceVars(action.config.title || "", context))
          .setDescription(replaceVars(action.config.description || "", context))
          .setColor(action.config.color || "#5865F2");
        if (action.config.image) embed.setImage(action.config.image);
        if (action.config.thumbnail) embed.setThumbnail(action.config.thumbnail);
        await channel.send({ embeds: [embed] });
      }
      break;
    }
    case "add_role": {
      if (context.member && action.config.role_id) {
        await context.member.roles.add(action.config.role_id, "Automation").catch(() => {});
      }
      break;
    }
    case "remove_role": {
      if (context.member && action.config.role_id) {
        await context.member.roles.remove(action.config.role_id, "Automation").catch(() => {});
      }
      break;
    }
    case "timeout": {
      if (context.member && action.config.duration) {
        await context.member.timeout(action.config.duration * 1000, "Automation").catch(() => {});
      }
      break;
    }
    case "kick": {
      if (context.member) {
        await context.member.kick("Automation").catch(() => {});
      }
      break;
    }
    case "ban": {
      if (context.member) {
        await context.member.ban({ reason: "Automation", deleteMessageSeconds: action.config.delete_days || 0 }).catch(() => {});
      }
      break;
    }
    case "create_channel": {
      const guild = context.guild;
      if (guild) {
        await guild.channels.create({
          name: replaceVars(action.config.name, context),
          type: action.config.type || ChannelType.GuildText,
          parent: action.config.category_id,
        }).catch(() => {});
      }
      break;
    }
    case "delete_channel": {
      if (context.channel) await context.channel.delete("Automation").catch(() => {});
      break;
    }
    case "log": {
      const channel = client.channels.cache.get(action.config.channel_id);
      if (channel) {
        const embed = new EmbedBuilder()
          .setTitle("Automation Log")
          .setDescription(replaceVars(action.config.message, context))
          .setColor("#5865F2")
          .setTimestamp();
        await channel.send({ embeds: [embed] }).catch(() => {});
      }
      break;
    }
    case "webhook": {
      if (action.config.url) {
        await fetch(action.config.url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...action.config.payload, ...context }),
        }).catch(() => {});
      }
      break;
    }
  }
}

function replaceVars(text, context) {
  if (!text) return "";
  return text
    .replace(/{user}/g, context.user?.toString() || "")
    .replace(/{user.id}/g, context.user?.id || "")
    .replace(/{user.name}/g, context.user?.username || "")
    .replace(/{server}/g, context.guild?.name || "")
    .replace(/{server.id}/g, context.guild?.id || "")
    .replace(/{channel}/g, context.channel?.toString() || "")
    .replace(/{channel.id}/g, context.channel?.id || "")
    .replace(/{message}/g, context.message?.content || "")
    .replace(/{date}/g, new Date().toLocaleDateString())
    .replace(/{time}/g, new Date().toLocaleTimeString());
}

function registerEvents(client) {
  initDatabase();

  const TRIGGER_HANDLERS = {
    message: async (msg) => {
      if (msg.author.bot || msg.webhookId) return;
      await runTrigger(client, "message", { message: msg, channel: msg.channel, user: msg.author, member: msg.member, guild: msg.guild });
    },
    message_edit: async (oldMsg, newMsg) => {
      if (newMsg.author.bot) return;
      await runTrigger(client, "message_edit", { message: newMsg, oldMessage: oldMsg, channel: newMsg.channel, user: newMsg.author, member: newMsg.member, guild: newMsg.guild });
    },
    message_delete: async (msg) => {
      if (msg.author.bot) return;
      await runTrigger(client, "message_delete", { message: msg, channel: msg.channel, user: msg.author, member: msg.member, guild: msg.guild });
    },
    reaction_add: async (reaction, user) => {
      if (user.bot || !reaction.message.guild) return;
      await runTrigger(client, "reaction_add", { reaction, user, message: reaction.message, channel: reaction.message.channel, guild: reaction.message.guild });
    },
    reaction_remove: async (reaction, user) => {
      if (user.bot || !reaction.message.guild) return;
      await runTrigger(client, "reaction_remove", { reaction, user, message: reaction.message, channel: reaction.message.channel, guild: reaction.message.guild });
    },
    member_join: async (member) => {
      await runTrigger(client, "member_join", { member, user: member.user, guild: member.guild });
    },
    member_leave: async (member) => {
      await runTrigger(client, "member_leave", { member, user: member.user, guild: member.guild });
    },
    member_update: async (oldMember, newMember) => {
      await runTrigger(client, "member_update", { oldMember, member: newMember, user: newMember.user, guild: newMember.guild });
    },
    voice_join: async (oldState, newState) => {
      if (newState.channelId && !oldState.channelId) {
        await runTrigger(client, "voice_join", { member: newState.member, user: newState.member?.user, channel: newState.channel, guild: newState.guild });
      }
    },
    voice_leave: async (oldState, newState) => {
      if (oldState.channelId && !newState.channelId) {
        await runTrigger(client, "voice_leave", { member: oldState.member, user: oldState.member?.user, channel: oldState.channel, guild: oldState.guild });
      }
    },
    voice_move: async (oldState, newState) => {
      if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
        await runTrigger(client, "voice_move", { member: newState.member, user: newState.member?.user, oldChannel: oldState.channel, channel: newState.channel, guild: newState.guild });
      }
    },
    role_create: async (role) => {
      await runTrigger(client, "role_create", { role, guild: role.guild });
    },
    role_delete: async (role) => {
      await runTrigger(client, "role_delete", { role, guild: role.guild });
    },
    role_update: async (oldRole, newRole) => {
      await runTrigger(client, "role_update", { oldRole, role: newRole, guild: newRole.guild });
    },
    channel_create: async (channel) => {
      await runTrigger(client, "channel_create", { channel, guild: channel.guild });
    },
    channel_delete: async (channel) => {
      await runTrigger(client, "channel_delete", { channel, guild: channel.guild });
    },
    channel_update: async (oldChannel, newChannel) => {
      await runTrigger(client, "channel_update", { oldChannel, channel: newChannel, guild: newChannel.guild });
    },
    scheduled: async () => {
      await runTrigger(client, "scheduled", {});
    },
    command: async (interaction) => {
      await runTrigger(client, "command", { interaction, command: interaction.commandName, user: interaction.user, member: interaction.member, channel: interaction.channel, guild: interaction.guild });
    },
  };

  for (const [trigger, handler] of Object.entries(TRIGGER_HANDLERS)) {
    if (typeof handler === "function") {
      client.on(trigger, handler);
    }
  }

  setInterval(() => {
    runTrigger(client, "scheduled", {});
  }, 60000);

  logger.info("Automations module loaded");
}

async function runTrigger(client, triggerType, context) {
  const automations = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE trigger_type = ? AND enabled = 1`).all();
  if (!automations.length) return;

  const guildAutos = automations.filter(a => a.guild_id === context.guild?.id);
  for (const auto of guildAutos) {
    const autoContext = { ...context, guild: context.guild };
    await runAutomation(client, auto, autoContext);
  }
}

module.exports = { id: "automations", getSlashCommands, registerEvents, initDatabase, runAutomation };