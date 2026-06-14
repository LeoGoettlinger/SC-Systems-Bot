# Dashboard setup

Admin panel at `http://127.0.0.1:3921` (default).

## Authentication

### Discord OAuth (recommended)

1. [Discord Developer Portal](https://discord.com/developers/applications) → your bot app
2. **OAuth2 → Redirects** → add `http://127.0.0.1:3921/auth/callback`
3. Copy **Client Secret** to `.env`:

```
DISCORD_CLIENT_SECRET=...
DISCORD_CLIENT_ID=...   # same as Application ID
BOT_OWNER_ID=...        # your Discord user ID
```

4. Optional: allow more admins in `config/config.yml`:

```yaml
admin:
  user_ids: ["123456789012345678"]
```

Or `config/dashboard.yml`:

```yaml
oauth:
  allowed_user_ids: ["123456789012345678"]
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

## Security

- Bind to `127.0.0.1` unless behind reverse proxy with HTTPS
- Login rate limit: 8 failed password attempts → 15 min lockout
- Session cookie: httpOnly, 7 days
- Headers: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`

## Production behind nginx

```yaml
dashboard:
  host: "127.0.0.1"
  oauth:
    redirect_uri: "https://dashboard.example.com/auth/callback"
```

Set `DASHBOARD_OAUTH_REDIRECT` in `.env` to match.

## Pages

| Route | Purpose |
|-------|---------|
| `/` | Live stats, command limit info |
| `/keys` | Create module-only keys |
| `/modules` | Global module toggles |
| `/servers` | Per-guild config & command counts |
| `/broadcast` | Message all activated servers |
| `/activities` | Edit rotating presence YAML |
| `/logs` | Bot log tail + policy log |
| `/sync-commands` | Re-register guild slash commands |

## Sharding

For large bot instances:

```bash
npm run shard
```

Uses `SHARD_COUNT=auto` by default. Each shard runs `src/index.js`.
