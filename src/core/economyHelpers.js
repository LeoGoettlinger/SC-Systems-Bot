const { getDb } = require('./database');

function balance(guildId, userId) {
  return (
    getDb()
      .prepare('SELECT balance FROM economy WHERE guild_id=? AND user_id=?')
      .get(guildId, userId)?.balance ?? 0
  );
}

function addBalance(guildId, userId, amount) {
  const db = getDb();
  const row = db
    .prepare('SELECT balance FROM economy WHERE guild_id=? AND user_id=?')
    .get(guildId, userId);
  const next = Math.max(0, (row?.balance ?? 0) + amount);
  if (!row)
    db.prepare('INSERT INTO economy (guild_id, user_id, balance) VALUES (?,?,?)').run(
      guildId,
      userId,
      next
    );
  else
    db.prepare('UPDATE economy SET balance=? WHERE guild_id=? AND user_id=?').run(
      next,
      guildId,
      userId
    );
  return next;
}

function tryBet(guildId, userId, bet) {
  if (balance(guildId, userId) < bet) return { ok: false, message: 'Not enough coins.' };
  return { ok: true };
}

function applyGamble(guildId, userId, bet, winChance) {
  const win = Math.random() < winChance;
  addBalance(guildId, userId, win ? bet : -bet);
  return { win, net: win ? bet : -bet, payout: win ? bet * 2 : 0 };
}

module.exports = { balance, addBalance, tryBet, applyGamble };
