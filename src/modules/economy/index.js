const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const { getDb } = require("../../core/database");
const logger = require("../../core/logger");

const DB_ECONOMY = "economy";
const DB_SHOP = "shop_items";
const DB_INVENTORY = "inventory";
const DB_BANK = "bank";
const DB_DAILY = "daily_rewards";
const DB_GAMES = "game_stats";

const CURRENCY_DEFAULTS = {
  name: "Coins",
  emoji: "💰",
  daily_min: 50,
  daily_max: 120,
  work_min: 100,
  work_max: 300,
  slot_cost: 50,
  dice_cost: 20,
  guess_cost: 20,
  rps_cost: 20,
  roulette_cost: 50,
  max_coins: 1000000,
  max_items_per_user: 200,
  max_item_price: 1000000,
  max_items_per_server: 300,
};

function initDatabase() {
  try {
    getDb().exec(`
      CREATE TABLE IF NOT EXISTS ${DB_ECONOMY} (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        balance INTEGER NOT NULL DEFAULT 0,
        bank INTEGER NOT NULL DEFAULT 0,
        total_earned INTEGER NOT NULL DEFAULT 0,
        total_spent INTEGER NOT NULL DEFAULT 0,
        last_daily INTEGER,
        last_work INTEGER,
        daily_streak INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS ${DB_SHOP} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        price INTEGER NOT NULL,
        type TEXT NOT NULL DEFAULT 'role',
        role_id TEXT,
        use_message TEXT,
        buy_message TEXT,
        destroy_on_use INTEGER NOT NULL DEFAULT 0,
        use_on_buy INTEGER NOT NULL DEFAULT 0,
        can_buy_multiple INTEGER NOT NULL DEFAULT 1,
        stock INTEGER DEFAULT -1,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ${DB_INVENTORY} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 1,
        acquired_at INTEGER NOT NULL,
        FOREIGN KEY (item_id) REFERENCES ${DB_SHOP}(id)
      );
      CREATE TABLE IF NOT EXISTS ${DB_BANK} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        amount INTEGER NOT NULL DEFAULT 0,
        interest_rate REAL NOT NULL DEFAULT 0.01,
        last_interest INTEGER,
        created_at INTEGER NOT NULL,
        UNIQUE(guild_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS ${DB_DAILY} (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        streak INTEGER NOT NULL DEFAULT 0,
        last_claim INTEGER NOT NULL,
        PRIMARY KEY (guild_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS ${DB_GAMES} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        game_type TEXT NOT NULL,
        bet INTEGER NOT NULL,
        result TEXT NOT NULL,
        payout INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ec_guild ON ${DB_ECONOMY} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_shop_guild ON ${DB_SHOP} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_inv_user ON ${DB_INVENTORY} (guild_id, user_id);
      CREATE INDEX IF NOT EXISTS idx_bank_guild ON ${DB_BANK} (guild_id);
      CREATE INDEX IF NOT EXISTS idx_games_guild ON ${DB_GAMES} (guild_id);
    `);
  } catch (e) {
    logger.error("Failed to init economy database", { err: e.message });
  }
}

