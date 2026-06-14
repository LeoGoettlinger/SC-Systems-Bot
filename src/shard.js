require("dotenv").config();
const { ShardingManager } = require("discord.js");
const path = require("path");

const token = process.env.DISCORD_TOKEN;
if (!token || token.includes("your_bot")) {
  console.error("\n❌ Set DISCORD_TOKEN in .env before starting with sharding.\n");
  process.exit(1);
}

const totalShards = process.env.SHARD_COUNT || "auto";
const manager = new ShardingManager(path.join(__dirname, "index.js"), {
  token,
  totalShards,
  respawn: true,
});

manager.on("shardCreate", (shard) => {
  console.log(`[Shard] Launched shard ${shard.id}`);
  shard.on("death", () => console.warn(`[Shard] ${shard.id} died`));
});

manager.spawn({ timeout: 60_000 }).catch((e) => {
  console.error("Sharding failed:", e);
  process.exit(1);
});
