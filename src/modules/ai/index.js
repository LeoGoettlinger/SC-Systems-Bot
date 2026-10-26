const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_TABLE = "ai_config";
const OPENROUTE_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const DALL_E_ENDPOINT = "https://api.openai.com/v1/images/generations";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        guild_id TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL DEFAULT 0,
        api_key TEXT,
        provider TEXT NOT NULL DEFAULT 'openrouter',
        model TEXT NOT NULL DEFAULT 'meta-llama/llama-3.1-8b-instruct',
        system_prompt TEXT,
        temperature REAL NOT NULL DEFAULT 0.7,
        max_tokens INTEGER NOT NULL DEFAULT 500,
        channel_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ai_conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        messages TEXT NOT NULL DEFAULT '[]',
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ai_conv ON ai_conversations (guild_id, channel_id, user_id);
    `);
  } catch (e) {
    logger.error("Failed to init AI database", { err: e.message });
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("ai")
        .setDescription("AI integration (ChatGPT, DALL-E, AI characters)")
        .addSubcommandGroup(g =>
          g.setName("setup")
            .setDescription("Configure AI")
            .addSubcommand(s =>
              s.setName("enable")
                .setDescription("Enable AI features")
                .addBooleanOption(o => o.setName("enabled").setRequired(true))
                .addStringOption(o => o.setName("api_key").setDescription("OpenRouter/OpenAI API key"))
                .addStringOption(o => o.setName("provider").setDescription("Provider").addChoices(
                  { name: "OpenRouter", value: "openrouter" },
                  { name: "OpenAI", value: "openai" }
                ))
                .addStringOption(o => o.setName("model").setDescription("Model name"))
                .addChannelOption(o => o.setName("channel").setDescription("AI channel")))
            .addSubcommand(s => s.setName("config").setDescription("Show AI config")))
        .addSubcommandGroup(g =>
          g.setName("chat")
            .setDescription("Chat with AI")
            .addSubcommand(s =>
              s.setName("ask")
                .setDescription("Ask AI a question")
                .addStringOption(o => o.setName("question").setRequired(true).setDescription("Your question")))
            .addSubcommand(s => s.setName("clear").setDescription("Clear conversation history")))
        .addSubcommandGroup(g =>
          g.setName("image")
            .setDescription("Generate images with DALL-E")
            .addSubcommand(s =>
              s.setName("generate")
                .setDescription("Generate an image")
                .addStringOption(o => o.setName("prompt").setRequired(true).setDescription("Image prompt"))
                .addStringOption(o => o.setName("size").setDescription("Image size").addChoices(
                  { name: "1024x1024", value: "1024x1024" },
                  { name: "1792x1024", value: "1792x1024" },
                  { name: "1024x1792", value: "1024x1792" }
                )))
        .addSubcommandGroup(g =>
          g.setName("character")
            .setDescription("AI Characters")
            .addSubcommand(s =>
              s.setName("create")
                .setDescription("Create an AI character")
                .addStringOption(o => o.setName("name").setRequired(true).setDescription("Character name"))
                .addStringOption(o => o.setName("persona").setRequired(true).setDescription("Character persona"))
                .addStringOption(o => o.setName("description").setDescription("Character description")))
            .addSubcommand(s => s.setName("list").setDescription("List AI characters"))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "ai");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const subGroup = interaction.options.getSubcommandGroup();
        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
          if (subGroup === "setup") {
            if (sub === "enable") {
              const enabled = interaction.options.getBoolean("enabled");
              const apiKey = interaction.options.getString("api_key");
              const provider = interaction.options.getString("provider") || "openrouter";
              const model = interaction.options.getString("model");
              const channel = interaction.options.getChannel("channel");

              const sc = configManager.getServerConfig(guildId);
              sc.modules = sc.modules || {};
              sc.modules.ai = sc.modules.ai || { config: {} };
              sc.modules.ai.config = {
                enabled,
                api_key: apiKey,
                provider,
                model: model || "meta-llama/llama-3.1-8b-instruct",
                channel_id: channel?.id,
                temperature: 0.7,
                max_tokens: 500,
              };
              configManager.saveServerConfig(guildId, sc);

              getDb().prepare(`
                INSERT OR REPLACE INTO ${DB_TABLE} (guild_id, enabled, api_key, provider, model, channel_id, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              `).run(guildId, enabled ? 1 : 0, apiKey, provider, model || "meta-llama/llama-3.1-8b-instruct", channel?.id, Date.now(), Date.now());

              return interaction.reply({ content: `✅ AI ${enabled ? "enabled" : "disabled"}`, ephemeral: true });
            }

            if (sub === "config") {
              const cfg = configManager.getModuleConfig(guildId, "ai");
              if (!cfg.enabled) return interaction.reply({ content: "❌ AI not configured", ephemeral: true });

              const embed = new EmbedBuilder()
                .setTitle("⚙️ AI Configuration")
                .setColor("#5865F2")
                .addFields(
                  { name: "Enabled", value: cfg.enabled ? "Yes" : "No", inline: true },
                  { name: "Provider", value: cfg.provider, inline: true },
                  { name: "Model", value: cfg.model, inline: true },
                  { name: "Temperature", value: cfg.temperature.toString(), inline: true },
                  { name: "Max Tokens", value: cfg.max_tokens.toString(), inline: true },
                  { name: "Channel", value: cfg.channel_id ? `<#${cfg.channel_id}>` : "All channels", inline: true },
                );

              return interaction.reply({ embeds: [embed], ephemeral: true });
            }
          }

          if (subGroup === "chat") {
            if (sub === "ask") {
              const question = interaction.options.getString("question");
              const cfg = configManager.getModuleConfig(guildId, "ai");
              if (!cfg.enabled || !cfg.api_key) return interaction.reply({ content: "❌ AI not configured", ephemeral: true });

              await interaction.deferReply();

              try {
                const response = await askAI(cfg, question, guildId, interaction.channel.id, interaction.user.id);
                return interaction.editReply({ content: response });
              } catch (e) {
                return interaction.editReply({ content: `❌ AI error: ${e.message}` });
              }
            }

            if (sub === "clear") {
              getDb().prepare(`DELETE FROM ai_conversations WHERE guild_id = ? AND channel_id = ? AND user_id = ?`).run(guildId, interaction.channel.id, interaction.user.id);
              return interaction.reply({ content: "✅ Conversation cleared", ephemeral: true });
            }
          }

          if (subGroup === "image") {
            if (sub === "generate") {
              const prompt = interaction.options.getString("prompt");
              const size = interaction.options.getString("size") || "1024x1024";
              const cfg = configManager.getModuleConfig(guildId, "ai");
              if (!cfg.enabled || !cfg.api_key) return interaction.reply({ content: "❌ AI not configured", ephemeral: true });

              await interaction.deferReply();

              try {
                const imageUrl = await generateImage(cfg.api_key, prompt, size);
                const embed = new EmbedBuilder()
                  .setTitle("🎨 AI Generated Image")
                  .setImage(imageUrl)
                  .setColor("#5865F2")
                  .setFooter({ text: `Prompt: ${prompt}` })
                  .setTimestamp();

                return interaction.editReply({ embeds: [embed] });
              } catch (e) {
                return interaction.editReply({ content: `❌ Image generation error: ${e.message}` });
              }
            }
          }

          if (subGroup === "character") {
            if (sub === "create") {
              const name = interaction.options.getString("name");
              const persona = interaction.options.getString("persona");
              const description = interaction.options.getString("description");

              const sc = configManager.getServerConfig(guildId);
              sc.modules = sc.modules || {};
              sc.modules.ai_characters = sc.modules.ai_characters || {};
              sc.modules.ai_characters[name] = { persona, description, created_at: Date.now(), created_by: interaction.user.id };
              configManager.saveServerConfig(guildId, sc);

              return interaction.reply({ content: `✅ AI character "${name}" created`, ephemeral: true });
            }

            if (sub === "list") {
              const sc = configManager.getModuleConfig(guildId, "ai_characters") || {};
              const chars = Object.entries(sc);
              if (!chars.length) return interaction.reply({ content: "No AI characters", ephemeral: true });

              const embed = new EmbedBuilder()
                .setTitle("🎭 AI Characters")
                .setColor("#5865F2")
                .setDescription(chars.map(([name, data]) => `**${name}** - ${data.description || "No description"}`).join("\n"));

              return interaction.reply({ embeds: [embed], ephemeral: true });
            }
          }
        } catch (e) {
          logger.error("AI error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

async function askAI(cfg, question, guildId, channelId, userId) {
  const db = getDb();
  const convRow = db.prepare(`SELECT * FROM ai_conversations WHERE guild_id = ? AND channel_id = ? AND user_id = ?`).get(guildId, channelId, userId);
  let messages = convRow ? JSON.parse(convRow.messages) : [];

  messages.push({ role: "user", content: question });
  if (messages.length > 20) messages = messages.slice(-20);

  const systemPrompt = cfg.system_prompt || "You are a helpful AI assistant in a Discord server.";

  const payload = {
    model: cfg.model,
    messages: [{ role: "system", content: systemPrompt }, ...messages],
    temperature: cfg.temperature,
    max_tokens: cfg.max_tokens,
  };

  let response;
  if (cfg.provider === "openrouter") {
    const res = await fetch(OPENROUTE_ENDPOINT, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${cfg.api_key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://sc-systems-bot.com",
        "X-Title": "SC-Systems Bot",
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    response = data.choices?.[0]?.message?.content || "No response";
  } else {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${cfg.api_key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    response = data.choices?.[0]?.message?.content || "No response";
  }

  messages.push({ role: "assistant", content: response });

  db.prepare(`
    INSERT OR REPLACE INTO ai_conversations (guild_id, channel_id, user_id, messages, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(guildId, channelId, userId, JSON.stringify(messages), Date.now());

  return response;
}

async function generateImage(apiKey, prompt, size) {
  const res = await fetch(DALL_E_ENDPOINT, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "dall-e-3",
      prompt,
      size,
      n: 1,
    }),
  });

  const data = await res.json();
  return data.data?.[0]?.url || "";
}

function registerClientEvents(client) {
  initDatabase();

  client.on("messageCreate", async (msg) => {
    if (msg.author.bot || !msg.guild) return;

    const cfg = configManager.getModuleConfig(msg.guild.id, "ai");
    if (!cfg.enabled || !cfg.api_key) return;

    if (cfg.channel_id && cfg.channel_id !== msg.channel.id) return;

    const mentionRegex = new RegExp(`<@!?${client.user.id}>`);
    if (!mentionRegex.test(msg.content)) return;

    try {
      const cleanContent = msg.content.replace(mentionRegex, "").trim();
      if (!cleanContent) return;

      const response = await askAI(cfg, cleanContent, msg.guild.id, msg.channel.id, msg.author.id);
      await msg.reply(response).catch(() => {});
    } catch (e) {
      logger.error("AI auto-response error", { err: e.message });
    }
  });

  logger.info("AI integration module loaded with client events");
}

module.exports = { id: "ai", getSlashCommands, registerEvents, initDatabase, registerClientEvents, askAI };