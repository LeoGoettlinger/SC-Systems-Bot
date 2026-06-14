const { SlashCommandBuilder } = require("discord.js");
const { getDb } = require("../../core/database");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");

function balance(guildId, userId) {
  return getDb().prepare("SELECT balance FROM economy WHERE guild_id=? AND user_id=?").get(guildId, userId)?.balance ?? 0;
}

function addBalance(guildId, userId, amount) {
  const db = getDb();
  const row = db.prepare("SELECT balance FROM economy WHERE guild_id=? AND user_id=?").get(guildId, userId);
  const next = Math.max(0, (row?.balance ?? 0) + amount);
  if (!row) db.prepare("INSERT INTO economy (guild_id, user_id, balance) VALUES (?,?,?)").run(guildId, userId, next);
  else db.prepare("UPDATE economy SET balance=? WHERE guild_id=? AND user_id=?").run(next, guildId, userId);
  return next;
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("eco")
        .setDescription("Economy (Red + Multipurpose + discord-js-bot + Jumper shop)")
        .addSubcommand((s) => s.setName("balance").addUserOption((o) => o.setName("user")))
        .addSubcommand((s) => s.setName("daily"))
        .addSubcommand((s) => s.setName("work"))
        .addSubcommand((s) => s.setName("beg"))
        .addSubcommand((s) =>
          s
            .setName("pay")
            .addUserOption((o) => o.setName("user").setRequired(true))
            .addIntegerOption((o) => o.setName("amount").setRequired(true).setMinValue(1))
        )
        .addSubcommand((s) =>
          s.setName("rob").addUserOption((o) => o.setName("user").setRequired(true))
        )
        .addSubcommand((s) =>
          s
            .setName("deposit")
            .addIntegerOption((o) => o.setName("amount").setRequired(true).setMinValue(1))
        )
        .addSubcommand((s) =>
          s
            .setName("withdraw")
            .addIntegerOption((o) => o.setName("amount").setRequired(true).setMinValue(1))
        )
        .addSubcommand((s) => s.setName("bank"))
        .addSubcommand((s) =>
          s
            .setName("shop-add")
            .addStringOption((o) => o.setName("name").setRequired(true))
            .addIntegerOption((o) => o.setName("price").setRequired(true))
            .addRoleOption((o) => o.setName("role"))
        )
        .addSubcommand((s) =>
          s.setName("shop-buy").addIntegerOption((o) => o.setName("id").setRequired(true))
        )
        .addSubcommand((s) => s.setName("shop-list"))
        .addSubcommand((s) =>
          s.setName("gamble").addIntegerOption((o) => o.setName("amount").setRequired(true).setMinValue(10))
        ),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "economy");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const cfg = configManager.getModuleConfig(interaction.guildId, "economy");
        const sym = cfg.currency_symbol || "🪙";
        const db = getDb();
        const sub = interaction.options.getSubcommand();
        const uid = interaction.options.getUser("user")?.id || interaction.user.id;

        if (sub === "balance") {
          const b = balance(interaction.guildId, uid);
          const bank = db.prepare("SELECT amount FROM bank WHERE guild_id=? AND user_id=?").get(interaction.guildId, uid)?.amount ?? 0;
          return interaction.reply({ content: `${sym} Wallet: **${b}** | Bank: **${bank}**` });
        }
        if (sub === "daily") {
          const now = Date.now();
          let row = db.prepare("SELECT * FROM economy WHERE guild_id=? AND user_id=?").get(interaction.guildId, interaction.user.id);
          if (row?.last_daily && now - row.last_daily < 86400000) return interaction.reply({ content: "Come back tomorrow.", ephemeral: true });
          const amt = cfg.daily_amount || 250;
          if (!row) db.prepare("INSERT INTO economy (guild_id, user_id, balance, last_daily) VALUES (?,?,?,?)").run(interaction.guildId, interaction.user.id, amt, now);
          else {
            addBalance(interaction.guildId, interaction.user.id, amt);
            db.prepare("UPDATE economy SET last_daily=? WHERE guild_id=? AND user_id=?").run(now, interaction.guildId, interaction.user.id);
          }
          return interaction.reply({ content: `+${amt} ${sym}` });
        }
        if (sub === "work") {
          const earn = Math.floor(Math.random() * ((cfg.work_max || 200) - (cfg.work_min || 50) + 1)) + (cfg.work_min || 50);
          addBalance(interaction.guildId, interaction.user.id, earn);
          return interaction.reply({ content: `+${earn} ${sym}` });
        }
        if (sub === "beg") {
          const amt = Math.random() < 0.4 ? Math.floor(Math.random() * 40) + 5 : 0;
          if (amt) addBalance(interaction.guildId, interaction.user.id, amt);
          return interaction.reply({ content: amt ? `+${amt}` : "No luck." });
        }
        if (sub === "pay") {
          const amount = interaction.options.getInteger("amount");
          const target = interaction.options.getUser("user");
          if (balance(interaction.guildId, interaction.user.id) < amount) return interaction.reply({ content: "Not enough.", ephemeral: true });
          addBalance(interaction.guildId, interaction.user.id, -amount);
          addBalance(interaction.guildId, target.id, amount);
          return interaction.reply({ content: `Paid **${amount}** to ${target}` });
        }
        if (sub === "rob") {
          const target = interaction.options.getUser("user");
          const their = balance(interaction.guildId, target.id);
          if (their < 50) return interaction.reply({ content: "Target too poor.", ephemeral: true });
          if (Math.random() < 0.35) {
            const stolen = Math.floor(their * 0.15);
            addBalance(interaction.guildId, target.id, -stolen);
            addBalance(interaction.guildId, interaction.user.id, stolen);
            return interaction.reply({ content: `Stole **${stolen}**` });
          }
          const fine = Math.floor(balance(interaction.guildId, interaction.user.id) * 0.1) || 10;
          addBalance(interaction.guildId, interaction.user.id, -fine);
          return interaction.reply({ content: `Caught! -${fine}` });
        }
        if (sub === "deposit" || sub === "withdraw" || sub === "bank") {
          const row = db.prepare("SELECT amount FROM bank WHERE guild_id=? AND user_id=?").get(interaction.guildId, interaction.user.id);
          const bankBal = row?.amount ?? 0;
          if (sub === "bank") return interaction.reply({ content: `Bank: **${bankBal}** | Wallet: **${balance(interaction.guildId, interaction.user.id)}**` });
          const amount = interaction.options.getInteger("amount");
          if (sub === "deposit") {
            if (balance(interaction.guildId, interaction.user.id) < amount) return interaction.reply({ content: "Not enough.", ephemeral: true });
            addBalance(interaction.guildId, interaction.user.id, -amount);
            if (row) db.prepare("UPDATE bank SET amount=amount+? WHERE guild_id=? AND user_id=?").run(amount, interaction.guildId, interaction.user.id);
            else db.prepare("INSERT INTO bank (guild_id, user_id, amount) VALUES (?,?,?)").run(interaction.guildId, interaction.user.id, amount);
            return interaction.reply({ content: `Deposited **${amount}**` });
          }
          if (bankBal < amount) return interaction.reply({ content: "Not enough in bank.", ephemeral: true });
          db.prepare("UPDATE bank SET amount=amount-? WHERE guild_id=? AND user_id=?").run(amount, interaction.guildId, interaction.user.id);
          addBalance(interaction.guildId, interaction.user.id, amount);
          return interaction.reply({ content: `Withdrew **${amount}**` });
        }
        if (sub.startsWith("shop")) {
          if (sub === "shop-add") {
            if (!interaction.memberPermissions.has("Administrator")) return interaction.reply({ content: "Admin only.", ephemeral: true });
            const name = interaction.options.getString("name");
            const price = interaction.options.getInteger("price");
            const role = interaction.options.getRole("role");
            db.prepare("INSERT INTO shop_items (guild_id, name, price, role_id) VALUES (?,?,?,?)").run(
              interaction.guildId,
              name,
              price,
              role?.id || null
            );
            return interaction.reply({ content: `Added **${name}**`, ephemeral: true });
          }
          if (sub === "shop-list") {
            const items = db.prepare("SELECT id, name, price FROM shop_items WHERE guild_id=?").all(interaction.guildId);
            return interaction.reply({ content: items.map((i) => `\`${i.id}\` ${i.name} – ${i.price}`).join("\n") || "Empty.", ephemeral: true });
          }
          const id = interaction.options.getInteger("id");
          const item = db.prepare("SELECT * FROM shop_items WHERE guild_id=? AND id=?").get(interaction.guildId, id);
          if (!item) return interaction.reply({ content: "Not found.", ephemeral: true });
          if (balance(interaction.guildId, interaction.user.id) < item.price) return interaction.reply({ content: "Not enough.", ephemeral: true });
          addBalance(interaction.guildId, interaction.user.id, -item.price);
          if (item.role_id) await interaction.member.roles.add(item.role_id).catch(() => {});
          return interaction.reply({ content: `Bought **${item.name}**` });
        }
        if (sub === "gamble") {
          const amount = interaction.options.getInteger("amount");
          if (balance(interaction.guildId, interaction.user.id) < amount) return interaction.reply({ content: "Not enough.", ephemeral: true });
          const win = Math.random() < 0.45;
          addBalance(interaction.guildId, interaction.user.id, win ? amount : -amount);
          return interaction.reply({ content: win ? `Won **${amount * 2}**!` : `Lost **${amount}**` });
        }
      },
    },
  ];
}

function getPrefixCommands() {
  return {
    balance: async (msg) => {
      const g = moduleGuard(msg.guild.id, "economy");
      if (!g.ok) return msg.reply(g.message);
      return msg.reply(`**${balance(msg.guild.id, msg.author.id)}** coins`);
    },
  };
}

module.exports = { id: "economy", getSlashCommands, getPrefixCommands };
