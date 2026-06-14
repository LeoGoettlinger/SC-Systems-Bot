const play = require("play-dl");
const lavalink = require("./lavalink");
const logger = require("./logger");

const llQueues = new Map();
let spotifyReady = false;

function getLlQueue(guildId) {
  if (!llQueues.has(guildId)) {
    llQueues.set(guildId, { tracks: [], loop: false, volume: 80, textChannelId: null });
  }
  return llQueues.get(guildId);
}

async function initSpotify() {
  const id = process.env.SPOTIFY_CLIENT_ID;
  const secret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!id || !secret || spotifyReady) return spotifyReady;
  try {
    await play.setToken({
      spotify: { client_id: id, client_secret: secret, refresh_token: "", market: "US" },
    });
    spotifyReady = true;
    logger.info("Spotify API ready for music resolution");
  } catch (e) {
    logger.warn("Spotify token setup failed", { err: e.message });
  }
  return spotifyReady;
}

function isSpotifyUrl(q) {
  return /open\.spotify\.com\/(track|album|playlist|artist)/i.test(q);
}

async function resolveToSearchQueries(query) {
  await initSpotify();
  const out = [];

  if (isSpotifyUrl(query) && spotifyReady) {
    try {
      if (/playlist|album|artist/i.test(query)) {
        const data = await play.spotify(query);
        const tracks = data.type === "track" ? [data] : await data.all_tracks();
        for (const t of tracks.slice(0, 50)) {
          const artists = t.artists?.map((a) => a.name).join(" ") || "";
          out.push(`${t.name} ${artists}`.trim());
        }
        return out.length ? out : [query];
      }
      const track = await play.spotify(query);
      const artists = track.artists?.map((a) => a.name).join(" ") || "";
      return [`${track.name} ${artists}`.trim()];
    } catch (e) {
      logger.warn("Spotify resolve failed, using ytsearch", { err: e.message });
    }
  }

  if (isSpotifyUrl(query)) {
    return [query.replace(/https?:\/\/open\.spotify\.com\/track\//, "spotify track ")];
  }

  return [query];
}

async function resolveTracks(query) {
  const searches = await resolveToSearchQueries(query);
  const tracks = [];
  for (const s of searches) {
    const t = await lavalink.search(s.startsWith("http") ? s : s);
    if (t?.encoded) tracks.push(t);
  }
  return tracks;
}

async function resolvePlayDlUrl(query) {
  await initSpotify();
  if (query.startsWith("http")) {
    if (isSpotifyUrl(query) && spotifyReady) {
      const searches = await resolveToSearchQueries(query);
      const s = await play.search(searches[0], { limit: 1 });
      if (s.length) return { url: s[0].url, title: s[0].title || searches[0] };
    }
    if (play.yt_validate(query) === "video") return { url: query, title: query };
    if (play.so_validate(query)) return { url: query, title: query };
  }
  const s = await play.search(query, { limit: 1 });
  if (!s.length) return null;
  return { url: s[0].url, title: s[0].title || query };
}

function attachLavalinkEvents(sh) {
  if (sh._scQueuesAttached) return;
  sh._scQueuesAttached = true;
  sh.on("playerEnd", async (player) => {
    const q = getLlQueue(player.guildId);
    if (q.loop && player.track) q.tracks.unshift(player.track);
    const next = q.tracks.shift();
    if (!next) return;
    try {
      await player.playTrack({ track: { encoded: next.encoded } });
    } catch {
      /* skip broken track */
    }
  });
}

async function llJoinAndPlay(interaction, tracks) {
  const sh = lavalink.getShoukaku();
  if (!sh) throw new Error("Lavalink not connected");
  attachLavalinkEvents(sh);
  const q = getLlQueue(interaction.guildId);
  q.tracks.push(...tracks.slice(1));
  q.textChannelId = interaction.channelId;

  let player = sh.players.get(interaction.guildId);
  if (!player) {
    player = await sh.joinVoiceChannel({
      guildId: interaction.guildId,
      channelId: interaction.member.voice.channel.id,
      shardId: interaction.guild.shardId ?? 0,
    });
    await player.setGlobalVolume(q.volume);
  }

  const first = tracks[0];
  if (player.track) {
    q.tracks.push(...tracks);
    return { queued: tracks.length, title: first.info?.title || "Track", playing: false };
  }
  await player.playTrack({ track: { encoded: first.encoded } });
  return { queued: tracks.length, title: first.info?.title || "Track", playing: true };
}

function formatQueue(guildId, player) {
  const q = getLlQueue(guildId);
  const lines = [];
  if (player?.track) lines.push(`▶ **${player.track.info?.title || "Now playing"}**`);
  q.tracks.slice(0, 15).forEach((t, i) => lines.push(`${i + 1}. ${t.info?.title || "Track"}`));
  return lines.join("\n") || "Queue empty.";
}

module.exports = {
  getLlQueue,
  initSpotify,
  resolveTracks,
  resolvePlayDlUrl,
  llJoinAndPlay,
  formatQueue,
  attachLavalinkEvents,
};
