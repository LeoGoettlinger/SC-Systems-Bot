const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  AttachmentBuilder,
} = require("discord.js");
const { getDb } = require("../../core/database");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const i18n = require("../../core/i18n");

function ticketCfg(guildId) {
  return configManager.getModuleConfig(guildId, "tickets");
}

function supportRole(guild, cfg) {
  if (cfg.support_role_id) return guild.roles.cache.get(cfg.support_role_id);
  if (cfg.support_role_name) return guild.roles.cache.find((r) => r.name === cfg.support_role_name);
  return null;
}

function isStaff(member, cfg, ticketRow) {
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  const role = supportRole(member.guild, cfg);
  if (role && member.roles.cache.has(role.id)) return true;
  if (ticketRow?.claimed_by === member.id) return true;
  return false;
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("ticket")
        .setDescription("Support tickets (SupportBot port)")
        .addSubcommand((s) =>
          s
            .setName("setup")
            .setDescription("Configure category & support role")
            .addChannelOption((o) => o.setName("category").addChannelTypes(ChannelType.GuildCategory).setRequired(true))
            .addRoleOption((o) => o.setName("support_role").setDescription("Staff role for tickets"))
        )
        .addSubcommand((s) => s.setName("panel").setDescription("Post ticket panel"))
        .addSubcommand((s) => s.setName("close").setDescription("Close this ticket"))
        .addSubcommand((s) => s.setName("claim").setDescription("Claim ticket"))
        .addSubcommand((s) =>
          s.setName("add").addUserOption((o) => o.setName("user").setRequired(true))
        )
        .addSubcommand((s) => s.setName("transcript").setDescription("Export transcript"))
        .addSubcommand((s) =>
          s.setName("rename").addStringOption((o) => o.setName("name").setRequired(true))
        )
        .addSubcommand((s) =>
          s
            .setName("priority")
            .addStringOption((o) =>
              o.setRequired(true).addChoices(
                { name: "low", value: "low" },
                { name: "normal", value: "normal" },
                { name: "high", value: "high" }
              )
            )
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "tickets");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const sub = interaction.options.getSubcommand();
        const cfg = ticketCfg(interaction.guildId);
        const db = getDb();

        if (sub === "setup") {
          if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
            return interaction.reply({ content: i18n.t(interaction.guildId, "no_permission"), ephemeral: true });
          }
          const sc = configManager.getServerConfig(interaction.guildId);
          sc.modules = sc.modules || {};
          sc.modules.tickets = sc.modules.tickets || { config: {} };
          sc.modules.tickets.config.category_name = interaction.options.getChannel("category").name;
          const role = interaction.options.getRole("support_role");
          if (role) sc.modules.tickets.config.support_role_id = role.id;
          configManager.saveServerConfig(interaction.guildId, sc);
          return interaction.reply({ content: "Ticket system configured.", ephemeral: true });
        }

        if (sub === "panel") {
          if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
            return interaction.reply({ content: i18n.t(interaction.guildId, "no_permission"), ephemeral: true });
          }
          const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId("sc_ticket_open").setLabel("Open Ticket").setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId("sc_ticket_close").setLabel("Close").setStyle(ButtonStyle.Danger)
          );
          const embed = new EmbedBuilder()
            .setTitle("Support")
            .setDescription(cfg.panel_message || "Click **Open Ticket** to contact staff.")
            .setColor(0x5865f2);
          return interaction.reply({ embeds: [embed], components: [row] });
        }

        const row = db.prepare("SELECT * FROM tickets WHERE channel_id=? AND status='open'").get(interaction.channelId);
        if (["close", "claim", "add", "transcript", "rename", "priority"].includes(sub) && !row) {
          return interaction.reply({ content: "Not an open ticket channel.", ephemeral: true });
        }

        if (sub === "close") {
          if (!isStaff(interaction.member, cfg, row) && row.owner_id !== interaction.user.id) {
            return interaction.reply({ content: i18n.t(interaction.guildId, "no_permission"), ephemeral: true });
          }
          db.prepare("UPDATE tickets SET status='closed' WHERE channel_id=?").run(interaction.channelId);
          await interaction.channel.permissionOverwrites.edit(row.owner_id, { ViewChannel: false }).catch(() => {});
          const embed = new EmbedBuilder()
            .setDescription(`Ticket closed by ${interaction.user}`)
            .setColor(0xed4245);
          await interaction.reply({ embeds: [embed] });
          if (cfg.auto_delete_seconds) {
            setTimeout(() => interaction.channel.delete("Ticket closed").catch(() => {}), cfg.auto_delete_seconds * 1000);
          }
          return;
        }

        if (sub === "claim") {
          if (!isStaff(interaction.member, cfg, row)) {
            return interaction.reply({ content: i18n.t(interaction.guildId, "no_permission"), ephemeral: true });
          }
          db.prepare("UPDATE tickets SET claimed_by=? WHERE channel_id=?").run(interaction.user.id, interaction.channelId);
          await interaction.channel.setTopic(`Claimed by ${interaction.user.tag} · Owner: <@${row.owner_id}>`).catch(() => {});
          return interaction.reply({ content: `Claimed by ${interaction.user}` });
        }

        if (sub === "add") {
          if (!isStaff(interaction.member, cfg, row)) {
            return interaction.reply({ content: i18n.t(interaction.guildId, "no_permission"), ephemeral: true });
          }
          const user = interaction.options.getUser("user");
          await interaction.channel.permissionOverwrites.edit(user.id, {
            ViewChannel: true,
            SendMessages: true,
          });
          return interaction.reply({ content: `Added ${user}` });
        }

        if (sub === "rename") {
          const name = interaction.options.getString("name");
          await interaction.channel.setName(`ticket-${name}`.slice(0, 100));
          return interaction.reply({ content: `Renamed to **${name}**` });
        }

        if (sub === "priority") {
          const p = interaction.options.getString("priority");
          db.prepare("UPDATE tickets SET priority=? WHERE channel_id=?").run(p, interaction.channelId);
          const emoji = p === "high" ? "🔴" : p === "low" ? "🟢" : "🟡";
          return interaction.reply({ content: `Priority: ${emoji} **${p}**` });
        }

        if (sub === "transcript") {
          await interaction.deferReply({ ephemeral: true });
          let lastId;
          const lines = [];
          for (let i = 0; i < 5; i++) {
            const batch = await interaction.channel.messages.fetch({ limit: 100, before: lastId }).catch(() => null);
            if (!batch?.size) break;
            for (const m of batch.values()) {
              lines.unshift(`[${m.createdAt.toISOString()}] ${m.author.tag}: ${m.content || "(embed/attachment)"}`);
            }
            lastId = batch.first()?.id;
            if (batch.size < 100) break;
          }
          const buf = Buffer.from(lines.join("\n") || "Empty", "utf8");
          const logCh = cfg.transcript_channel_id && interaction.guild.channels.cache.get(cfg.transcript_channel_id);
          if (logCh?.isTextBased()) {
            await logCh.send({
              content: `Transcript: ${interaction.channel.name} by ${interaction.user}`,
              files: [new AttachmentBuilder(buf, { name: `transcript-${interaction.channelId}.txt` })],
            });
          }
          return interaction.editReply({
            content: logCh ? "Transcript uploaded to log channel." : "Transcript ready.",
            files: [new AttachmentBuilder(buf, { name: `transcript-${interaction.channelId}.txt` })],
          });
        }
      },
    },
  ];
}

