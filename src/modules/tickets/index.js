const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require("discord.js");
const { getDb } = require("../../core/database");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("ticket")
        .setDescription("Support tickets")
        .addSubcommand((s) => s.setName("panel").setDescription("Post ticket panel"))
        .addSubcommand((s) => s.setName("close").setDescription("Close this ticket"))
        .addSubcommand((s) => s.setName("claim").setDescription("Claim ticket"))
        .addSubcommand((s) =>
          s
            .setName("add")
            .setDescription("Add user to ticket")
            .addUserOption((o) => o.setName("user").setRequired(true))
        )
        .addSubcommand((s) => s.setName("transcript").setDescription("Export ticket transcript"))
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
        const cfg = configManager.getModuleConfig(interaction.guildId, "tickets");

        if (sub === "panel") {
          if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
            return interaction.reply({ content: "Admin only.", ephemeral: true });
          }
          const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId("sc_ticket_open").setLabel("Open Ticket").setStyle(ButtonStyle.Primary)
          );
          return interaction.reply({
            content: "**Support** – Click to open a ticket.",
            components: [row],
          });
        }
        if (sub === "close") {
          const row = getDb().prepare("SELECT * FROM tickets WHERE channel_id=? AND status='open'").get(interaction.channelId);
          if (!row) return interaction.reply({ content: "Not a ticket channel.", ephemeral: true });
          getDb().prepare("UPDATE tickets SET status='closed' WHERE channel_id=?").run(interaction.channelId);
          await interaction.channel.permissionOverwrites.edit(row.owner_id, { ViewChannel: false });
          return interaction.reply({ content: "Ticket closed." });
        }
        if (sub === "claim") {
          return interaction.reply({ content: `Ticket claimed by ${interaction.user}`, ephemeral: false });
        }
        if (sub === "add") {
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
          const emoji = p === "high" ? "🔴" : p === "low" ? "🟢" : "🟡";
          return interaction.reply({ content: `Priority: ${emoji} **${p}**` });
        }
        if (sub === "transcript") {
          const msgs = await interaction.channel.messages.fetch({ limit: 100 });
          const lines = [...msgs.values()]
            .reverse()
            .map((m) => `[${m.createdAt.toISOString()}] ${m.author.tag}: ${m.content}`);
          const fs = require("fs");
          const path = require("path");
          const dir = path.join(require("../../core/paths").DATA, "transcripts");
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          const file = path.join(dir, `${interaction.channelId}-${Date.now()}.txt`);
          fs.writeFileSync(file, lines.join("\n"));
          return interaction.reply({ content: `Transcript saved: \`${path.basename(file)}\``, ephemeral: true });
        }
      },
    },
  ];
}

function registerEvents(client) {
  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isButton() || interaction.customId !== "sc_ticket_open") return;
    const g = moduleGuard(interaction.guildId, "tickets");
    if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
    const cfg = configManager.getModuleConfig(interaction.guildId, "tickets");
    const open = getDb()
      .prepare("SELECT COUNT(*) as c FROM tickets WHERE guild_id=? AND owner_id=? AND status='open'")
      .get(interaction.guildId, interaction.user.id).c;
    if (open >= (cfg.max_open_per_user || 1)) {
      return interaction.reply({ content: "You already have an open ticket.", ephemeral: true });
    }
    const cat = interaction.guild.channels.cache.find((c) => c.name === cfg.category_name && c.type === ChannelType.GuildCategory);
    const ch = await interaction.guild.channels.create({
      name: `ticket-${interaction.user.username}`,
      type: ChannelType.GuildText,
      parent: cat?.id,
      permissionOverwrites: [
        { id: interaction.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      ],
    });
    getDb()
      .prepare("INSERT INTO tickets (guild_id, channel_id, owner_id, created_at) VALUES (?,?,?,?)")
      .run(interaction.guildId, ch.id, interaction.user.id, Date.now());
    await interaction.reply({ content: `Ticket: ${ch}`, ephemeral: true });
    ch.send(`Welcome ${interaction.user}! Support will be with you shortly.`);
  });
}

module.exports = { id: "tickets", getSlashCommands, registerEvents };
