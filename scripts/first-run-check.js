const fs = require("fs");
const path = require("path");
const readline = require("readline");
const YAML = require("yaml");

const ROOT = path.resolve(__dirname, "..");
const configPath = path.join(ROOT, "config", "config.yml");
const envPath = path.join(ROOT, ".env");

async function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((res) => rl.question(q, (a) => { rl.close(); res(a.trim()); }));
}

async function main() {
  console.log("\n=== SC-Systems Bot – First Run Setup ===\n");
  if (!fs.existsSync(envPath)) {
    const token = await ask("Discord Bot Token: ");
    fs.writeFileSync(envPath, `DISCORD_TOKEN=${token}\n`);
    console.log("Created .env");
  }
  const cfg = YAML.parse(fs.readFileSync(configPath, "utf8"));
  if (cfg.admin?.guild_id === "YOUR_ADMIN_GUILD_ID") {
    cfg.admin.guild_id = await ask("Admin Guild ID (your control server): ");
    cfg.admin.broadcast_channel_id = await ask("Broadcast / setup channel ID: ");
    cfg.setup_required = false;
    fs.writeFileSync(configPath, YAML.stringify(cfg));
    console.log("Updated config/config.yml");
  }
  console.log("\nDone. Run: npm start\n");
}

main();