function getConfig(guildId) {
  const cfg = configManager.getModuleConfig(guildId, "economy");
  return { ...CURRENCY_DEFAULTS, ...cfg };
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("economy")
        .setDescription("Economy system (coins, shop, games, banking)")
        .addSubcommandGroup(g =>
          g.setName("balance")
            .setDescription("Check balances")
            .addSubcommand(s => s.setName("me").setDescription("Your balance"))
            .addSubcommand(s => s.setName("user").setDescription("Another user's balance").addUserOption(o => o.setName("user").setRequired(true))))
        .addSubcommandGroup(g =>
          g.setName("daily")
            .setDescription("Daily rewards")
            .addSubcommand(s => s.setName("claim").setDescription("Claim daily reward"))
            .addSubcommand(s => s.setName("streak").setDescription("Check your streak")))
        .addSubcommandGroup(g =>
          g.setName("work")
            .setDescription("Work for money")
            .addSubcommand(s => s.setName("do").setDescription("Work a shift"))
            .addSubcommand(s => s.setName("jobs").setDescription("List available jobs")))
        .addSubcommandGroup(g =>
          g.setName("shop")
            .setDescription("Server shop")
            .addSubcommand(s => s.setName("view").setDescription("View shop"))
            .addSubcommand(s => s.setName("buy").setDescription("Buy an item").addStringOption(o => o.setName("item").setRequired(true)).addIntegerOption(o => o.setName("quantity").setMinValue(1)))
            .addSubcommand(s => s.setName("sell").setDescription("Sell an item back").addStringOption(o => o.setName("item").setRequired(true)).addIntegerOption(o => o.setName("quantity").setMinValue(1)))
            .addSubcommand(s => s.setName("inventory").setDescription("View your inventory").addUserOption(o => o.setName("user"))))
        .addSubcommandGroup(g =>
          g.setName("admin")
            .setDescription("Admin economy commands")
            .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
            .addSubcommand(s => s.setName("give").setDescription("Give coins").addUserOption(o => o.setName("user").setRequired(true)).addIntegerOption(o => o.setName("amount").setRequired(true).setMinValue(1)))
            .addSubcommand(s => s.setName("take").setDescription("Take coins").addUserOption(o => o.setName("user").setRequired(true)).addIntegerOption(o => o.setName("amount").setRequired(true).setMinValue(1)))
            .addSubcommand(s => s.setName("set").setDescription("Set balance").addUserOption(o => o.setName("user").setRequired(true)).addIntegerOption(o => o.setName("amount").setRequired(true).setMinValue(0)))
            .addSubcommand(s => s.setName("reset").setDescription("Reset user economy").addUserOption(o => o.setName("user").setRequired(true)))
            .addSubcommand(s => s.setName("config").setDescription("Configure economy")
              .addStringOption(o => o.setName("currency_name").setDescription("Currency name"))
              .addStringOption(o => o.setName("currency_emoji").setDescription("Currency emoji"))
              .addIntegerOption(o => o.setName("daily_min").setDescription("Min daily").setMinValue(1))
              .addIntegerOption(o => o.setName("daily_max").setDescription("Max daily").setMinValue(1))
              .addIntegerOption(o => o.setName("work_min").setDescription("Min work").setMinValue(1))
              .addIntegerOption(o => o.setName("work_max").setDescription("Max work").setMinValue(1))))
        .addSubcommandGroup(g =>
          g.setName("games")
            .setDescription("Gambling games")
            .addSubcommand(s =>
              s.setName("slots")
                .setDescription("Play slots")
                .addIntegerOption(o => o.setName("bet").setDescription("Bet amount").setMinValue(1).setRequired(true)))
            .addSubcommand(s =>
              s.setName("dice")
                .setDescription("Roll dice")
                .addIntegerOption(o => o.setName("bet").setDescription("Bet amount").setMinValue(1).setRequired(true))
                .addIntegerOption(o => o.setName("sides").setDescription("Dice sides").setMinValue(2).setMaxValue(100).setRequired(false)))
            .addSubcommand(s =>
              s.setName("guess")
                .setDescription("Guess the number")
                .addIntegerOption(o => o.setName("bet").setDescription("Bet amount").setMinValue(1).setRequired(true))
                .addIntegerOption(o => o.setName("number").setDescription("Your guess (1-100)").setMinValue(1).setMaxValue(100).setRequired(true)))
            .addSubcommand(s =>
              s.setName("rps")
                .setDescription("Rock Paper Scissors")
                .addIntegerOption(o => o.setName("bet").setDescription("Bet amount").setMinValue(1).setRequired(true))
                .addStringOption(o => o.setName("choice").setDescription("Your choice").setRequired(true).addChoices(
                  { name: "Rock", value: "rock" },
                  { name: "Paper", value: "paper" },
                  { name: "Scissors", value: "scissors" }
                )))
            .addSubcommand(s =>
              s.setName("roulette")
                .setDescription("Roulette")
                .addIntegerOption(o => o.setName("bet").setDescription("Bet amount").setMinValue(1).setRequired(true))
                .addStringOption(o => o.setName("type").setDescription("Bet type").setRequired(true).addChoices(
                  { name: "Red", value: "red" },
                  { name: "Black", value: "black" },
                  { name: "Green (0)", value: "green" },
                  { name: "Even", value: "even" },
                  { name: "Odd", value: "odd" },
                  { name: "1-18", value: "low" },
                  { name: "19-36", value: "high" },
                  { name: "Number", value: "number" }
                ))
                .addIntegerOption(o => o.setName("number").setDescription("Number (0-36)").setMinValue(0).setMaxValue(36)))),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "economy");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });

        const subGroup = interaction.options.getSubcommandGroup();
        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;
        const userId = interaction.user.id;

        try {
          await ensureUser(guildId, userId);

          if (subGroup === "balance") {
            if (sub === "me") {
              const bal = await getBalance(guildId, userId);
              return showBalance(interaction, interaction.user, bal);
            }
            if (sub === "user") {
              const target = interaction.options.getUser("user");
              await ensureUser(guildId, target.id);
              const bal = await getBalance(guildId, target.id);
              return showBalance(interaction, target, bal);
            }
          }

          if (subGroup === "daily") {
            if (sub === "claim") {
              const result = await claimDaily(guildId, userId, getConfig(guildId));
              return interaction.reply(result);
            }
            if (sub === "streak") {
              const streak = await getStreak(guildId, userId);
              return interaction.reply({ content: `🔥 Your daily streak: **${streak}** day${streak !== 1 ? "s" : ""}`, ephemeral: true });
            }
          }

          if (subGroup === "work") {
            if (sub === "do") {
              const result = await doWork(guildId, userId, getConfig(guildId));
              return interaction.reply(result);
            }
            if (sub === "jobs") {
              return interaction.reply({ content: "💼 Available jobs: `Cashier`, `Developer`, `Streamer`, `Artist`, `Writer`, `Mechanic`", ephemeral: true });
            }
          }

          if (subGroup === "shop") {
            if (sub === "view") {
              return showShop(interaction, guildId);
            }
            if (sub === "buy") {
              const itemName = interaction.options.getString("item");
              const quantity = interaction.options.getInteger("quantity") || 1;
              const result = await buyItem(guildId, userId, itemName, quantity);
              return interaction.reply(result);
            }
            if (sub === "sell") {
              const itemName = interaction.options.getString("item");
              const quantity = interaction.options.getInteger("quantity") || 1;
              const result = await sellItem(guildId, userId, itemName, quantity);
              return interaction.reply(result);
            }
            if (sub === "inventory") {
              const target = interaction.options.getUser("user") || interaction.user;
              await ensureUser(guildId, target.id);
              return showInventory(interaction, target, guildId);
            }
          }

          if (subGroup === "admin") {
            if (sub === "give") {
              const target = interaction.options.getUser("user");
              const amount = interaction.options.getInteger("amount");
              await addBalance(guildId, target.id, amount);
              return interaction.reply({ content: `✅ Gave ${formatCoins(amount, guildId)} to ${target}`, ephemeral: true });
            }
            if (sub === "take") {
              const target = interaction.options.getUser("user");
              const amount = interaction.options.getInteger("amount");
              await removeBalance(guildId, target.id, amount);
              return interaction.reply({ content: `✅ Took ${formatCoins(amount, guildId)} from ${target}`, ephemeral: true });
            }
            if (sub === "set") {
              const target = interaction.options.getUser("user");
              const amount = interaction.options.getInteger("amount");
              await setBalance(guildId, target.id, amount);
              return interaction.reply({ content: `✅ Set ${target}'s balance to ${formatCoins(amount, guildId)}`, ephemeral: true });
            }
            if (sub === "reset") {
              const target = interaction.options.getUser("user");
              await resetEconomy(guildId, target.id);
              return interaction.reply({ content: `✅ Reset ${target}'s economy`, ephemeral: true });
            }
            if (sub === "config") {
              const cfg = configManager.getServerConfig(guildId);
              cfg.modules = cfg.modules || {};
              cfg.modules.economy = cfg.modules.economy || { config: {} };
              const c = cfg.modules.economy.config;

              const currencyName = interaction.options.getString("currency_name");
              const currencyEmoji = interaction.options.getString("currency_emoji");
              const dailyMin = interaction.options.getInteger("daily_min");
              const dailyMax = interaction.options.getInteger("daily_max");
              const workMin = interaction.options.getInteger("work_min");
              const workMax = interaction.options.getInteger("work_max");

              if (currencyName) c.currency_name = currencyName;
              if (currencyEmoji) c.currency_emoji = currencyEmoji;
              if (dailyMin) c.daily_min = dailyMin;
              if (dailyMax) c.daily_max = dailyMax;
              if (workMin) c.work_min = workMin;
              if (workMax) c.work_max = workMax;

              configManager.saveServerConfig(guildId, cfg);
              return interaction.reply({ content: "✅ Economy configured", ephemeral: true });
            }
          }

          if (subGroup === "games") {
            if (sub === "slots") {
              const bet = interaction.options.getInteger("bet");
              return playSlots(interaction, guildId, userId, bet);
            }
            if (sub === "dice") {
              const bet = interaction.options.getInteger("bet");
              const sides = interaction.options.getInteger("sides") || 6;
              return playDice(interaction, guildId, userId, bet, sides);
            }
            if (sub === "guess") {
              const bet = interaction.options.getInteger("bet");
              const number = interaction.options.getInteger("number");
              return playGuess(interaction, guildId, userId, bet, number);
            }
            if (sub === "rps") {
              const bet = interaction.options.getInteger("bet");
              const choice = interaction.options.getString("choice");
              return playRPS(interaction, guildId, userId, bet, choice);
            }
            if (sub === "roulette") {
              const bet = interaction.options.getInteger("bet");
              const type = interaction.options.getString("type");
              const number = interaction.options.getInteger("number");
              return playRoulette(interaction, guildId, userId, bet, type, number);
            }
          }
        } catch (e) {
          logger.error("Economy command error", { err: e.message, stack: e.stack });
          return interaction.reply({ content: "❌ An error occurred", ephemeral: true });
        }
      },
    },
  ];
}

