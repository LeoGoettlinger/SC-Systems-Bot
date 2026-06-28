# Dashboard setup

Admin panel at `http://127.0.0.1:3921` (default).

## v2 Features

| Page | Features |
|------|----------|
| **Overview** | Live stats, quick actions, bot status, command limit info |
| **Analytics** | Module usage bars, activation rate, servers near 100-cmd limit |
| **Servers** | Search, active/inactive filter, guild icons, cmd progress |
| **Server detail** | Tabs: General · Channels · Modules · Commands list |
| **Keys** | Create module keys, copy code, disable |
| **Modules** | Global toggle with search filter |
| **Logs** | Auto-refresh bot.log, policy + modlog tables |
| **Broadcast** | Message all activated servers |
| **Activities** | Edit rotating presence YAML |
| **Settings** | Setup checklist, env var status, production hints |
| **Social / RSS** | Add/remove RSS feeds across activated servers |
| **Server export** | Download per-server `config.yml` as YAML |

## Authentication

### Discord OAuth (recommended)

1. [Discord Developer Portal](https://discord.com/developers/applications) → your bot app
2. **OAuth2 → Redirects** → add `http://127.0.0.1:3921/auth/callback`
3. Copy **Client Secret** to `.env`:

```
DISCORD_CLIENT_SECRET=...
DISCORD_CLIENT_ID=...
BOT_OWNER_ID=...
```

4. Optional: allow more admins in `config/config.yml`:

```yaml
admin:
  user_ids: ["123456789012345678"]
```

5. Restart bot → **Continue with Discord** on login page

### Password fallback

```
DASHBOARD_PASSWORD=strong-password-here
SESSION_SECRET=random-long-string
```

Disable password login only:

```yaml
oauth:
  password_fallback: false
```

## API endpoints (authenticated)

| Route | Data |
|-------|------|
| `GET /api/stats` | Live bot + guild stats |
| `GET /api/guilds` | Full guild list JSON |
| `GET /api/analytics` | Module usage aggregation |
| `GET /api/logs/tail` | Last 350 log lines |

## Security

- Bind to `127.0.0.1` unless behind reverse proxy with HTTPS
- Login rate limit: 8 failed password attempts → 15 min lockout
- Session cookie: httpOnly, 7 days
- Headers: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`
- Sync commands uses POST (not GET)
- Destructive actions (broadcast, disable key, sync) show a browser confirm dialog

## Production env (HTTPS)

When the dashboard sits behind nginx/Caddy with TLS:

```
DASHBOARD_TRUST_PROXY=true
DASHBOARD_SECURE_COOKIE=true
DASHBOARD_OAUTH_REDIRECT=https://dashboard.example.com/auth/callback
```

## Production behind nginx

```yaml
dashboard:
  host: "127.0.0.1"
  oauth:
    redirect_uri: "https://dashboard.example.com/auth/callback"
```

Set `DASHBOARD_OAUTH_REDIRECT` in `.env` to match.

## Sharding

Dashboard runs only on **shard 0** when using `npm run shard`.
