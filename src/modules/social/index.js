const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const Parser = require("rss-parser");
const { CronJob } = require("cron");
const { getDb } = require("../../core/database");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

const parser = new Parser();
let job;

function onLoad(client) {
  job = new CronJob("*/5 * * * *", () => checkFeeds(client), null, true);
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
      if (!item?.guid || item.guid === row.last_guid) continue;
      const cfg = configManager.getModuleConfig(row.guild_id, "social");
      const msg = (cfg.default_message || "**{title}**\n{link}")
        .replace("{title}", item.title || "Update")
        .replace("{link}", item.link || row.url);
      await ch.send({ content: msg });
      getDb().prepare("UPDATE social_feeds SET last_guid=? WHERE id=?").run(item.guid, row.id);
    } catch {
      /* skip bad feed */
    }
  }
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("social")
        .setDescription("RSS / social announcements (Multipurpose social log port)")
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
        .addSubcommand((s) => s.setName("list")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "social");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const db = getDb();
        const sub = interaction.options.getSubcommand();
        if (sub === "addrss") {
          const url = interaction.options.getString("url");
          const ch = interaction.options.getChannel("channel");
          db.prepare("INSERT INTO social_feeds (guild_id, url, channel_id) VALUES (?,?,?)").run(
            interaction.guildId,
            url,
            ch.id
          );
          return interaction.reply({ content: `RSS added → ${ch}`, ephemeral: true });
        }
        if (sub === "removerss") {
          db.prepare("DELETE FROM social_feeds WHERE guild_id=? AND id=?").run(
            interaction.guildId,
            interaction.options.getInteger("id")
          );
          return interaction.reply({ content: "Removed.", ephemeral: true });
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