async function ensureUser(guildId, userId) {
  const db = getDb();
  const exists = db.prepare(`SELECT 1 FROM ${DB_ECONOMY} WHERE guild_id = ? AND user_id = ?`).get(guildId, userId);
  if (!exists) {
    db.prepare(`INSERT INTO ${DB_ECONOMY} (guild_id, user_id, balance, bank, created_at, updated_at) VALUES (?, ?, 0, 0, ?, ?)`).run(guildId, userId, Date.now(), Date.now());
    db.prepare(`INSERT INTO ${DB_BANK} (guild_id, user_id, amount, created_at) VALUES (?, ?, 0, ?)`).run(guildId, userId, Date.now());
    db.prepare(`INSERT INTO ${DB_DAILY} (guild_id, user_id, streak, last_claim) VALUES (?, ?, 0, 0)`).run(guildId, userId);
  }
}

async function getBalance(guildId, userId) {
  const db = getDb();
  const eco = db.prepare(`SELECT balance, bank FROM ${DB_ECONOMY} WHERE guild_id = ? AND user_id = ?`).get(guildId, userId);
  return eco || { balance: 0, bank: 0 };
}

function formatCoins(amount, guildId) {
  const cfg = getConfig(guildId);
  return `${cfg.emoji} ${amount.toLocaleString()} ${cfg.name}`;
}

