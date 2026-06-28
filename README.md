# SC-Systems Bot

**Ultimate Purpose Discord Bot! Made by SampleCraft!**

Modular multipurpose Discord bot with free key activation, hot-reload YAML config, identity protection, web dashboard, and 38 feature modules ported from bundled open-source bots (Node.js & Python sources).

## Features

- **Identity guard** – name, nickname, avatar, banner, and rotating activity are restored automatically
- **Activity rotation** – edit `config/activities.yml` only (3s interval, hot-reload)
- **Free key activation** – Discord policy checks on every key create/redeem
- **Modular system** – global/server toggles, YAML per module, hot-reload without restart
- **Module-only keys** – license all modules or pick specific ones per key
- **Slash + prefix** – prefix must be enabled via `/prefix enable` and `/prefix set`
- **Languages** – `/language de|en` per server
- **Admin Discord** – `/key`, `/module`, `/broadcast` (configure IDs before first use)
- **Web dashboard** – Discord OAuth + password, keys, modules, servers, broadcast, logs
- **Music Pro** – Lavalink queue, Spotify playlists, shuffle/loop/volume ([docs/MUSIC.md](docs/MUSIC.md))
- **Image suite** – 7 filters + 4 generators (local canvas, no API key)
- **Unified stats** – `/stats profile` + `/level card` rank card
- **Casino+** – slots, roulette, blackjack (shared economy)
- **Sharding** – `npm run shard` for large deployments
- **38 modules** – merged from 23 source bots in `source-archive/` (see `source-archive/FEATURE_MAP.md`)
- Moderation+, antinuke, automod, filter, tickets+, welcome/autorole, verify, jointocreate, leveling, economy/bank/shop/rob, casino, music+, giveaways, birthday, fun, utility/translate/embed, image, anime, invites, suggestions, logging, reactionroles, starboard, counter, minecraft (status/players/motd/ip), backup, polls, trivia, stats, reputation, reminders, afk, snipe, customcommands, alias, modlog, social, cleanup

## Credits

Use `/credits` in Discord for the full attribution list.

Ported concepts from bundled archives including:

- Multipurpose-discord-bot, discord-js-bot, ModerationBot, SupportBot, MusicBot, GiveawayBot, Welcome-Bot, automod-bot-2
- **Python → Node ports:** Red-DiscordBot (economy, trivia, mod), Villager-Bot, minecraft-discord-bot, slime_server, bot-main

Original ZIP sources remain in the repository root; extracted references under `source-archive/`.

## Requirements

- **Node.js 20+**
- **Discord Bot Token** ([Developer Portal](https://discord.com/developers/applications))
- Intents: Server Members, Message Content, Presence (optional)

## Quick start

### Windows

```bat
scripts\setup-windows.bat
```

Edit `config/config.yml` (admin guild ID) and `.env` (`DISCORD_TOKEN`, `DASHBOARD_PASSWORD`), then:

```bat
npm start
```

### Linux / macOS

```bash
chmod +x scripts/setup-linux.sh scripts/setup-macos.sh
./scripts/setup-linux.sh
npm start
```

Or run the interactive first-time wizard:

```bash
node scripts/first-run-check.js
```

## Configuration

| File | Purpose |
|------|---------|
| `config/config.yml` | Bot identity, admin guild, database |
| `config/modules.yml` | Global module switches |
| `config/keys.yml` | Activation keys |
| `config/activities.yml` | Rotating presence |
| `config/dashboard.yml` | Web dashboard port, host, password |
| `modules/<name>.yml` | Default module settings |
| `servers/<guildId>/config.yml` | Per-server settings & module overrides |

All YAML files support **live reload** (saved changes apply within ~1s).

## Activation (free keys)

1. On your **admin Discord**, run `/key generate` with max servers & optional expiry.
2. On a target server, an admin runs `/activate <key>`.
3. Non-activated servers keep the bot online with periodic reminders.

**Policy:** Keys must stay free. Paid/monetization fields are blocked, logged, and refused.

## Branding assets

- Avatar: `assets/avatar.png`
- Banner: `assets/banner.png`

## Main commands (merged for power + Discord limit)

| Command | Features |
|---------|----------|
| `/mod` | ban, unban, kick, softban, warn, timeout, purge, lock, slowmode, nick, deafen, nuke |
| `/purge` | amount, bots, user, links, attachments |
| `/eco` | balance, daily, work, beg, pay, rob, bank, shop, gamble |
| `/music` | play, skip, queue, pause, volume (Lavalink or play-dl) |
| `/info` | ping, server, user, avatar, embed, translate, weather |
| `/fun` | 8ball, dice, rps, meme, reverse, ascii |
| `/level` | rank, leaderboard, setrole rewards |
| `/mc` | status, players, motd, ip |
| `/ticket` | panel, close, claim, transcript, rename, priority |
| `/social` | RSS feeds to channels |
| `/modlog` | setup + history |
| `/image` | meme generator, invert, greyscale |
| `/antinuke` | full protection config |

### Lavalink (optional, MusicBot-level audio)

See **[docs/MUSIC.md](docs/MUSIC.md)** for full Lavalink + Spotify setup.

1. Install Java 17+ and run [Lavalink](https://github.com/lavalink-devs/Lavalink)
2. In `modules/music.yml` set `lavalink.enabled: true` and node password/port
3. Optional: `SPOTIFY_CLIENT_ID` + `SPOTIFY_CLIENT_SECRET` in `.env` for Spotify URLs
4. Restart bot – `/music play` uses Lavalink queue; falls back to play-dl

### Web Dashboard

See **[docs/DASHBOARD.md](docs/DASHBOARD.md)** for Discord OAuth setup.

**v2 Admin Panel** at `http://127.0.0.1:3921`:

- Live overview with bot status, ping, RAM
- **Analytics** — module command usage, servers near 100-cmd limit
- **Servers** — search, filter, guild icons, command progress bars
- **Server detail** — tabbed config (general, channels, modules, commands)
- **Keys** — copy-to-clipboard, module-only keys
- **Settings** — setup checklist, env status
- **Social / RSS** — manage feeds from the web UI
- **Server export** — download guild config YAML
- **Logs** — auto-refresh, policy + modlog tables
- Discord OAuth + password fallback

### Module-only keys

```
/key generate servers:1 modules:moderation,music,economy
```

Or create in Dashboard → Keys with module checkboxes. Only licensed modules register as slash commands on that guild.

### Discord command limit workaround

| Layer | Limit | Commands |
|-------|-------|----------|
| **Global** | 5 | activate, credits, language, prefix, help |
| **Admin guild** | 3 | key, module, broadcast |
| **Per activated guild** | up to **100 each** | all licensed module commands |
| **Prefix** | unlimited | enable via `/prefix` |

Use **Sync Commands** in dashboard after key/module changes.

## Logs

- `logs/bot.log` – application log
- Policy events also stored in SQLite `policy_log` table

## License

MIT – see bundled projects for their respective licenses.

Made by **SampleCraft**.
