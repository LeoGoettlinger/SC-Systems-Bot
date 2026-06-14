const { SlashCommandBuilder } = require("discord.js");
const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  NoSubscriberBehavior,
} = require("@discordjs/voice");
const play = require("play-dl");
const configManager = require("../../core/configManager");
const { moduleGuard } = require("../../core/moduleUtils");
const lavalink = require("../../core/lavalink");
const musicPlayer = require("../../core/musicPlayer");

const playdlQueues = new Map();
let shoukakuReady = false;

function getPlayDlQueue(guildId) {
  if (!playdlQueues.has(guildId)) {
    playdlQueues.set(guildId, {
      songs: [],
      loop: false,
      lastTrack: null,
      player: createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } }),
      connection: null,
    });
  }
  return playdlQueues.get(guildId);
}

async function playDlNext(guild) {
  const q = getPlayDlQueue(guild.id);
  let next = q.songs.shift();
  if (!next && q.loop && q.lastTrack) next = q.lastTrack;
  if (!next) {
    q.connection?.destroy();
    q.connection = null;
    return;
  }
  q.lastTrack = next;
  const stream = await play.stream(next.url);
  const resource = createAudioResource(stream.stream, { inputType: stream.type });
  q.player.play(resource);
  q.player.once(AudioPlayerStatus.Idle, () => playDlNext(guild));
}

function onLoad(client) {
  const tryInit = () => {
    const cfg = configManager.cache.moduleDefaults?.music?.config?.lavalink;
    if (cfg?.enabled && cfg.nodes?.length) {
      const sh = lavalink.init(client, cfg.nodes);
      shoukakuReady = true;
      if (sh) musicPlayer.attachLavalinkEvents(sh);
    }
    musicPlayer.initSpotify();
  };
  tryInit();
  client.once("ready", tryInit);
}