function showBalance(interaction, user, balance) {
  const cfg = getConfig(interaction.guildId);
  const embed = new EmbedBuilder()
    .setTitle(`${user.username}'s Balance`)
    .setThumbnail(user.displayAvatarURL())
    .setColor("#FFD700")
    .addFields(
      { name: "💳 Wallet", value: formatCoins(balance.balance, interaction.guildId), inline: true },
      { name: "🏦 Bank", value: formatCoins(balance.bank, interaction.guildId), inline: true },
      { name: "💰 Total", value: formatCoins(balance.balance + balance.bank, interaction.guildId), inline: true },
    );
  return interaction.reply({ embeds: [embed], ephemeral: true });
}

async function claimDaily(guildId, userId, config) {
  const db = getDb();
  const daily = db.prepare(`SELECT * FROM ${DB_DAILY} WHERE guild_id = ? AND user_id = ?`).get(guildId, userId);
  const now = Date.now();
  const lastClaim = daily.last_claim || 0;
  const dayMs = 86400000;

  if (now - lastClaim < dayMs) {
    const nextClaim = lastClaim + dayMs;
    return { content: `⏰ Already claimed! Next claim <t:${Math.floor(nextClaim / 1000)}:R>`, ephemeral: true };
  }

  let newStreak = daily.streak;
  if (now - lastClaim < dayMs * 2) {
    newStreak += 1;
  } else {
    newStreak = 1;
  }

  const baseAmount = Math.floor(Math.random() * (config.daily_max - config.daily_min + 1)) + config.daily_min;
  let multiplier = 1;
  if (newStreak >= 7) multiplier = 4;
  else if (newStreak >= 6) multiplier = 2.5;
  else if (newStreak >= 5) multiplier = 1.8;
  else if (newStreak >= 4) multiplier = 1.4;
  else if (newStreak >= 3) multiplier = 1.2;
  else if (newStreak >= 2) multiplier = 1.1;

  const amount = Math.floor(baseAmount * multiplier);
  db.prepare(`UPDATE ${DB_ECONOMY} SET balance = balance + ?, total_earned = total_earned + ?, updated_at = ? WHERE guild_id = ? AND user_id = ?`).run(amount, amount, now, guildId, userId);
  db.prepare(`UPDATE ${DB_DAILY} SET streak = ?, last_claim = ? WHERE guild_id = ? AND user_id = ?`).run(newStreak, now, guildId, userId);

  return { content: `✅ Daily claimed! ${formatCoins(amount, guildId)} (${newStreak} day streak, ${multiplier}x multiplier)`, ephemeral: true };
}

async function getStreak(guildId, userId) {
  const db = getDb();
  const daily = db.prepare(`SELECT streak FROM ${DB_DAILY} WHERE guild_id = ? AND user_id = ?`).get(guildId, userId);
  return daily?.streak || 0;
}

