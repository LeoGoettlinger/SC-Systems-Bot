const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const Parser = require("rss-parser");
const { CronJob } = require("cron");
const { getDb } = require("../../core/database");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const logger = require("../../core/logger");

const parser = new Parser();
let job;

function scheduleFeeds(client) {
  job?.stop();
  const mins = configManager.cache.moduleDefaults?.social?.config?.check_interval_minutes || 5;
  const cron = `*/${Math.max(1, Math.min(60, mins))} * * * *`;
  job = new CronJob(cron, () => checkFeeds(client), null, true);
  logger.info(`Social RSS cron: every ${mins} min`);
}

const { isPrimaryShard } = require("../../core/shardUtils");

function onLoad(client) {
  if (!isPrimaryShard(client)) return;
  scheduleFeeds(client);
}

async function checkFeeds(client) {
  const rows = getDb().prepare("SELECT * FROM social_feeds").all();
  for (const row of rows) {
    if (!moduleGuard(row.guild_id, "social").ok) continue;
    const guild = client.guilds.cache.get(row.guild_id);
    if (!guild) continue;
    const ch = guild.channels.cache.get(row.channel_id);
    if (!ch?.isTextBased()) continue;
    try {
      const feed = await parser.parseURL(row.url);
      const item = feed.items?.[0];
      if (!item?.guid) continue;
      if (row.last_guid === null) {
        getDb().prepare("UPDATE social_feeds SET last_guid=? WHERE id=?").run(item.guid, row.id);
        continue;
      }
      if (item.guid === row.last_guid) continue;
      const cfg = configManager.getModuleConfig(row.guild_id, "social");
      const msg = (cfg.default_message || "**{title}**\n{link}")
        .replace("{title}", item.title || "Update")
        .replace("{link}", item.link || row.url);
      await ch.send({ content: msg.slice(0, 2000) });
      getDb().prepare("UPDATE social_feeds SET last_guid=? WHERE id=?").run(item.guid, row.id);
    } catch (e) {
      logger.warn("RSS feed failed", { guild: row.guild_id, url: row.url, err: e.message });
    }
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("social")
        .setDescription("RSS announcements (Multipurpose social log port)")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((s) =>
          s
            .setName("addrss")
            .addStringOption((o) => o.setName("url").setRequired(true))
            .addChannelOption((o) => o.setName("channel").setRequired(true))
        )
        .addSubcommand((s) =>
          s.setName("removerss").addIntegerOption((o) => o.setName("id").setRequired(true))
        )
        .addSubcommand((s) => s.setName("list"))
        .addSubcommand((s) =>
          s.setName("test").addIntegerOption((o) => o.setName("id").setRequired(true))
        ),
      async execute(interaction, client) {
        const g = moduleGuard(interaction.guildId, "social");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const db = getDb();
        const sub = interaction.options.getSubcommand();

        if (sub === "addrss") {
          const url = interaction.options.getString("url");
          if (!/^https?:\/\//i.test(url)) {
            return interaction.reply({ content: "Invalid URL.", ephemeral: true });
          }
          await interaction.deferReply({ ephemeral: true });
          try {
            await parser.parseURL(url);
          } catch {
            return interaction.editReply("Could not parse RSS feed. Check the URL.");
          }
          const ch = interaction.options.getChannel("channel");
          const info = db.prepare("INSERT INTO social_feeds (guild_id, url, channel_id, last_guid) VALUES (?,?,?,?)").run(
            interaction.guildId,
            url,
            ch.id,
            null
          );
          return interaction.editReply(`RSS **#${info.lastInsertRowid}** added → ${ch}`);
        }

        if (sub === "removerss") {
          const id = interaction.options.getInteger("id");
          const row = db.prepare("SELECT * FROM social_feeds WHERE guild_id=? AND id=?").get(interaction.guildId, id);
          if (!row) return interaction.reply({ content: "Feed not found.", ephemeral: true });
          db.prepare("DELETE FROM social_feeds WHERE id=?").run(id);
          return interaction.reply({ content: `Removed feed \`${id}\` (${row.url})`, ephemeral: true });
        }

        if (sub === "test") {
          const id = interaction.options.getInteger("id");
          const row = db.prepare("SELECT * FROM social_feeds WHERE guild_id=? AND id=?").get(interaction.guildId, id);
          if (!row) return interaction.reply({ content: "Feed not found.", ephemeral: true });
          await interaction.deferReply({ ephemeral: true });
          try {
            const feed = await parser.parseURL(row.url);
            const item = feed.items?.[0];
            return interaction.editReply(item ? `Latest: **${item.title}**\n${item.link || row.url}` : "Feed empty.");
          } catch (e) {
            return interaction.editReply(`Feed error: ${e.message}`);
          }
        }

        const rows = db.prepare("SELECT id, url, channel_id FROM social_feeds WHERE guild_id=?").all(interaction.guildId);
        return interaction.reply({
          content: rows.map((r) => `\`${r.id}\` <#${r.channel_id}> – ${r.url}`).join("\n") || "No feeds.",
          ephemeral: true,
        });
      },
    },
  ];
}

function onUnload() {
  job?.stop();
}

module.exports = { id: "social", onLoad, onUnload, getSlashCommands };
