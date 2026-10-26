const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_TABLE = "color_roles";

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        role_id TEXT NOT NULL,
        color_hex TEXT NOT NULL,
        price INTEGER NOT NULL DEFAULT 0,
        assigned_to TEXT,
        created_at INTEGER NOT NULL,
        UNIQUE(guild_id, role_id)
      );
      CREATE INDEX IF NOT EXISTS idx_cr_guild ON ${DB_TABLE} (guild_id);
    `);
  } catch (e) {
    logger.error("Failed to init color roles database", { err: e.message });
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("color")
        .setDescription("Manage name colors")
        .addSubcommand(s =>
          s.setName("set")
            .setDescription("Set your name color")
            .addStringOption(o => o.setName("hex").setRequired(true).setDescription("Color hex (e.g. #FF0000)")))
        .addSubcommand(s =>
          s.setName("list")
            .setDescription("List available color roles"))
        .addSubcommand(s =>
          s.setName("admin")
            .setDescription("Admin color management")
            .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
            .addStringOption(o => o.setName("action").setRequired(true).addChoices(
              { name: "Create", value: "create" },
              { name: "Delete", value: "delete" },
              { name: "Price", value: "price" }
            ))
            .addRoleOption(o => o.setName("role").setRequired(true))
            .addStringOption(o => o.setName("hex").setDescription("Color hex"))
            .addIntegerOption(o => o.setName("price").setDescription("Price in coins"))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "colors");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;
        const userId = interaction.user.id;

        try {
          if (sub === "set") {
            const hex = interaction.options.getString("hex").replace("#", "");
            if (!/^[0-9A-Fa-f]{6}$/.test(hex)) return interaction.reply({ content: "❌ Invalid hex color", ephemeral: true });

            const row = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ? AND color_hex = ?`).get(guildId, `#${hex}`);
            if (!row) return interaction.reply({ content: "❌ Color role not available", ephemeral: true });

            const member = interaction.guild.members.cache.get(userId);
            const role = interaction.guild.roles.cache.get(row.role_id);
            if (!role) return interaction.reply({ content: "❌ Role not found", ephemeral: true });

            if (row.price > 0) {
              const eco = require("../economy");
              const balance = await eco.getBalance(guildId, userId);
              if (balance.balance < row.price) {
                return interaction.reply({ content: `❌ Insufficient coins. Need ${row.price} coins`, ephemeral: true });
              }
              await eco.removeBalance(guildId, userId, row.price);
            }

            await member.roles.add(role.id, "Color role purchased").catch(() => {});
            getDb().prepare(`UPDATE ${DB_TABLE} SET assigned_to = ? WHERE role_id = ?`).run(userId, role.id);

            return interaction.reply({ content: `✅ Color set to #${hex}`, ephemeral: true });
          }

          if (sub === "list") {
            const rows = getDb().prepare(`SELECT * FROM ${DB_TABLE} WHERE guild_id = ?`).all(guildId);
            if (!rows.length) return interaction.reply({ content: "No color roles", ephemeral: true });

            const lines = rows.map(r => {
              const assigned = r.assigned_to ? `<@${r.assigned_to}>` : "Available";
              return `${r.color_hex} - <@&${r.role_id}> - ${r.price > 0 ? `${r.price} coins` : "Free"} - ${assigned}`;
            });
            return interaction.reply({ content: lines.join("\n"), ephemeral: true });
          }

          if (sub === "admin") {
            const action = interaction.options.getString("action");
            const role = interaction.options.getRole("role");
            const hex = interaction.options.getString("hex");
            const price = interaction.options.getInteger("price");

            if (action === "create") {
              if (!hex) return interaction.reply({ content: "❌ Need hex color", ephemeral: true });
              if (!/^[0-9A-Fa-f]{6}$/.test(hex.replace("#", ""))) return interaction.reply({ content: "❌ Invalid hex", ephemeral: true });

              await role.setColor(`#${hex.replace("#", "")}`, "Color role").catch(() => {});

              getDb().prepare(`
                INSERT OR REPLACE INTO ${DB_TABLE} (guild_id, role_id, color_hex, price, created_at)
                VALUES (?, ?, ?, ?, ?)
              `).run(guildId, role.id, `#${hex.replace("#", "")}`, price || 0, Date.now());

              return interaction.reply({ content: `✅ Color role created: @${role.name}`, ephemeral: true });
            }

            if (action === "delete") {
              getDb().prepare(`DELETE FROM ${DB_TABLE} WHERE guild_id = ? AND role_id = ?`).run(guildId, role.id);
              return interaction.reply({ content: `✅ Color role deleted`, ephemeral: true });
            }

            if (action === "price") {
              if (price === null) return interaction.reply({ content: "❌ Need price", ephemeral: true });
              getDb().prepare(`UPDATE ${DB_TABLE} SET price = ? WHERE guild_id = ? AND role_id = ?`).run(price, guildId, role.id);
              return interaction.reply({ content: `✅ Price set to ${price} coins`, ephemeral: true });
            }
          }
        } catch (e) {
          logger.error("Color roles error", { err: e.message });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

function registerEvents(client) {
  initDatabase();
  logger.info("Color roles module loaded");
}

module.exports = { id: "colors", getSlashCommands, registerEvents, initDatabase };