async function doWork(guildId, userId, config) {
  const db = getDb();
  const eco = db.prepare(`SELECT last_work FROM ${DB_ECONOMY} WHERE guild_id = ? AND user_id = ?`).get(guildId, userId);
  const now = Date.now();
  const cooldown = 3600000;

  if (eco.last_work && now - eco.last_work < cooldown) {
    return { content: `⏰ Work again <t:${Math.floor((eco.last_work + cooldown) / 1000)}:R>`, ephemeral: true };
  }

  const jobs = [
    { name: "Cashier", min: 100, max: 200 },
    { name: "Developer", min: 300, max: 500 },
    { name: "Streamer", min: 200, max: 400 },
    { name: "Artist", min: 150, max: 350 },
    { name: "Writer", min: 120, max: 280 },
    { name: "Mechanic", min: 180, max: 320 },
  ];
  const job = jobs[Math.floor(Math.random() * jobs.length)];
  const amount = Math.floor(Math.random() * (job.max - job.min + 1)) + job.min;

  db.prepare(`UPDATE ${DB_ECONOMY} SET balance = balance + ?, total_earned = total_earned + ?, last_work = ?, updated_at = ? WHERE guild_id = ? AND user_id = ?`).run(amount, amount, now, now, guildId, userId);

  return { content: `💼 Worked as **${job.name}** and earned ${formatCoins(amount, guildId)}!`, ephemeral: true };
}

async function showShop(interaction, guildId) {
  const db = getDb();
  const items = db.prepare(`SELECT * FROM ${DB_SHOP} WHERE guild_id = ? AND enabled = 1 AND (stock = -1 OR stock > 0) ORDER BY price ASC`).all(guildId);

  if (!items.length) {
    return interaction.reply({ content: "🛒 Shop is empty", ephemeral: true });
  }

  const embed = new EmbedBuilder()
    .setTitle("🛒 Server Shop")
    .setColor("#FFD700")
    .setDescription(items.map(item => {
      const stockText = item.stock === -1 ? "∞" : item.stock;
      return `\`${item.id}\` **${item.name}** - ${formatCoins(item.price, guildId)} (Stock: ${stockText})\n${item.description ? `> ${item.description}` : ""}`;
    }).join("\n\n"))
    .setFooter({ text: "Use /economy shop buy <item> [quantity]" });

  return interaction.reply({ embeds: [embed], ephemeral: true });
}

async function buyItem(guildId, userId, itemName, quantity) {
  const db = getDb();
  const item = db.prepare(`SELECT * FROM ${DB_SHOP} WHERE guild_id = ? AND (name = ? OR id = ?) AND enabled = 1`).get(guildId, itemName, parseInt(itemName) || -1);
  if (!item) return { content: "❌ Item not found", ephemeral: true };

  if (item.stock !== -1 && item.stock < quantity) {
    return { content: `❌ Not enough stock (${item.stock} left)`, ephemeral: true };
  }

  const totalPrice = item.price * quantity;
  const balance = await getBalance(guildId, userId);
  if (balance.balance < totalPrice) {
    return { content: `❌ Insufficient funds. Need ${formatCoins(totalPrice, guildId)}`, ephemeral: true };
  }

  if (!item.can_buy_multiple && quantity > 1) {
    return { content: "❌ Can only buy one of this item", ephemeral: true };
  }

  const existing = db.prepare(`SELECT * FROM ${DB_INVENTORY} WHERE guild_id = ? AND user_id = ? AND item_id = ?`).get(guildId, userId, item.id);
  if (existing && !item.can_buy_multiple) {
    return { content: "❌ You already own this item", ephemeral: true };
  }

  db.prepare(`UPDATE ${DB_ECONOMY} SET balance = balance - ?, total_spent = total_spent + ?, updated_at = ? WHERE guild_id = ? AND user_id = ?`).run(totalPrice, totalPrice, Date.now(), guildId, userId);

  if (existing) {
    db.prepare(`UPDATE ${DB_INVENTORY} SET quantity = quantity + ? WHERE id = ?`).run(quantity, existing.id);
  } else {
    db.prepare(`INSERT INTO ${DB_INVENTORY} (guild_id, user_id, item_id, quantity, acquired_at) VALUES (?, ?, ?, ?, ?)`).run(guildId, userId, item.id, quantity, Date.now());
  }

  if (item.stock !== -1) {
    db.prepare(`UPDATE ${DB_SHOP} SET stock = stock - ? WHERE id = ?`).run(quantity, item.id);
  }

  if (item.use_on_buy) {
    await useItem(guildId, userId, item.id, quantity);
  }

  return { content: `✅ Bought **${quantity}x ${item.name}** for ${formatCoins(totalPrice, guildId)}`, ephemeral: true };
}

