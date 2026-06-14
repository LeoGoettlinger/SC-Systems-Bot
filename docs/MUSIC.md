# Music setup (Lavalink + Spotify)

SC-Systems Bot supports **Lavalink** (best quality, queue, volume) with **play-dl** fallback (no Java).

## Quick start (play-dl only)

1. Enable music module in `config/modules.yml`
2. `/music play never gonna give you up` — works without extra setup

## Lavalink (recommended)

### 1. Install Java 17+

```bash
java -version
```

### 2. Download Lavalink

Get [Lavalink.jar](https://github.com/lavalink-devs/Lavalink/releases) and create `application.yml`:

```yaml
server:
  port: 2333
lavalink:
  server:
    password: "youshallnotpass"
    sources:
      youtube: true
      bandcamp: true
      soundcloud: true
      twitch: true
      vimeo: true
      http: true
```

### 3. Start Lavalink

```bash
java -jar Lavalink.jar
```

### 4. Enable in bot

`modules/music.yml`:

```yaml
lavalink:
  enabled: true
  nodes:
    - name: main
      url: localhost:2333
      auth: youshallnotpass
```

Restart the bot. `/music play` uses Lavalink with **queue**, **volume**, **shuffle**, and **loop**.

## Spotify

Add to `.env`:

```
SPOTIFY_CLIENT_ID=...
SPOTIFY_CLIENT_SECRET=...
```

Create an app at [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).

Supported queries:

- Spotify track URL → resolved via Spotify API, played via YouTube/Lavalink
- Spotify playlist/album URL → up to 50 tracks queued
- Plain search text → YouTube search

Without Spotify credentials, Spotify URLs fall back to text search.

## Commands

| Subcommand | Description |
|------------|-------------|
| `play` | URL or search (YouTube, Spotify, SoundCloud) |
| `skip` / `stop` | Skip or stop & clear queue |
| `pause` / `resume` | Playback control |
| `queue` | Show queue |
| `nowplaying` | Current track |
| `volume` | 1–150% (Lavalink only) |
| `shuffle` | Shuffle queue |
| `loop` | Toggle loop current track |

## Troubleshooting

| Issue | Fix |
|-------|-----|
| `Lavalink not connected` | Check Java process, port 2333, password match |
| No Spotify playlists | Set `SPOTIFY_CLIENT_ID` + `SPOTIFY_CLIENT_SECRET` |
| Volume not working | Enable Lavalink (play-dl has no volume API) |
| Bot leaves instantly | Check voice permissions & region |