function registerEvents(client) {
  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isButton()) return;
    const g = moduleGuard(interaction.guildId, "tickets");
    if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true }).catch(() => {});

    if (interaction.customId === "sc_ticket_close") {
      const row = getDb().prepare("SELECT * FROM tickets WHERE channel_id=? AND status='open'").get(interaction.channelId);
      if (!row) return interaction.reply({ content: "Not a ticket.", ephemeral: true });
      const cfg = ticketCfg(interaction.guildId);
      if (!isStaff(interaction.member, cfg, row) && row.owner_id !== interaction.user.id) {
        return interaction.reply({ content: i18n.t(interaction.guildId, "no_permission"), ephemeral: true });
      }
      getDb().prepare("UPDATE tickets SET status='closed' WHERE channel_id=?").run(interaction.channelId);
      await interaction.reply({ content: "Ticket closed." });
      await interaction.channel.permissionOverwrites.edit(row.owner_id, { ViewChannel: false }).catch(() => {});
      return;
    }

    if (interaction.customId !== "sc_ticket_open") return;

    const cfg = ticketCfg(interaction.guildId);
    const open = getDb()
      .prepare("SELECT COUNT(*) as c FROM tickets WHERE guild_id=? AND owner_id=? AND status='open'")
      .get(interaction.guildId, interaction.user.id).c;
    if (open >= (cfg.max_open_per_user || 1)) {
      return interaction.reply({ content: "You already have an open ticket.", ephemeral: true });
    }

    const cat = interaction.guild.channels.cache.find(
      (c) => c.name === cfg.category_name && c.type === ChannelType.GuildCategory
    );
    const overwrites = [
      { id: interaction.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: interaction.user.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles],
      },
    ];
    const role = supportRole(interaction.guild, cfg);
    if (role) {
      overwrites.push({
        id: role.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageMessages],
      });
    }

    const ch = await interaction.guild.channels.create({
      name: `ticket-${interaction.user.username}`.slice(0, 100),
      type: ChannelType.GuildText,
      parent: cat?.id,
      topic: `Owner: ${interaction.user.tag} · Priority: normal`,
      permissionOverwrites: overwrites,
    });

    getDb()
      .prepare("INSERT INTO tickets (guild_id, channel_id, owner_id, status, priority, created_at) VALUES (?,?,?,?,?,?)")
      .run(interaction.guildId, ch.id, interaction.user.id, "open", "normal", Date.now());

    const closeRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("sc_ticket_close").setLabel("Close Ticket").setStyle(ButtonStyle.Danger)
    );
    await interaction.reply({ content: `Ticket: ${ch}`, ephemeral: true });
    await ch.send({
      content: `Welcome ${interaction.user}! ${role ? `${role} will assist you.` : "Staff will be with you shortly."}`,
      components: [closeRow],
    });
  });
}

module.exports = { id: "tickets", getSlashCommands, registerEvents };