async function sellItem(guildId, userId, itemName, quantity) {
  const db = getDb();
  const item = db.prepare(`SELECT * FROM ${DB_SHOP} WHERE guild_id = ? AND (name = ? OR id = ?)`).get(guildId, itemName, parseInt(itemName) || -1);
  if (!item) return { content: "❌ Item not found", ephemeral: true };

  const inv = db.prepare(`SELECT * FROM ${DB_INVENTORY} WHERE guild_id = ? AND user_id = ? AND item_id = ?`).get(guildId, userId, item.id);
  if (!inv || inv.quantity < quantity) {
    return { content: "❌ You don't have enough of this item", ephemeral: true };
  }

  const sellPrice = Math.floor(item.price * 0.5 * quantity);
  db.prepare(`UPDATE ${DB_ECONOMY} SET balance = balance + ?, updated_at = ? WHERE guild_id = ? AND user_id = ?`).run(sellPrice, Date.now(), guildId, userId);

  if (inv.quantity === quantity) {
    db.prepare(`DELETE FROM ${DB_INVENTORY} WHERE id = ?`).run(inv.id);
  } else {
    db.prepare(`UPDATE ${DB_INVENTORY} SET quantity = quantity - ? WHERE id = ?`).run(quantity, inv.id);
  }

  if (item.stock !== -1) {
    db.prepare(`UPDATE ${DB_SHOP} SET stock = stock + ? WHERE id = ?`).run(quantity, item.id);
  }

  return { content: `✅ Sold **${quantity}x ${item.name}** for ${formatCoins(sellPrice, guildId)} (50% value)`, ephemeral: true };
}

async function showInventory(interaction, user, guildId) {
  const db = getDb();
  const items = db.prepare(`
    SELECT i.*, s.name, s.description, s.price, s.type, s.role_id
    FROM ${DB_INVENTORY} i
    JOIN ${DB_SHOP} s ON i.item_id = s.id
    WHERE i.guild_id = ? AND i.user_id = ?
  `).all(guildId, user.id);

  if (!items.length) {
    return interaction.reply({ content: "🎒 Inventory is empty", ephemeral: true });
  }

  const embed = new EmbedBuilder()
    .setTitle(`${user.username}'s Inventory`)
    .setThumbnail(user.displayAvatarURL())
    .setColor("#5865F2")
    .setDescription(items.map(item => `**${item.name}** x${item.quantity} (${formatCoins(item.price, guildId)} each)\n${item.description || "No description"}`).join("\n\n"))
    .setFooter({ text: "Use /economy shop sell <item> [quantity]" });

  return interaction.reply({ embeds: [embed], ephemeral: true });
}

async function useItem(guildId, userId, itemId, quantity = 1) {
  const db = getDb();
  const item = db.prepare(`SELECT * FROM ${DB_SHOP} WHERE id = ?`).get(itemId);
  if (!item) return;

  if (item.type === "role" && item.role_id) {
    const guild = globalThis.botClient?.guilds.cache.get(guildId);
    const member = await guild?.members.fetch(userId).catch(() => null);
    if (member && guild?.roles.cache.has(item.role_id)) {
      await member.roles.add(item.role_id, `Bought ${item.name}`).catch(() => {});
    }
  }

  if (item.use_message) {
    const user = await globalThis.botClient?.users.fetch(userId).catch(() => null);
    const channel = globalThis.botClient?.channels.cache.get(configManager.getModuleConfig(guildId, "economy")?.log_channel || "");
    if (channel && user) {
      await channel.send(item.use_message.replace("{user}", user.toString()).replace("{item}", item.name)).catch(() => {});
    }
  }

  if (item.destroy_on_use) {
    const inv = db.prepare(`SELECT * FROM ${DB_INVENTORY} WHERE guild_id = ? AND user_id = ? AND item_id = ?`).get(guildId, userId, itemId);
    if (inv) {
      if (inv.quantity <= quantity) {
        db.prepare(`DELETE FROM ${DB_INVENTORY} WHERE id = ?`).run(inv.id);
      } else {
        db.prepare(`UPDATE ${DB_INVENTORY} SET quantity = quantity - ? WHERE id = ?`).run(quantity, inv.id);
      }
    }
  }
}