function getSlashCommands() {
  return [
    {
      data: new SlashCommandBuilder()
        .setName("music")
        .setDescription("Music – Lavalink queue, Spotify, play-dl fallback")
        .addSubcommand((s) =>
          s.setName("play").addStringOption((o) => o.setName("query").setDescription("URL or search").setRequired(true))
        )
        .addSubcommand((s) => s.setName("skip"))
        .addSubcommand((s) => s.setName("stop"))
        .addSubcommand((s) => s.setName("pause"))
        .addSubcommand((s) => s.setName("resume"))
        .addSubcommand((s) => s.setName("queue"))
        .addSubcommand((s) => s.setName("nowplaying"))
        .addSubcommand((s) =>
          s.setName("volume").addIntegerOption((o) => o.setName("level").setRequired(true).setMinValue(1).setMaxValue(150))
        )
        .addSubcommand((s) => s.setName("shuffle"))
        .addSubcommand((s) => s.setName("loop")),
      async execute(interaction) {
        const g = moduleGuard(interaction.guildId, "music");
        if (!g.ok) return interaction.reply({ content: g.message, ephemeral: true });
        const vc = interaction.member.voice.channel;
        const sub = interaction.options.getSubcommand();
        if (!vc && ["play"].includes(sub)) {
          return interaction.reply({ content: "Join a voice channel.", ephemeral: true });
        }
        const mcfg = configManager.getModuleConfig(interaction.guildId, "music");
        const useLl = mcfg.lavalink?.enabled !== false && shoukakuReady && lavalink.getShoukaku();

        if (sub === "play") {
          await interaction.deferReply();
          const query = interaction.options.getString("query");
          try {
            if (useLl) {
              const tracks = await musicPlayer.resolveTracks(query);
              if (!tracks.length) return interaction.editReply("No results.");
              const result = await musicPlayer.llJoinAndPlay(interaction, tracks);
              const extra = tracks.length > 1 ? ` (+${tracks.length - 1} queued)` : "";
              return interaction.editReply(
                result.playing
                  ? `🎵 **${result.title}**${extra} (Lavalink)`
                  : `📥 Queued **${result.title}** ×${result.queued} (Lavalink)`
              );
            }
          } catch (e) {
            /* fallback */
          }
          const resolved = await musicPlayer.resolvePlayDlUrl(query);
          if (!resolved) return interaction.editReply("No results.");
          const q = getPlayDlQueue(interaction.guildId);
          q.songs.push(resolved);
          if (!q.connection) {
            q.connection = joinVoiceChannel({
              channelId: vc.id,
              guildId: interaction.guild.id,
              adapterCreator: interaction.guild.voiceAdapterCreator,
            });
            q.connection.subscribe(q.player);
          }
          if (q.player.state.status === AudioPlayerStatus.Idle) await playDlNext(interaction.guild);
          return interaction.editReply(`🎵 **${resolved.title}** (play-dl)`);
        }

        if (useLl) {
          const sh = lavalink.getShoukaku();
          const player = sh?.players?.get(interaction.guildId);
          const q = musicPlayer.getLlQueue(interaction.guildId);
          if (!player && sub !== "loop") return interaction.reply({ content: "Not playing.", ephemeral: true });
          if (sub === "skip") {
            await player.stopTrack();
            return interaction.reply({ content: "Skipped." });
          }
          if (sub === "stop") {
            q.tracks = [];
            await player.connection.disconnect();
            return interaction.reply({ content: "Stopped & queue cleared." });
          }
          if (sub === "pause") {
            await player.setPaused(true);
            return interaction.reply({ content: "Paused." });
          }
          if (sub === "resume") {
            await player.setPaused(false);
            return interaction.reply({ content: "Resumed." });
          }
          if (sub === "nowplaying") {
            const t = player.track;
            return interaction.reply({ content: t ? `**${t.info?.title}**` : "Nothing." });
          }
          if (sub === "volume") {
            const v = interaction.options.getInteger("level");
            q.volume = v;
            await player.setGlobalVolume(v);
            return interaction.reply({ content: `Volume ${v}%` });
          }
          if (sub === "queue") {
            return interaction.reply({ content: musicPlayer.formatQueue(interaction.guildId, player).slice(0, 1900), ephemeral: true });
          }
          if (sub === "shuffle") {
            q.tracks.sort(() => Math.random() - 0.5);
            return interaction.reply({ content: "Queue shuffled." });
          }
          if (sub === "loop") {
            q.loop = !q.loop;
            return interaction.reply({ content: q.loop ? "Loop **on**." : "Loop **off**." });
          }
        }

        const q = getPlayDlQueue(interaction.guildId);
        if (sub === "skip") {
          q.player.stop();
          return interaction.reply({ content: "Skipped." });
        }
        if (sub === "stop") {
          q.songs = [];
          q.player.stop();
          q.connection?.destroy();
          return interaction.reply({ content: "Stopped." });
        }
        if (sub === "pause") {
          q.player.pause();
          return interaction.reply({ content: "Paused." });
        }
        if (sub === "resume") {
          q.player.unpause();
          return interaction.reply({ content: "Resumed." });
        }
        if (sub === "queue") {
          const list = q.songs.map((s, i) => `${i + 1}. ${s.title}`).join("\n") || "Empty";
          return interaction.reply({ content: list.slice(0, 1900), ephemeral: true });
        }
        if (sub === "nowplaying") {
          return interaction.reply({ content: q.songs[0] ? `**${q.songs[0].title}**` : "Nothing." });
        }
        if (sub === "shuffle") {
          q.songs.sort(() => Math.random() - 0.5);
          return interaction.reply({ content: "Queue shuffled." });
        }
        if (sub === "loop") {
          q.loop = !q.loop;
          return interaction.reply({ content: q.loop ? "Loop on." : "Loop off." });
        }
        return interaction.reply({ content: "Use Lavalink for volume control.", ephemeral: true });
      },
    },
  ];
}

function onUnload() {
  playdlQueues.clear();
}

module.exports = { id: "music", onLoad, onUnload, getSlashCommands };