async function playSlots(interaction, guildId, userId, bet) {
  const balance = await getBalance(guildId, userId);
  if (balance.balance < bet) return interaction.reply({ content: `❌ Insufficient funds. ${formatCoins(bet, guildId)} required`, ephemeral: true });

  await removeBalance(guildId, userId, bet);

  const symbols = ["🍒", "🍋", "🍊", "🍇", "🔔", "⭐", "💎", "7️⃣"];
  const weights = [30, 25, 20, 15, 5, 3, 1, 1];

  function spin() {
    const rand = Math.random() * 100;
    let sum = 0;
    for (let i = 0; i < weights.length; i++) {
      sum += weights[i];
      if (rand < sum) return symbols[i];
    }
    return symbols[0];
  }

  const [s1, s2, s3] = [spin(), spin(), spin()];
  let payout = 0;
  let winType = "";

  if (s1 === s2 && s2 === s3) {
    const idx = symbols.indexOf(s1);
    const multipliers = [3, 4, 5, 6, 10, 20, 50, 100];
    payout = bet * multipliers[idx];
    winType = "JACKPOT! ";
  } else if (s1 === s2 || s2 === s3 || s1 === s3) {
    payout = bet * 2;
    winType = "Match! ";
  }

  if (payout > 0) await addBalance(guildId, userId, payout);

  const embed = new EmbedBuilder()
    .setTitle("🎰 Slots")
    .setDescription(`| ${s1} | ${s2} | ${s3} |\n\n${winType}${payout > 0 ? `Won ${formatCoins(payout, guildId)}!` : "No match. Try again!"}`)
    .setColor(payout > 0 ? "#57F287" : "#ED4245");

  recordGame(guildId, userId, "slots", bet, payout > 0 ? "win" : "loss", payout);
  return interaction.reply({ embeds: [embed], ephemeral: true });
}

async function playDice(interaction, guildId, userId, bet, sides) {
  const balance = await getBalance(guildId, userId);
  if (balance.balance < bet) return interaction.reply({ content: `❌ Insufficient funds`, ephemeral: true });

  await removeBalance(guildId, userId, bet);

  const roll = Math.floor(Math.random() * sides) + 1;
  const win = roll === sides;
  const payout = win ? bet * (sides - 1) : 0;

  if (payout > 0) await addBalance(guildId, userId, payout);

  const embed = new EmbedBuilder()
    .setTitle("🎲 Dice Roll")
    .setDescription(`You rolled a **${roll}**/${sides}\n${win ? `🎉 Won ${formatCoins(payout, guildId)}!` : "💥 Lost!"}`)
    .setColor(win ? "#57F287" : "#ED4245");

  recordGame(guildId, userId, "dice", bet, win ? "win" : "loss", payout);
  return interaction.reply({ embeds: [embed], ephemeral: true });
}

async function playGuess(interaction, guildId, userId, bet, guess) {
  const balance = await getBalance(guildId, userId);
  if (balance.balance < bet) return interaction.reply({ content: `❌ Insufficient funds`, ephemeral: true });

  await removeBalance(guildId, userId, bet);

  const number = Math.floor(Math.random() * 100) + 1;
  const diff = Math.abs(number - guess);
  let payout = 0;
  let result = "";

  if (diff === 0) {
    payout = bet * 50;
    result = "🎯 **EXACT!** 50x!";
  } else if (diff <= 2) {
    payout = bet * 10;
    result = `🔥 Close! (±${diff}) 10x!`;
  } else if (diff <= 5) {
    payout = bet * 5;
    result = `✨ Near! (±${diff}) 5x!`;
  } else if (diff <= 10) {
    payout = bet * 2;
    result = `👍 Close enough! (±${diff}) 2x!`;
  } else {
    result = `💥 Missed by ${diff}. Number was ${number}`;
  }

  if (payout > 0) await addBalance(guildId, userId, payout);

  const embed = new EmbedBuilder()
    .setTitle("🎯 Guess the Number")
    .setDescription(`Your guess: **${guess}**\nActual: **${number}**\n\n${result}`)
    .setColor(payout > 0 ? "#57F287" : "#ED4245");

  recordGame(guildId, userId, "guess", bet, payout > 0 ? "win" : "loss", payout);
  return interaction.reply({ embeds: [embed], ephemeral: true });
}

async function playRPS(interaction, guildId, userId, bet, choice) {
  const balance = await getBalance(guildId, userId);
  if (balance.balance < bet) return interaction.reply({ content: `❌ Insufficient funds`, ephemeral: true });

  await removeBalance(guildId, userId, bet);

  const choices = ["rock", "paper", "scissors"];
  const botChoice = choices[Math.floor(Math.random() * 3)];

  const winMap = { rock: "scissors", paper: "rock", scissors: "paper" };
  let result, payout;

  if (choice === botChoice) {
    result = "🤝 Tie!";
    payout = bet;
  } else if (winMap[choice] === botChoice) {
    result = "🎉 You win!";
    payout = bet * 2;
  } else {
    result = "💥 You lose!";
    payout = 0;
  }

  if (payout > 0) await addBalance(guildId, userId, payout);

  const emojis = { rock: "🪨", paper: "📄", scissors: "✂️" };
  const embed = new EmbedBuilder()
    .setTitle("✂️ Rock Paper Scissors")
    .setDescription(`You: ${emojis[choice]} **${choice}**\nBot: ${emojis[botChoice]} **${botChoice}**\n\n${result}${payout > bet ? ` Won ${formatCoins(payout, guildId)}!` : payout === bet ? " Bet returned." : ""}`)
    .setColor(payout > bet ? "#57F287" : payout === bet ? "#FEE75C" : "#ED4245");

  recordGame(guildId, userId, "rps", bet, payout > bet ? "win" : payout === bet ? "tie" : "loss", payout);
  return interaction.reply({ embeds: [embed], ephemeral: true });
}

async function playRoulette(interaction, guildId, userId, bet, type, number) {
  const balance = await getBalance(guildId, userId);
  if (balance.balance < bet) return interaction.reply({ content: `❌ Insufficient funds`, ephemeral: true });

  await removeBalance(guildId, userId, bet);

  const spin = Math.floor(Math.random() * 37);
  const reds = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
  const isRed = reds.includes(spin);
  const isBlack = spin !== 0 && !isRed;
  const isGreen = spin === 0;

  let win = false;
  let multiplier = 0;

  switch (type) {
    case "red": win = isRed; multiplier = 2; break;
    case "black": win = isBlack; multiplier = 2; break;
    case "green": win = isGreen; multiplier = 35; break;
    case "even": win = spin !== 0 && spin % 2 === 0; multiplier = 2; break;
    case "odd": win = spin % 2 === 1; multiplier = 2; break;
    case "low": win = spin >= 1 && spin <= 18; multiplier = 2; break;
    case "high": win = spin >= 19 && spin <= 36; multiplier = 2; break;
    case "number": win = spin === number; multiplier = 35; break;
  }

  const payout = win ? bet * multiplier : 0;
  if (payout > 0) await addBalance(guildId, userId, payout);

  const color = isGreen ? "🟢" : isRed ? "🔴" : "⚫";
  const embed = new EmbedBuilder()
    .setTitle("🎡 Roulette")
    .setDescription(`Ball landed on: ${color} **${spin}**\nYour bet: **${type}**\n\n${win ? `🎉 Won ${formatCoins(payout, guildId)}!` : "💥 Lost!"}`)
    .setColor(win ? "#57F287" : "#ED4245");

  recordGame(guildId, userId, "roulette", bet, win ? "win" : "loss", payout);
  return interaction.reply({ embeds: [embed], ephemeral: true });
}

function recordGame(guildId, userId, gameType, bet, result, payout) {
  const db = getDb();
  db.prepare(`INSERT INTO ${DB_GAMES} (guild_id, user_id, game_type, bet, result, payout, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(guildId, userId, gameType, bet, result, payout, Date.now());
}

async function addBalance(guildId, userId, amount) {
  const db = getDb();
  db.prepare(`UPDATE ${DB_ECONOMY} SET balance = balance + ?, total_earned = total_earned + ?, updated_at = ? WHERE guild_id = ? AND user_id = ?`).run(amount, amount, Date.now(), guildId, userId);
}

async function removeBalance(guildId, userId, amount) {
  const db = getDb();
  db.prepare(`UPDATE ${DB_ECONOMY} SET balance = balance - ?, total_spent = total_spent + ?, updated_at = ? WHERE guild_id = ? AND user_id = ?`).run(amount, amount, Date.now(), guildId, userId);
}

async function setBalance(guildId, userId, amount) {
  const db = getDb();
  db.prepare(`UPDATE ${DB_ECONOMY} SET balance = ?, updated_at = ? WHERE guild_id = ? AND user_id = ?`).run(amount, Date.now(), guildId, userId);
}

async function resetEconomy(guildId, userId) {
  const db = getDb();
  db.prepare(`DELETE FROM ${DB_ECONOMY} WHERE guild_id = ? AND user_id = ?`).run(guildId, userId);
  db.prepare(`DELETE FROM ${DB_BANK} WHERE guild_id = ? AND user_id = ?`).run(guildId, userId);
  db.prepare(`DELETE FROM ${DB_DAILY} WHERE guild_id = ? AND user_id = ?`).run(guildId, userId);
  db.prepare(`DELETE FROM ${DB_INVENTORY} WHERE guild_id = ? AND user_id = ?`).run(guildId, userId);
  await ensureUser(guildId, userId);
}

function registerEvents(client) {
  initDatabase();
  globalThis.botClient = client;
  logger.info("Economy module loaded");
}

module.exports = { id: "economy", getSlashCommands, registerEvents, initDatabase };